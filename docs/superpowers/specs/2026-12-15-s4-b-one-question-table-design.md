# S4 b: one question table and a pinned "Needs you" card

Date: 2026-12-15
Status: approved by the user 2026-12-15 on Discord (after builder check)
Parent: `docs/superpowers/specs/2026-12-01-agent-board-refactor-program-design.md` §6 S4 (Decision 13). Siblings:
S4 a formatter (`2026-12-15-s4-a-discord-formatter-design.md`, queued), S4 c fewer hooks, S4 d chores.
Builds on: `2026-12-15-engine-desk-controls-design.md` (queued; Change answer on hold cards). Needed by: S3 b
(`2026-12-15-s3-thinking-threads-design.md`), which posts holds in idea threads.

## Why

The user, on Discord (2026-12-15): what annoys them most is that questions are **buried**: a question that needs them
sits among status posts, feed lines and the lead's replies, and they scroll to find it. Also misleading: a tap on an
already-answered card says "expired; ask again" although nothing is open.

Today seven separate paths ask the user something (recon 2026-12-15):

1. Engine holds and parks: the `waits` table and desk cards (`engine/lib/desk/index.js:169` `questionCards`, `:93`
   `onTap`; `engine/lib/engine/core.js:765` `onSignal`; `engine/lib/desk/cards.js:24`).
2. The lead's questions while remote: `remote-ask-guard.sh` denies `AskUserQuestion`; the lead asks as a numbered
   text list (`remote-discord` skill).
3. Agents' permission prompts: `tmux-ctl approve` (`bin/tmux-ctl:43-44, 533`, `tools/lib/approve.zsh`) with its own
   policy, answering by digit key.
4. The bridge `prompt` op (`tools/discord-bridge/bridge.js:309`, `st.prompts`).
5. The bridge ops-mode `approval` op and `#approvals` (`bridge.js:318-356`).
6. Merge requests (`board/discord_merge.py` on `board/discord_ops.py`).
7. Scout approvals (`ab:scout:*` buttons, `board/scout_post.py:136`; `tmux-ctl scout approve|reject|revise`).

Only path 1 goes through the desk.

Success: the user opens Discord and sees, at the top of the home channel, every open question and nothing else, and
answers each with a tap.

## Goals

1. **One question table.** Every decision question, from all seven paths, is a row in one table, answered through one
   path.
2. **A pinned "Needs you" card** at the top of the home channel, updated live: one line per open question (subject,
   the question in a few words, how long it has waited), with its answer buttons or a jump link to the full card;
   a line drops off when its question is answered (user chose this, 2026-12-15).
3. **One ping per new question**, so a question is noticed without scrolling; no ping for updates.
4. **Honest old cards.** A tap on a card whose question was already answered says what happened ("answered approve
   at 20:01 by you"), never "expired; ask again" (user: "misleading").

## Non-goals

- Deleting `#approvals`, `#command-center`, `board/discord_ops.py` and the bridge's ops side (S4 d, after S1 deletes
  the overseer). S4 b stops writing new questions there; the deletion is S4 d's.
- Idea threads (S3 b). Until they exist, "the question's own thread" is the spec's existing thread
  (`thread_key`, `board/discord_feed.py:27`, `:572`).
- Open-ended conversation questions (a brainstorm's "what annoys you most?"): they stay ordinary messages (lead's
  call). Only decision questions with fixed options become table rows.
- Message shape (S4 a): S4 b's cards use S4 a's formatter once it is merged.

## Anti-goals

- A question that is open but missing from the "Needs you" card, or a line that stays after its answer.
- A hold answered by text, by a stale card, or by anyone but an allowlisted tap: approval-hold safety stays exactly as
  today (`holdTag`, `engine/lib/desk/actions.js:148`).
- A ping storm: a burst of questions must not ping once per edit.
- Losing an answer when the bridge or the engine restarts.

## Approaches

- **A. Grow the engine's `waits` table into the one table (chosen by the user).** Every other path writes a row
  through `engine ask` (which exists for lead questions, `engine/lib/engine/cli.js:899`), and the desk draws the
  card, the pinned list and the ping. Answers come back through the desk's existing tap path. Builds on
  engine-and-desk-controls (Change answer) and keeps hold safety where it is.
- B. A new board-side table. Duplicates the desk's cards, taps and state.
- C. Bridge-only. Answers would live in bridge memory and be lost on restart.

## Design (decided with the user)

- **The table:** the engine's `waits` (or a successor table in the engine database) holds every open decision
  question: source path (hold, park, lead, permission, merge, scout, prompt), subject (spec or agent), question,
  options, evidence or recommendation, asked at, answered at, answer, answered by.
- **Writers:** each of the seven paths writes its question as a row (via `engine ask` or the engine API) instead of
  posting its own card: the lead's decision questions (the lead asks a card, not a numbered list, when the options
  are fixed); agents' permission prompts (the row carries the exact command or path the prompt shows, and the
  answer presses the prompt as `tmux-ctl approve` does today, with the same exact-match check); merge requests;
  scout approvals; the bridge prompt op.
- **Answers:** a tap goes through the desk's tap path to the row; the row's source path applies it (signal the
  engine, press the prompt, merge, approve the scout spec, answer the lead). Approval-hold rules are unchanged.
- **"Needs you" card:** one pinned message in the home channel, edited when the open set changes; each line has the
  subject, a short question, the wait time, and either buttons (short questions) or a jump link to the full card
  in the spec's thread. Empty state: "Nothing needs you".
- **Ping:** one mention per newly opened question; edits do not ping; a burst within a short window pings once.
- **Old cards:** a tap on a card whose row is answered replies with "answered <answer> at <time> by <who>"; a card
  whose row was withdrawn (spec dropped, prompt gone) says so.

## Decisions after the builder check (2026-12-15)

User's answers (Discord, 2026-12-15):
- One "Needs you" card **per project**, in each project's home channel.
- **One ping per burst**: questions opened within a short window ping once ("3 new questions"); a lone question pings
  once. Edits never ping.

Lead's calls:
- **A new `questions` table**, keyed by question id, many open per subject: the engine allows one open wait per spec
  (`inbox.openWait` throws, `engine/lib/engine/inbox.js:111`) and every `openWaitFor`/`answerableWait` caller assumes
  it. Engine holds and parks keep their `waits` row and get a linked question row; other paths write only a
  question row. Columns add `source` (set by the writer's code path, never by message text), `answered_by`, and
  `withdrawn_at`/`withdrawn_reason`.
- **No engine, no loss:** the table lives in the project's engine database (`<project>.sqlite`), created on demand by
  the writer. Card drawing, the pinned card and pings run in the desk loop; S4 b makes that question loop run
  whenever the bridge runs for the project, independent of desk on-demand leads (still off, `TC_DESK_LEADS`). Until a
  path is converted it keeps its old behaviour.
- **Applying answers:** the engine records the answer; the path that owns the subject applies it. Engine holds and
  parks: the engine (today's signal). Permission prompts: the board applies it with today's `tmux-ctl approve …
  --expect` exact-match check; a failed press withdraws the row with its reason and posts it. Merge: the board's
  merge path (it re-checks the branch tip, `board/discord_merge.py`). Scout: `tmux-ctl scout approve|reject|revise`.
  Lead decision questions: delivered to the resident lead's window as a `[Desk] answer: <question id>: <option>` line.
- **Extra interactions** (merge Files/Diff, scout Revise/Reject with a typed reason) stay on the full card as extra
  buttons; the question row holds the decision only.
- **Closing stale rows:** the owning path withdraws a row when its subject resolves elsewhere (prompt answered at the
  terminal or gone, agent dead, merge tip moved: withdraw and re-ask, spec dropped). The pinned card drops withdrawn
  rows.
- **Honest old cards:** every tap that resolves through the table on an answered row replies "answered <answer> at
  <time> by <who>"; a withdrawn row replies "withdrawn: <reason>". Legacy `ab:ops:*`, `ab:perm:*`, `ab:scout:*`
  buttons keep their text until S4 d removes them.
- **Pinned card:** a second pinned message beside the status card, via a new outbox op added to the whitelist
  (`board/discord_feed.py:61`). Buttons for at most the 4 oldest open questions (Discord's 5-row limit, one row kept
  for "more"); the rest as jump links; when the text passes about 1,800 characters, "+N more" links to the list.
  Its text follows S4 a's shape.
- **Hold safety:** a hold's buttons on the pinned card carry the same `holdTag`; the tap regex changes in the engine
  and in the bridge's copy (`tools/discord-bridge/lib/desk.js:10` `TAP_RE`) together. `engine ask` and every
  non-engine writer can never create a hold-source row.
- **Lead questions:** the resident lead writes rows with `engine ask` extended for non-desk-lead use (no
  `deskLead.active` requirement, many open per lead); the `remote-discord` skill (protected) changes lead-side.
- **Where the full card goes:** a spec's thread when the row has a spec and that thread exists; otherwise the home
  channel. The pinned card links to it either way.
- **Answer rights:** the project's allowlist; the ops allowlist is untouched until S4 d.

## Left to the builder

- Schema: extend `waits` or add a `questions` table; migration of open rows.
- Per-path adapters and the order of converting them (engine holds/parks first, then permission prompts, merge, scout,
  lead, prompt op).
- The burst window for pings, and where the pinned card's message id is stored.
- How the lead's decision questions are written (an `engine ask` call from the lead; the `remote-discord` skill text,
  a protected file, changes lead-side).
- Task split and tiers.
