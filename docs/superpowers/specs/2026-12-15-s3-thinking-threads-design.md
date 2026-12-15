# S3 rethought: thinking threads that keep what the lead learned

Date: 2026-12-15
Status: approved by the user 2026-12-15 (after builder check)
Replaces: the S3 row of `docs/superpowers/specs/2026-12-01-agent-board-refactor-program-design.md` §6.
Evidence: `.claude/reports/recon-s3.md` (what S3's deletions would remove; lead startup cost).

## Why

The user wants two things from S3 (2026-12-15):

1. **Per-idea threads.** Each idea gets its own Discord thread and its own thinker, which the user can `think`,
   `park` and `resume`, instead of one lead in one channel juggling every idea, every hold and every status
   question.
2. **The lead costs less.** A lead starts at about 47.7K tokens (three real sessions, 12-11 and 12-15), but the
   larger cost is a day-long Opus conversation that re-reads everything every turn. Short threads that hold one
   idea each, and carry only what that idea needs, cut both.

And one constraint the user added: the program's S3 would delete `claude/orchestrator.md`, `claude/worker.md`, the
handoff skill and queue mode, but those files hold real lessons from real failures (recon: plain-`claude` restart
lost the plugin, b34fc9c7; `pkill` killed the whole team; one `git stash` removed a teammate's edits; the rule 3 gate
exception; …). S3 must reach its goals **without losing that work**.

## Goals

1. **Every rule has a home or a reason.** An inventory of each rule in the deletion targets, each tagged with its new
   home or with "obsolete because …". Nothing is deleted without one. The user reviews this table (the main gate).
2. **Thinkers per idea, with read-only helpers.** A thread's thinker brainstorms with the user and writes the spec.
   It may start read-only helpers (recon, builder checks, measurements) so questions get answered mid-conversation
   (user chose this, option B, 2026-12-15). Once the user approves the spec, the up-front plan and the run are
   engine jobs; the thinker does not plan, implement, review or merge. The thread parks when its spec is queued;
   `resume` reopens it when the spec needs the user again.
3. **No home thinker.** The home channel has no long-running session (user chose A, 2026-12-15): the desk answers
   status words (`status`, `queue`, …), holds come as buttons in the idea's own thread (S4 b), `idea:` files
   directly, and any real conversation, a regroup included, opens a thread.
4. **Cheaper.** A thinker's startup is measured against today's lead (47.7K) and the program's target (under 40K);
   the thinker rules are small because they carry only brainstorming, Discord and read-only-helper rules.
5. **Old and new side by side** until the user says go: today's lead keeps working through S3 a and S3 b.

## Non-goals

- The one question table and buttons-in-thread mechanics (S4 b); S3 b depends on them.
- Engine job rule files themselves (S2 creates `claude/jobs/*.md`); S3 a adds to them only what moves out of
  `worker.md` and the lead rules.
- The vault and the ideas inbox's replacement (S5).

## Anti-goals (a failure even if it works)

- A lesson lost: a rule deleted with no home row, or moved to a file that the agent who needs it never reads.
- A thinker that quietly grows back into a full lead (teams of implementers, merges, queue running).
- Threads that cost more than the lead they replace (e.g. many idle sessions kept alive).
- A switch-over with no way back: S3 c runs only after real use and the user's go.

## Constraints

- `claude/orchestrator.md`, `claude/worker.md` and the lead skills are protected
  (`docs/superpowers/improve/protected.txt`): an engine-run plan that edits them raises an approval hold per write.
  S3 parts run lead-side or with the user's holds.
- S1 b is editing `orchestrator.md`, engine-queue, queue-mode and tmux-orchestrator today (S1 b Task 28): S3 a's
  plan waits for S1 to merge. S3 b's plan waits for S4 b (holds as buttons in a thread need the one question table).
- `claude/orchestrator.md` is capped at 14000 bytes by `tools/tests/test_lead_rules.zsh:33`; many tests pin the
  targets (list in recon §3: `test_lead_rules.zsh`, `test_worker_rules.zsh`, `test_plugin.zsh:154`,
  `test_install.zsh`, the handoff and guard tests, `engine_hold.test.js:123`, `test_improve_class.py:59`, …).
- References that move with the files: `bin/claude-orchestrator:98-99`, `bin/tmux-ctl:596`, `install.sh`,
  `docs/CUSTOMIZATION.md`, `README.md`, hooks (`handoff-arm`, `plan-handoff-guard`, `lead-stop-guard`,
  `spec-boundary-nudge.sh:40`, `context-size-guard.sh:65`, `remote-ask-guard`), `engine/lib/engine/core.js`
  `briefFor`.
- The program's "about 9 files, 1.1K lines" of S3 tests is stale: `engine/test/desk_read.test.js` does not exist; the
  desk free-form path is `engine/lib/desk/schema.js:11` and `lifecycle.js:263`, and S1 c removes much of it.
- Startup today (recon): about 26K of 47.7K is fixed by Claude Code (eager tool schemas); about 12–14K is
  agent-board's (rules 3.5K, startup context 3.9K, skill and agent lists 5.8K, CLAUDE.md and memory 1.7K). An
  Agent-tool helper starts at 15–20K.

## Approaches

- **A. Three parts, old and new side by side (chosen by the user).** S3 a migrates the rules (inventory + new rule
  files, deletes nothing); S3 b builds threads next to today's lead; S3 c deletes, only after real use and the user's
  go, each deletion backed by its inventory row.
- B. One spec, one switch-over merge. Faster on paper; no fallback if threads have a gap; every protected-file hold at
  once.
- C. Only S3 a now, threads designed later. Keeps the lessons early, delays the cost win.

## Design (decided with the user)

### S3 a: the rule migration (deletes nothing)

- **Inventory** `docs/superpowers/specs/s3-inventory.md` (or a table in S3 a's spec): one row per rule or section of
  `claude/orchestrator.md`, `claude/worker.md`, and the skills `handoff`, `queue-mode`, `resume-lead`,
  `engine-queue`, `remote-discord`, `tmux-orchestrator`. Columns: source (file:line), rule in one line, the failure
  or decision it encodes (commit or note, when known), new home, or "obsolete because …".
- **New homes:**
  - `claude/thinker.md`: what a thread's thinker needs: brainstorming and spec writing, Discord reply rules (with
    S4 a's shape), park/resume, how to start, brief and shut down read-only helpers (name each, report by message,
    never edits, never asks the user), and the general lessons any session needs (e.g. `agent-board lead --continue`
    never plain `claude`, quoted heredocs, never `pkill`, never move HEAD in a shared checkout).
  - `claude/helper.md` (the program's `teammate.md`): the rules a read-only helper follows.
  - Engine job rules (S2's `claude/jobs/*.md`): implementer, reviewer, worktree and commit rules that leave
    `worker.md` and the lead's team rules.
  - Kept skills: `remote-discord` (any thread talking to the user), the general part of `tmux-orchestrator`; the
    handoff doc's fields become the park/resume summary format.
  - Obsolete (expected, to be confirmed row by row): relay steps, team respawn (`resume-lead`), the `[Watch]`
    section (S1 b), queue-mode's lead-run procedure once the engine owns queue and report, the desk free-form path.
- **Size targets:** the program's caps (thinker 8 KB, teammate 3 KB) are targets, not limits that force deletion: if
  kept content does not fit, it moves to a skill the thinker loads on demand, never out. The plan measures thinker
  startup tokens against 47.7K and 40K.

### S3 b: threads, beside today's lead

- **Per-idea threads:** the bridge routes each idea to its own Discord thread; `think <idea>` opens a thread with a
  thinker started from `thinker.md`; `park` ends the thinker and stores the park summary; `resume` starts a new
  thinker from that summary (engine-run context swap, replacing the handoff relay for threads).
- **Thinker lifecycle:** one thinker per active thread; a thread's thinker ends when its spec is queued (the thread
  parks) or the user parks it. No idle thinker is kept alive. The engine starts and ends thinker panes (S1's pane
  lifecycle).
- **After approval:** the thinker queues the spec (`tmux-ctl engine enqueue …` with the user's integration answer)
  and the engine runs the up-front planner, the plan and the integration as jobs. Holds and parks for that spec post
  as buttons in its thread (S4 b).
- **Home channel:** the desk's command words answer status and queue questions; `idea:` files; free text in the home
  channel opens a thread (no home thinker).
- **Side by side:** today's lead (`orchestrator.md`, handoff, queue mode) keeps working; the user can use either.

### S3 c: deletions, after real use

- Runs only after the user has used threads for real (proposed: a week) and says go.
- Deletes `claude/orchestrator.md`, `claude/worker.md`, the handoff, queue-mode and resume-lead skills, and the
  desk's free-form path, with their tests and references (Constraints list), each deletion citing its inventory row.

## Decisions after the builder check (2026-12-15)

User's answer:
- At most 3 active thinkers. A thinker idle for more than 1 hour (the prompt-cache window) parks itself: it writes
  the park summary, including any question it was waiting on the user for, and the thread shows "parked; reply to
  reopen". A reply in a parked thread reopens it from the summary. A 4th `think` asks the user which thread to park.

Lead's calls (shown to the user with the question):
- Words: in the home channel `pause`/`resume` keep their engine-dispatch meaning (`engine/lib/desk/match.js:59`);
  `think <idea>` (home channel) opens a thread; inside a thread the user types `park` and `reopen` (`reopen`, not
  `resume`, so it never collides with the desk word). The bridge's own tap regex copy
  (`tools/discord-bridge/lib/desk.js:10` `TAP_RE`) changes with the desk's.
- Side by side (S3 a, S3 b): free text in the home channel still goes to today's resident lead; a thread opens only
  with `think`. "Free text opens a thread" (Goal 3) starts with S3 c.
- Dependencies: S3 a waits for S1 and S2 (S2 creates `claude/jobs/`, where worker and team rules move). S3 b waits
  for S1's pane lifecycle (start with a brief, verified close, context swap) and S4 b. S3 b starts with a spike: how
  a user's message in a thread reaches that idea's thinker session (bridge thread keyed by idea slug via the existing
  `thread` op, `tools/discord-bridge/bridge.js:180`, plus inbound routing to the thinker's pane) — its biggest
  unknown.
- A thinker is a lead-style session (only that kind holds the Discord channel), started by a
  `bin/claude-orchestrator` variant with `thinker.md` and trimmed skill and agent lists; its startup is measured
  against 47.7K and the 40K target.
- Inventory: one row per heading or bullet of the sources, with a test that every heading and bullet has a row. A
  row the user rejects blocks only that row's deletion in S3 c. Lessons that fit no other home go into an on-demand
  `lessons` skill the thinker loads.
- S3 c's "real use": at least 3 ideas taken from `think` to a queued spec in threads, with no fallback to the old
  lead needed, plus the user's go. Rollback is reverting S3 c's merge.
- `helper.md` replaces the program's `teammate.md` (helpers are read-only).

## Left to the builder

- The exact split of S3 b into tasks, and which parts need S1's pane lifecycle vs S4 b's question table first.
- The park summary's format (start from the handoff doc's fields).
- How a thinker is started (a lead-style session with `thinker.md` vs an Agent-tool-style session) — measure startup
  for both and pick the cheaper one that can still start helpers.
- Whether `helper.md` is a file or a section of `thinker.md` (helpers are started by the thinker's brief).
