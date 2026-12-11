# Nightly observer: the condense reads lead transcripts and adds cited entries

Date: 2026-12-11 · Status: approved (user, Discord 2026-12-11) · From idea 2026-11-24 (ideas line 208: "engine proposes 'Context learned' entries in the background from the lead's transcript … instead of relying on lead discipline"), parked by `2026-12-04-context-provenance-design.md` (approach B there) until provenance merged.

Depends on: `docs/superpowers/specs/2026-12-04-context-provenance-design.md` (hard). Its Task 4 gives the nightly condense `stamp_sources`, the `sources` report key and the `src:` checks; this spec adds a second input kind to that machinery.

## Why

The shared context file (`~/.local/state/agent-board/context/<project>.md`) only learns what a lead remembers to file with `tmux-ctl context add`. The user (2026-12-11), asked whether a specific fact was lost: "General sense". The context lags behind what the lead knows: chat-only facts, the user's own rulings typed on Discord, and causes found mid-turn never reach it. The user wants this "as automatic as possible" and chose the nightly approach (2026-12-11, option 1 of 3).

## Goals

1. Each night, the condense (`board/dream.py`, launchd) also reads the lead sessions of this project that were active since its last run, and may add entries from them.
2. Every entry added from a transcript cites its evidence as `src:<id>` with a `session:<session id>:<line>` record (context-provenance's ref form; `<line>` is the 1-based JSONL line), so `tmux-ctl context recall <id>` shows the words it came from.
3. Fully automatic: no lead step, no approval step. Added entries follow the condense's existing placement rules (user, 2026-12-11, A1): a new entry goes to the archive unless it earns a core slot under `claude/dream.md`'s rules, so it reaches agents through the SessionStart hook (core) or the file-read recall hook (archive).
4. Review after the fact (user, 2026-12-11, B1): the nightly Discord post lists each entry added from a transcript, one line with its `src:` id. The user replies `drop <id>` in the home channel and the lead deletes that entry (and only that entry) with Edit, then runs `tmux-ctl context lint`. `run.json` and `render` carry the same list.

## Non-goals

- A live observer during the day, or extraction at handoff/compaction (approaches 2 and 3; a later spec if next-morning proves too slow).
- Teammate and worker transcripts: teammates already report `Context learned` items, which the lead files.
- Other projects' transcripts, and lead sessions older than the last run (no backfill beyond the first run's window, see Decisions).

## Anti-goals (a failure even if it works)

- An entry with no readable source, or a source the model invented: the night fails as it does today for any check failure (nothing changes).
- A secret from a transcript stored in `<project>.sources.jsonl` or in an entry.
- The user's question recorded as the user's decision, or the user's words paraphrased in a way that changes them (the Observer rules of `claude/worker.md`, from context-provenance goal 7, apply to the model's entries).
- Daytime token cost, or a nightly cost that pushes the weekly budget: the existing `WEEKLY_MAX` gate still skips the night.
- Noise: the condense's 8 KB core cap and its merge/archive rules still apply to transcript-derived entries.

## Approaches

1. **Nightly, inside the condense (chosen by the user, 2026-12-11).** One extra input kind for the existing nightly model call; reuses its checks and its commit. Cost: one model call a night, already paid; facts arrive next morning.
2. Live observer: the engine reads each new transcript chunk every N turns and adds entries at once. Freshest, but costs tokens all day against the engine's share and can add mid-run noise.
3. At handoff/compaction: a hook extracts entries when knowledge is most at risk. Misses sessions that end without either.

## Decisions

- **Which sessions.** Lead sessions of this project whose transcript changed since the last run: the ids from `metrics_lead.lead_session_ids` (lineage, `board/metrics_lead.py:224`) plus the live lead (`planview.lead_entry`), minus any transcript whose rows carry `agentName` (a teammate). First run: the last 3 days.
- **What is read.** Not the raw JSONL (3-5 MB a session, ~98% tool traffic). The script writes `inputs/sessions/<session id>.md`, one line per kept message, `L<jsonl line>: <role>: <text>`, where kept messages are: assistant `text` blocks; user messages the user typed, including Discord `<channel …>` messages and `[Discord] missed while offline` lines (the user's own words); AskUserQuestion answers (from their `tool_result`). Dropped: tool calls and results, thinking, hook and system reminders, `[Engine]`/`[Watch]` lines. Each kept text goes through `redact.mask_pem_lines` (whole message) then `redact.redact_text`.
- **Size.** At most 200 KB of extracted text a night across all sessions, newest messages first; a session cut short says so on its last line. Measured 2026-12-11: assistant text is 10-77 KB per lead session.
- **Citing.** The model cites a transcript line as `inputs/sessions/<id>.md:<n>` in the report's `sources` list (the same key context-provenance adds). The script maps line `n` of that file back to its `L<jsonl line>` and records `session:<id>:<jsonl line>`, with the excerpt taken by `context_sources.capture` (kind `session`), so the record is the same as a lead's `--source session:…`. A ref to a blank or missing line fails the night.
- **Skip rule.** The "unchanged sources" digest (`board/dream.py:126-136`) also covers the selected transcripts' sizes and mtimes, so a night with only new chat still runs.
- **Prompt (`claude/dream.md`).** A new step: read the session inputs with Grep for decisions, causes and "how to run" facts that are not already in the file; add only facts that will still hold next week; quote the user's words verbatim with the date; never turn a question into a decision; one `sources` item per added entry.
- **Model and timeout** stay as today (`claude -p --model sonnet --effort medium`, 900 s).
- **Per-night cap (lead's call).** Transcript-derived entries share the condense's existing "at most five added entries" a night; no separate cap.
- **New text only (lead's call).** The script keeps a watermark per session (the last JSONL line it extracted) in the condense's state, and extracts only lines after it. A changed session is never re-read whole, so an entry the user deleted by hand does not come back from the same words, and old text does not use up the 200 KB.
- **Quote check (lead's call).** A double-quoted span of 8 or more characters in an added entry must appear verbatim (after redaction) in the cited excerpt; otherwise the night fails, as every other check failure does (nothing changes). "Question is not a decision" stays a prompt rule: no script can check it.
- **Lead sessions without a handoff (lead's call).** Covered: besides lineage and the live lead, the script scans this project's transcript dir for transcripts modified since the last run that have no `agentName` row and are not headless `claude -p` runs (no `entrypoint` of a print session); the exact classifier is the builder's.
- **Discord rows.** A Discord message reaches the transcript as a `queued_command` / channel row; the extractor reads it there, and the `session:` capture must read the same row (extend `context_sources` capture for it if it cannot).

- **The Discord list and `drop`.** `board/dream_discord.py`'s nightly post gains one line per transcript-derived entry (`+ <first 80 chars> · src:<id>`). The lead's rule for a home-channel message `drop <id>` (from an allowlisted sender) goes in `claude/plugin/skills/remote-discord/SKILL.md`: delete the entry citing that id from the core or archive with Edit, keep its record (orphans are only reported), run `tmux-ctl context lint`, reply with the deleted line. An id no entry cites gets a one-line "no entry cites <id>" reply.

## Left to the builder

- The extractor's module and function names, and whether it reuses `metrics_lead._lines`/`_text` or `lead_state._text`.
- How a truncated session is marked, and the exact digest fields.
- Test fixtures: a small synthetic lead transcript with a Discord message, a tool result holding a fake secret, and a teammate transcript that must be ignored.
