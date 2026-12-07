# Shared-context sources, handoffs from state, observer rules

Date: 2026-12-04 · Status: approved (user, 2026-12-04) · From ideas (2026-11-24, after `docs/superpowers/notes/2026-11-25-pi-observational-memory.md`): context entries carry source ids plus `context recall`; build handoff docs from engine state; copy the observer rules into agent prompts. (The background observer idea stays parked as a later spec; the user chose the deterministic option, 2026-12-04.)

## Intent

The shared project context (`~/.local/state/agent-board/context/<project>.md`, injected into every session) is curated by the lead from teammates' `Context learned` reports. An entry says what is true and which files it is about, but not where it came from: when one is wrong or stale, nobody can check the evidence, and the evidence often lived in a scratchpad report that is gone. Handoff docs are written from the lead's memory, so a tired lead can drop state the engine and task list already hold. And teammates' reports paraphrase the user and blur questions into decisions.

Success: every new context entry can be traced to its evidence with one command, even after the report file is gone; a handoff doc's factual sections match engine and task state exactly; agent reports keep the user's words.

## Goals

1. **Sources on entries.** `tmux-ctl context add <section> "<entry>" --source <ref>` records a source and appends a short id to the entry: `- <fact> (files: …) · YYYY-MM-DD · src:<id>`. `<ref>` is one of: `commit:<sha>`, `report:<path>[:<line>]`, `session:<session id>:<line>`, `user:<date>` (the user said it; the lead pastes the words). `--source` is required for new entries; an entry without one is refused with the accepted forms listed.
2. **Evidence kept, not only pointed to.** At `add` time the source's excerpt is captured into `<project>.sources.jsonl` beside the context file: `{id, kind, ref, excerpt, added_at}`. The excerpt is the cited lines (a report's bullet, the commit's subject and stat, a transcript message's text, the user's words), at most 40 lines. Scratchpad reports and transcripts can disappear; the excerpt stays.
3. **`tmux-ctl context recall <id>`** prints the source kind, ref, capture date and excerpt, then, when the ref is still reachable, a one-line "live:" check (`git cat-file -e` for a commit, the file's existence for a report). It exits 1 for an unknown id.
4. **Ids survive curation.** Rewording, re-dating and the nightly condense (`board/dream_*.py`) keep each entry's `src:` ids; merging entries keeps the union. Archiving moves the entry with its ids; the sources file is never pruned by the condense. Entries that predate this change carry no id and are shown by `context show --unsourced` (a count and the list), not given a made-up source.
5. **Ids stay out of the injected copy.** An id is 6 base32 characters. The SessionStart hook strips `· src:…` from the copy it injects, so ids cost nothing against the 8 KB budget; the file on disk keeps them, and `context show`/`search` print them.
6. **Handoff facts from state.** A new `tmux-ctl handoff-state` prints the factual sections of a handoff doc as Markdown: queue state (each `Plan & run:` task with its `metadata.queue`, worktree, branch, outcome), open tasks with owner, tier and status, engine status (`tmux-ctl engine status --unfinished` and the running spec), the ledger's last lines per running plan, and live teammates (`✦` windows). The handoff skill (`claude/plugin/skills/handoff/SKILL.md`, step 2) pastes its output for those sections and keeps the lead writing only judgment: decisions, open questions, next step, risks.
7. **Observer rules in `claude/worker.md`**: in reports and `Context learned` items, keep the user's assertions verbatim in quotes, mark a question as a question (not as a decision), quote unusual terms, and prefer precise verbs. The orchestrator's lead rules point at the same lines for the lead's own notes; rules 1-5 of the teammate preamble are not changed.
8. **Lead workflow.** `claude/orchestrator.md`'s "Shared project context" section says the lead passes `--source` with every `add`, citing the teammate's report path and line (or the commit, session line or user words), and uses `context recall` before trusting an entry it is about to act on in a risky step.

## Decisions after the builder check (lead's calls)

- **Entry grammar.** `· src:<id>[,<id>…]` follows the date. `dream_check.ENTRY_RE`, `context.py`'s `DATED_RE`, and `claude/dream.md` all accept it; an entry with or without the suffix parses (old entries stay valid).
- **The nightly condense cites too.** It never rewords, but it merges and adds up to 5 entries from ledgers and reports: each added entry gets a source the script captures (the ledger or report path and line), through the same capture as `add --source`. A merge keeps the union of ids, and `dream_check` rejects a run whose output drops an id that was in its input (core plus archive).
- **Manual edits are checked, not trusted.** `tmux-ctl context lint` (also run by `dream_check`) reports ids present in `sources.jsonl` but in neither the core nor the archive, and `src:` ids with no record. The lead's rule (goal 8) is to keep ids when rewording or re-dating; lint catches a slip.
- **Redaction.** Excerpts go through the run watch's redactor once spec `2026-12-04-run-watch-bg-windows` has merged (it adds token shapes such as `ghp_`, `AKIA`, `sk-ant` and `--token <value>`), extended here for bare tokens in prose, JSON string values for keys like `token`/`secret`/`password`/`authorization`, and `Authorization:` headers. This spec runs after run-watch for that reason.
- **Handoff, both formats.** `handoff-state` takes `--boundary` for the spec-boundary doc (Queue state / Live state headings) and defaults to the full doc's headings. The handoff skill's two `context add` calls (SKILL.md around lines 48 and 60) gain `--source`.
- **The 8 KB budget today.** The core is 9,451 B now (over the cap); that is the nightly condense's job and out of scope. The plan only checks that ids add nothing to the injected copy.

## Non-goals

- The background observer that proposes entries from transcripts (parked, separate spec).
- Backfilling sources for existing entries.
- The watcher ideas (superfans, spend monitor, architecture scanning): parked.

## Anti-goals

- A made-up or guessed source. Unknown stays unknown.
- Secrets in `sources.jsonl`: excerpts go through the same redaction as the run watch's command text (the shared redaction helper, or the repo's secret patterns).
- A handoff doc whose generated sections disagree with live state at relay time: `handoff-state` runs as the last step before the doc is written.

## Constraints

- `context add` without `--source` must still work for the nightly condense's own writes (an internal flag), never for the lead.
- Tests: Python unittests for `add --source` (each ref kind), `recall` (live and gone refs), id survival through reword/merge/condense/archive, redaction of excerpts, `--unsourced`; a zsh test on a scratch tmux server for `handoff-state` with fake tasks and a fake engine status.
- The context file stays human-readable; the injected copy is the same size with or without ids (goal 5).

## Approaches

- **A. Deterministic: sources, recall, handoff from state, observer rules (chosen).** No model calls; makes the later observer possible (it needs ids to cite).
- **B. A plus a background observer** proposing entries from the lead's transcript: catches what the lead forgets, costs a model call per chunk and counts against the engine's token share. Deferred to its own spec, once A shows how much is missed.

## Left to the builder

- The id scheme's exact alphabet and collision handling.
- How a `session:<id>:<line>` excerpt is read from the transcript files.
- `handoff-state`'s section order and Markdown shape, matching the handoff skill's current headings.
- Task split and order.
