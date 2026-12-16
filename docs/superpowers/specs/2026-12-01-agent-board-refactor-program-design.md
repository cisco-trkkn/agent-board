# agent-board refactor program: thinking threads, a deterministic engine, a second brain

Date: 2026-12-01 · Status: approved by the user on Discord, 2026-12-01 01:36–02:32Z (Q1–Q9, §1–§7). Program spec: each stage (S0–S5) gets its own short spec, plan and engine run. Updated 2026-12-01 with the user's decisions 11–16 and the track T and chores of §6.

Inputs: the two audits of 2026-11-30 (what agents read; what runs), copied to `docs/superpowers/notes/2026-12-01-audit-guidance.md` and `docs/superpowers/notes/2026-12-01-audit-machinery.md`; the tech-debt notes on CI, tests, worktrees and Discord formatting, `docs/superpowers/notes/2026-12-01-tech-debt-tests-ci-discord.md`.

## Goal

The engine does the routine work of getting planned work done. One short-lived thinking agent per idea works through it with the user over a few hours, up to an approved spec and a checked plan. A second brain (an Obsidian vault, a separate project) holds knowledge across ideas, projects and time.

## Why

- **Requests queue behind each other.** The desk runs one on-demand lead at a time, and every free-form message becomes a queued ask. On 2026-11-30 asks L4–L8 waited up to 11.8 h behind lead L3. L3 had followed `orchestrator.md`'s queue-finished rules (ideas round, brainstorm, new SDD run) instead of the desk's one-line wrap-up. The desk's one-shot `/exit` landed while L3 was busy, and the desk marked the ask done without checking.
- **Bloat.** `claude/orchestrator.md` grew from 13.9 KB (2026-10-17) to 53.6 KB. About 43% of it is queue procedure the engine runs or will run. A lead starts at a measured 69–70K tokens before the user types; a teammate at 31–37K. The audit found 13 contradictions between rule files, and 7 between hooks and rules.
- **No single owner.** About 12 mechanisms watch for stalls (none saw an idle lead outside queue mode), about 10 paths restart or hand off a lead, about 15 post to Discord, and about 10 handle questions and permission prompts.
- **Leaked environment.** The `agent-board` tmux server's global environment carries `CLAUDECODE`, `CLAUDE_CODE_CHILD_SESSION`, `CLAUDE_CODE_SESSION_ID`, a messaging token and `AGENT_BOARD_LEAD=1`. Desk-typed leads lost their transcripts, and lead-only hooks can fire in other panes.

## Decisions (with the user)

1. **Front door (Q1, refined).** The user mostly has conversations: one thinking agent per idea, not an always-on resident lead. The desk's on-demand leads go.
2. **Engine duties (Q2):** queue keeper, instant answers by code, watchdog, the lead's assistant (chores), scheduler. Attention digest (3) is not in scope as its own item; the single question table (§3) covers it.
3. **Scope (Q3):** the full refactor, including the support layer (rules, hooks, memory) built before the engine.
4. **Thread lifecycle (Q4):** one Discord thread per idea, several at once (default cap 3). A thread ends at handoff, or at park with a summary saved to the vault.
5. **Thinking agent → engine line (Q5):** the thinking agent writes both the spec and the plan. The user approves the spec. The plan is checked mechanically, and the engine executes.
6. **The vault holds everything meant for humans (Q6):** ideas, decisions, lessons, thread summaries, reports. Agents search it when they judge it useful (Q7, looser), and every read is counted per thread and shown in status.
7. **Migration (Q8):** change agent-board in place, one stage at a time; each stage deletes what it replaces in the same merge.
8. **Principle (§3): deterministic first; efficiency is a top priority.** If code can decide it, code does it. A model is called only for judgment.
9. **The engine applies mechanical tasks itself (§3 lever 1):** a plan task whose steps hold complete code is applied by the engine when the patch applies cleanly and its verify command passes, with no model call.
10. **The second brain lives outside agent-board (Q9).** second-brain owns the vault layout and its search. agent-board ships only a client, and keeps working when the vault is down.

Added by the user later on 2026-12-01 (tech-debt notes):

11. **No Linux support.** Nobody will run agent-board on Linux. CI's ubuntu leg and the Linux-only code paths are debt to remove.
12. **Drop `#command-center`.** The overseer's chat duty needs no new home, so S1 deletes the overseer outright.
13. **Drop `#approvals`.** Approvals come only as buttons in the idea's own thread (S4). With both channels gone, `board/discord_ops.py` and the bridge's `_ops` side have no job left once S4's question table lands.
14. **Keep scout posts, in the project's own channel**, through the engine's outbound queue (S4), not the hard-coded `PROJECT = "agent-board"` of `board/scout_post.py:24`.
15. **Discord text is formatted gracefully.** Cards and buttons are fine; long text blocks are not (S4's formatter, S3's reply line).
16. **The whole test suite runs in under 5 minutes.** Many tests are cut and rewritten to get there (track T, §6).

## §1 Who owns what

| Part | Owns | Does not |
|---|---|---|
| User | ideas, spec approval, answers to questions | run commands for agents |
| Discord | the project's home channel, one thread per idea | carry machine chatter outside the right thread or channel |
| Thinking agent (one per thread, hours) | conversation, brainstorming, the spec, the plan, then `engine enqueue` and exit | run the queue, merge, watch others, start new work after handoff |
| Engine (deterministic, always on) | queue and execution; the life of every Claude pane (start, health, verified close, restart, context swap); one watchdog with one rule table; one question table; chores; schedules; every machine message to Discord; vault writes | hold conversations |
| Bridge | Discord in → engine inbox rows; engine outbox → Discord; thread messages → that thread's agent | decide anything |
| Vault (second-brain project) | ideas, decisions, lessons, thread summaries, reports; layout and search | live inside agent-board |
| Repo | specs, plans, code | hold memory, context or ideas |

Dropped: the desk's on-demand leads, the always-on resident lead, queue mode in `orchestrator.md`, and the duplicate hooks and watchers listed in the audits.

## §2 A thinking thread's life

- **Start.** The user opens a thread in a project's channel, types `think <idea>` in the channel, or taps "think" on a vault idea note. The engine creates the thread if needed. It then starts one agent in its own tmux window `think-<slug>`, in its own worktree on branch `think/<slug>`, with a short brief: the idea, the thread id, the project card and `thinker.md`. At most 3 threads run at once by default. A fourth waits, with a "queued" line in its own thread, never behind another thread's conversation.
- **Talk.** The agent replies only in its own thread. Questions are numbered lists or engine buttons. It may run teammates for research, searches the vault when useful, and hands chores to the engine (`engine chore …`) instead of doing them itself.
- **Hand off.** The user approves the spec in the thread. The agent writes the plan, `engine check-plan` validates it, the agent commits spec and plan on its branch and runs `engine enqueue`. The engine writes the spec's Decisions as vault notes and posts "queued #N" in the thread. It then closes the agent and verifies the process is gone.
- **Park.** The user says "park", or after 24 h of silence the engine asks "park?" with a button. The agent writes a summary, and the engine saves it to the vault, closes the agent and keeps the branch. "resume" starts a fresh agent from that summary.
- **Long threads.** When an agent's context gets heavy, the engine swaps in a fresh agent for the same thread and branch, with a handoff note. The thread sees one "refreshed" line.
- **Engine-run work reports into the same thread:** started, needs you (buttons), done (PR link) or failed (reason). One thread follows one idea from first message to merge.

## §3 The engine, deterministic first

**Principle.** If code can decide it, code does it. A model is called only for judgment (implement, review, diagnose a failure), on the cheapest tier that has worked for that kind of task, and every call is counted.

**Done in code, with no model:**
- **Threads:** creating the thread, worktree, branch and brief; `check-plan` (structure, tiers, verify commands, file overlaps); enqueue; Decisions → vault notes; verified close; timing of context swaps.
- **Execution:**
  - branch and worktree setup, and the test lock;
  - running each task's verify command and deciding green or red from its exit code and summary line;
  - retry policy;
  - merge, PR and push by the stored rules;
  - conflict detection;
  - CI watch and fetching failed-job logs;
  - metrics, ledgers and reports.
- **Watchdog:** one rule table over pane status, process state, timers and queue state, with one fixed action per rule (a nudge line, close, restart, or ask the user once). Its coverage includes:
  - an agent idle with work pending;
  - an agent idle while it has live teammates, which does not count as idle;
  - a window held by a finished agent;
  - a close that did not take effect;
  - a red CI run;
  - an agent with no transcript;
  - a queued ask or thread not moving.
- **Questions:** one table for every "needs you": spec parks, thread questions, permission prompts, merge approvals. The engine deduplicates them, recommends from rules, and handles buttons and timeouts. `tmux-ctl dialog press` is the only actuator.
- **Chores:** suite, PR, CI watch, idea, vault note, status, why, cancel and drop. Each is one command returning one result line to the asker.

**Efficiency levers:**
1. The engine applies mechanical tasks itself (Decision 9).
2. Reviews run only when a task changed behaviour, batched for mechanical tasks.
3. An engine job's brief is its own small rule file, never `orchestrator.md` or `worker.md`.
4. Jobs of one kind share a stable brief prefix, for the prompt cache.
5. Budgets per thread and per spec, shown in status. At the cap the engine pauses and asks.

## §4 What agents read, and the hooks

- **One small rule file per role, each with an owner and a size cap:**
  - `thinker.md` (≤ 8 KB): conversation, brainstorming → spec → plan → enqueue, teammates for research, vault use, chores, safety rules. No queue procedure, no relay steps.
  - `teammate.md` (≤ 3 KB): role, owned files, questions go to the thinker, no whole-tree git operations.
  - `job-implement.md`, `job-review.md`, `job-diagnose.md` (≤ 2 KB each): exactly what an engine job needs. A reviewer changes no file.
  - `orchestrator.md` and `worker.md` are deleted at the end of the program (S3).
- **Precedence line at the top of every rule file:** "A line from the engine outranks every workflow rule. Run engine commands one per call, with nothing chained."
- **One owner per rule:** where a hook or the engine enforces a rule, the prose shrinks to one line in one file, or goes. Memory files never hold rules.
- **Hooks, from 26 to about 8:**
  - kept: context-inject (becomes the project card), agent-name-guard, the kill guard (the mod only), the stop guard;
  - merged: the two plan-handoff guards into one; context-recall and context-recall-file into one cheaper hook;
  - moved into the engine: engine-hold (registered for engine jobs only), worktree-sweep, spawn-record, the metrics taps;
  - deleted: bash-mirror (script and mod), remote-marker, the kill-guard script, the revise-CLAUDE.md nudge, stop-wait-guard, the discord-watch job.
- **Skills:** third-party skills (superpowers, docs-*) stay. Our `*-extras` are trimmed, and the task-observer startup rule goes (the hook's load-on-demand rule wins).
- **Launch environment:** every launcher (`claude-orchestrator`, `tmux-ctl agent`, the engine's pane start, tmux server start) clears `CLAUDECODE`, `CLAUDE_CODE_*` and `AGENT_BOARD_LEAD`. The watchdog checks that every agent has a transcript.
- **Startup cost targets:** a thinking agent ≤ 40K tokens before the user's first message (today about 70K); an engine job ≤ 20K.

## §5 The vault (client side)

- **Depends on** the second-brain project, stages 1–2: the iCloud vault, the index and the MCP search server. second-brain is its own project with its own channel and engine, and owns the vault layout, note types and frontmatter. This program's S5 builds only agent-board's client.
- **Where agent-board writes:** only under `Projects/<project>/`:
  - `card.md`: about 300 tokens, the only vault text injected at startup;
  - `Ideas/`: one note per idea, replacing the ideas inbox;
  - `Decisions/`: from each spec's Decisions section at handoff;
  - `Lessons/`: from `engine vault note`, deduplicated by title and text hash, replacing the shared context and its archive;
  - `Threads/`: parked and finished thread summaries;
  - `Reports/`: queue and morning reports, and outcomes.
- **Writes:** the engine writes files through one module (`vault.js`), with no model. Each write goes to a local outbox first and is replayed until the vault accepts it, so nothing is lost while the vault is down.
- **Reads:** agents use second-brain's own search tool when useful. A PostToolUse hook counts each call's tokens per thread, and the engine shows them in status. When search is down, agents work without it, status says `vault: down`, and nothing in the queue waits on the vault.
- **Migration, inside S5, scripted and one-way:**
  - the ideas inbox becomes idea notes, with done ones marked;
  - the shared context and its archive become lessons, plus the project card;
  - auto-memory rules move into the rule files and its facts into lessons, then the memory files are emptied;
  - old handoff docs stay where they are, as history.

## §6 Stages

Each stage gets its own short spec, plan and engine run. Each adds its new parts and deletes what it replaces in the same merge, never before the replacement is merged and tested.

| Stage | Adds | Deletes |
|---|---|---|
| **S0 Quick fixes** (small, now) | launchers clear the leaked environment; the desk's on-demand leads are off (the desk keeps command words; free-form text goes to the resident lead as before); a "run engine commands alone" line | the task-observer startup row; stale truncation warnings; the dead `claude/skills/tmux-orchestrator`; context-canary's `$TMPDIR` sentence; the stray fake-backend test engine process |
| **S1 Engine owns panes + one watchdog** | pane lifecycle in the engine (start, health, verified close with retry then kill by PID, restart, context swap); the watchdog rule table | `relay` and relay.py, `lead-restart`, the desk lifecycle and `lead_tmux.js`, the night, run and stall watches, the notifier idle alerts, the discord-watch job; the whole overseer (`bin/claude-overseer`, `bin/tmux-overseer`, overseer ensure), with no replacement (Decision 12); the Linux-only code paths in files S1 touches (Decision 11); the tests of everything it deletes (about 23 files, 7.2K lines, among them `desk_lead.test.js`, `test_relay.py`, `test_discord_watch.py`, the watch, stall, notify, lead_state, liveness and overseer tests, `e2e-overseer.zsh`) |
| **S2 Lean engine jobs** | job rule files; the engine applies mechanical tasks; reviews only on behaviour change; budgets | `worker.md` for engine jobs; self-requested reviews in jobs |
| **S3 Thinking threads** (replaced 2026-12-15 by `2026-12-15-s3-thinking-threads-design.md`: parts a, b, c, old and new side by side; this row is history) | `thinker.md`, `teammate.md`, with one reply-shape line in `thinker.md`: short answers, numbered lists for choices, detail in a file or in follow-up messages (Decision 15); thread routing in the bridge; `think`, `park`, `resume`; engine-run context swaps | `orchestrator.md`, `worker.md`, the handoff skill, queue mode, the desk's free-form path; their tests (about 9 files, 1.1K lines: the orchestrator, handoff and queue-rule pins, `desk_read.test.js`) |
| **S4 Chores, one question table, fewer hooks** | `engine chore …`; one question table and answer path, approvals only as buttons in the idea's thread (Decision 13); one Discord formatter in the engine's outbound module that every machine message goes through: a headline line and at most about 8 bullet lines, longer detail split at paragraph boundaries into thread replies or attached as a `.md` file, never a cut inside a code fence, never a whole-message code fence (Decision 15); a short sent-text log so formatting can be measured; scout posts to the project's own channel through the outbound queue (Decision 14); worktree-sweep inside the engine, archiving `.superpowers/*.md` at finish and treating `.superpowers/` as removable (today it keeps every SDD worktree: 9 merged ones are held) | about 18 hooks (§4); `tmux-ctl approve`'s separate policy; the bridge `prompt` op; the scattered Discord posters and their 2,000-character hard cuts (`board/discord_ops.py`, `discord_controls.py:47`, `bridge.js`, the code-fence wrap of `lib/commands.js:73`); `#command-center` and `#approvals` with all of `board/discord_ops.py` and the bridge's `_ops` side (Decisions 12, 13); the tests of what it deletes (about 22 files, 6.8K lines, plus `test_discord_ops.py` and the ops zsh tests); tests for subjects that move rather than go are rewritten to the track T rules |
| **S5 Vault client** (after second-brain stages 1–2) | `vault.js`, the outbox, read counting, the migration | the ideas inbox; the shared context files and the recall hooks; the memory files |

**Track T: every test in under 5 minutes (Decision 16).** *Replaced by `2026-12-01-ab-testing-model-design.md`; the rest of this paragraph and its steps are history.* Its own track beside S1–S5, starting after S0 merges; it never edits files a running stage edits, and never rewrites tests a stage is about to delete. Today a full `tools/tests/all.zsh` run takes 8m50s–12m27s on 12 cores, about 6,700 job-seconds; under 5 minutes needs about 2,700 or less, and no job over about 120 s. The stages delete only about 10% of that time. Rules for every rewritten test: one real run per external boundary (git, tmux, gh, node) per module, the rest on canned output; no meta-test that reruns other suites (the leak snapshot moves into `all.zsh`, once per run); table tests over near-copies; no fixed sleeps (poll with a timeout); enforced caps (a job over 60 s fails, `# slow-ok` allows 120 s for at most 5 jobs, the suite over 300 s fails). Steps, one PR each with a before/after `all.zsh` time:
1. T1, structural: delete the remaining meta-tests (`test_metrics_backfill_privacy`, `test_scout_isolation`, `test_all_runner.zsh`; `test_improve_isolation` was removed on 2026-12-01 at the user's request) for a runner-level snapshot; split the engine node job per test file and fix or delete its timer-flaky tests; caps on in report-only mode. About 1,300 s off.
2. T2–T5, by family: `metrics_*` (1,071 → 250 s), scout/dream/discover (849 → 200), `worktree_*` (686 → 150), `improve_*` (378 → 100).
3. T6, the zsh tail: no fixed sleeps, one real tmux run per module; caps turn red.

**Chores outside the stages:**
- **CI (Decisions 11, 16):** *folded, with the Linux chore's CI part, into §4 of `2026-12-01-ab-testing-model-design.md`; the Linux code paths below stay a chore. History:* drop the ubuntu matrix leg; restrict `push` to `main` (each PR commit runs twice today); run `tools/tests/all.zsh` instead of the serial zsh step, so the engine, bridge, docs-skill, statusline and hook suites run in CI too; move the actions off Node 20. CI runs the full suite and may take longer than 5 minutes on the 3-core macOS runner: the user accepted that on 2026-12-01; the 5-minute rule applies to local runs.
- **Linux code (Decision 11):** remove the Linux-only branches S1 and S4 do not delete with their files (`tools/lib/discord.zsh:190-193`, `tools/lib/awake.zsh:15-16`, `board/restore.py:56`, `bin/tmux-ctl:399`, `bin/tmux-dash:58`, `tools/tests/lib.zsh:66`).

## §7 Safety and tests

- The stage's PR checks are green. Tests that pin old wording (`tools/tests/test_queue_engine_rule.zsh`, `test_queue_ask_rule.zsh`, `board/tests/test_boundary_rules.py`) change in the same merge as the wording.
- **Regression scenarios:** the four failures of 2026-11-24 to 2026-11-30 are replayed on a scratch tmux server (`-f /dev/null`), and each must be caught by the watchdog or made impossible:
  1. a handoff with no relay;
  2. an engine command wrapped in a chain;
  3. a lead that keeps working after its wrap-up, plus a close that does not take effect;
  4. a lead with no transcript.
- **Measured acceptance per stage:**
  - startup tokens (thinker ≤ 40K, job ≤ 20K);
  - model calls per spec;
  - time to first reply in a thread.
- **interiors smoke test after each stage:** start a lead, run one engine command, close it cleanly.
- **Rollback** is reverting the stage's merge.

## Open items for the stage specs

- The exact watchdog rule table and its timers (S1).
- How a context swap decides "heavy" (S1/S3): the context guard's threshold or a token count.
- The mechanical self-apply check: the patch format and what counts as "applies cleanly" (S2).
- The thread cap's default, and whether it is per project or global (S3).
- `vault.js`'s note format: second-brain's spec owns it; S5 follows it.
