# Audit: what agent-board's Claude agents read (audit-guidance, 2026-11-30)

Read-only. Paths are relative to `~/agent-board` (main, 746e882) unless absolute. Token figures are bytes / 4 unless marked "measured". "(inferred)" marks what I did not read.

**Answer to the user's question.** Mostly bloat and confusion for the lead, much less for teammates. The superpowers pairing skills, `worker.md`, the shared context file and the handoff skill still earn their place. `claude/orchestrator.md` does not: it grew from 13.9 KB (2026-10-17) to 53.6 KB (2026-11-30), about 35% of it is queue procedure (lines 77-121), much of which the engine already runs, it is given unchanged to desk leads whose brief contradicts it, and the task-observer rule in it contradicts the SessionStart hook.

Session kinds: **L** resident lead, **D** desk (on-demand) lead, **T** teammate, **W** `tmux-ctl agent` worker, **E** engine job (implement/fix/review/architect), **A** every Claude session, **H** headless script prompt.

## 1. Inventory

| Item | What it does | Loads in | Size | Verdict | Reason (evidence) |
|---|---|---|---|---|---|
| `claude/orchestrator.md` | Lead rules, appended to the system prompt | L, D | 53,570 B ≈ 13.4K tok | rewrite (target ≤ 12 KB, inferred) | `bin/claude-orchestrator` last lines; D too: `engine/lib/desk/lead_tmux.js:23,52`. Per block in section 2 |
| `claude/worker.md` | Worker and teammate rules | W, E (appended, `bin/tmux-ctl:586-587`); T (told to Read it) | 7,426 B ≈ 1.9K | rewrite: split interactive / engine-job | E reviewers and architects get "Commit your work" (`worker.md:59`) and every E job gets "requesting-code-review … before you report" (`worker.md:13-15`) |
| `claude/CLAUDE.md` (= `~/.claude/CLAUDE.md`, symlink) | Skill pairings + zsh/tmux/test gotchas | A | 3,926 B ≈ 1K | keep, trim | Pairings (lines 1-14) repeat the extras' own descriptions; several gotchas matter only for agent-board work |
| `claude/overseer.md` | Read-only cross-project assistant | overseer only (`bin/claude-overseer:26`) | 3,288 B | merge into engine status; keep `/ideas` grouping as a chore | Status/why answers are the new engine's job; the engine desk already answers `status`, `why` with no model (`engine/lib/desk/match.js:58-61`) |
| `claude/dream.md` | Nightly condensing of shared context | H (`board/dream.py:228`) | 17,074 B ≈ 4.3K | keep; engine schedules it | Self-contained, output checked by script |
| `claude/discover.md` | Rank improvement candidates | H (`board/discover.py:192`) | 1,536 B | keep as engine chore | Forbids proposals on orchestrator.md/worker.md, so this loop can never prune them |
| `claude/scout-evaluate.md`, `scout-draft.md` | Weekly trend scout | H (`board/scout_eval.py:37`, `scout_draft.py:170`) | 1,881 + 1,959 B | keep as engine chore | Self-contained |
| `claude/improve-rank.md` | Order improvement proposals | H (`board/improve_pick.py:49`) | 695 B | keep as engine chore | Self-contained |
| `claude/analytics.md` | Three weekly recommendations | H (`board/metrics_recommend.py:14`) | 1,930 B | keep as engine chore | Also bars edits to the orchestrator prompt |
| Desk lead brief `brief()` | Per-ask file a D lead is told to read | D (`engine/lib/desk/lifecycle.js:35-55`) | 1.8-5.8 KB (L1-L5) | delete with the desk (if retired); else rewrite | One line about wrap-up (`:51`) against 54 KB of orchestrator.md; spec asks get no "when finished" line (`:49`) |
| `[Desk] wrap up` line | Ask for a note, then stop | D (`lifecycle.js:31`) | 250 B | delete with the desk | orchestrator.md has no rule for it (only `[Desk] answer/reply`, line 298) |
| Engine worker brief `briefFor` | Spec, plan, task text, report contract | E (`engine/lib/engine/core.js:1229-1277`) | per task | keep; make it the whole rule set for E | Short and exact; line 1249 defers to worker.md, which conflicts (see Conflicts) |
| Architect case file | Frontier decision on a failed step | E architect (`engine/lib/engine/architect.js:38-71`) | per case | keep | Self-contained; still launched with worker.md (inferred from `backend/claude_tmux.js:95-99` → `tmux-ctl agent`) |
| Plugin skill `handoff` | Relay the lead; replace a teammate | L on invoke | 13,495 B ≈ 3.4K | rewrite (shorter, `relay` as one command) | 133 lines, many branches; step 4 text "This window restarts as a new orchestrator" (`:102`) is the sentence failure 1 echoed (inferred); relay is last (`:107`) |
| Plugin skill `tmux-orchestrator` | tmux-ctl reference | L, W, T on invoke | 6,599 B ≈ 1.6K | keep; drop the orchestrator.md copy | `orchestrator.md:226-254` repeats it |
| `claude/skills/tmux-orchestrator` | Old copy of the above | nowhere (not in `~/.claude/skills`; `install.sh:192` moves it aside) | 7,553 B | delete | Differs from the live one; still says long briefs truncate (`:73`) |
| `writing-plans-extras` | 14 plan rules | L, W when planning | 13,892 B ≈ 3.5K | keep, trim | Needed by the engine (§14 manifest); mostly incident-derived checklists |
| `subagent-driven-development-extras` | Green-before-review, batching, ledger archive | L when executing | 6,732 B ≈ 1.7K | keep for lead-run; move into engine for engine-run | Engine already bounces, reviews and archives ledgers (`integrate.js:492-499`) |
| `requesting-code-review-extras` | Evidence checks in review prompts | L, W, E | 5,823 B | keep; add to engine reviewer brief (inferred it is absent: `core.js:1237` has two sentences) | |
| `test-driven-development-extras` | Isolation seam, leak check, real probe | implementers | 7,221 B | keep | Quality rule, engine-independent |
| `docs-compose` + 4 `docs-*` | Claude Docs writing | A on trigger; descriptions always | 45.4 KB bodies; ~1.5 KB descriptions | keep, out of this refactor | Only link to the workflow is the confirm gate quoted in `orchestrator.md:213-216` and `worker.md:83-88` |
| `gitlab-ci-loop` | Push/watch/fix CI | A on trigger | 16.6 KB | keep; the new engine's "CI watch" chore should call it | `orchestrator.md:155` "If installed" |
| `fix-merge-conflicts` | Resolve conflicts | A on trigger | 1.4 KB | keep | |
| `writing-for-agents` | How to write skills/rules | A on trigger | 10.9 + 2.6 KB | keep; use it for the rewrite | |
| `retro` | Session retrospective | user only (`disable-model-invocation`) | 4.4 KB | keep | Costs nothing until typed |
| `context-canary` | Per-turn degradation line | user only | 6.5 KB | rewrite or delete | Says the handoff skill "writes to `$TMPDIR`" (`:57`); the real one writes to `~/.local/state/agent-board/handoffs` and relays (`handoff/SKILL.md:36,107`) |
| superpowers 7.1.2 plugin skills | House workflow | L, W, T, E on invoke | writing-plans 27.5 KB, SDD 23.9 KB, brainstorming 16.7 KB, finishing 7.8 KB | keep | Interactions only: four of its defaults are overridden locally (Conflicts C6-C8) |
| superpowers `using-superpowers` injection + routing notice | SessionStart text | A (T are told inside it to skip it) | 7,779 chars ≈ 1.9K, measured | keep (third party) | `<SUBAGENT-STOP>` block still costs each teammate the full text |
| `task-observer` skill | Observation log protocol | L if following `orchestrator.md:146` | 44,715 B ≈ 11K | on demand only; delete the orchestrator row | Hook says load it "only to write an observation…" (`claude/hooks/task-observer-session-start.sh:52`) |
| `task-observer-session-start.sh` | One-line state + rule | A (workers get exemption) | ≈ 600 chars | keep | The newer, cheaper rule |
| `task-observer-review.sh` | Mon/Wed/Fri headless review | H (launchd) | n/a | machinery auditor | Not agent-facing |
| Shared context `<project>.md` + `context-inject` | Facts curated by lead, 8 KB cap | L, D, T, W, E in tmux | agent-board 7,902 B, interiors 6,612 B ≈ 2K | keep | Useful. But agent-board is 290 B under cap; interiors repeats "fresh worktree lacks artefacts" in about 7 entries and still says "branch fast-test-suite until merged" though `pipeline/testrun.py` is on main (inferred merged) |
| Context archive + `context-recall`, `context-recall-file` | Inject archived entries by path, ≤ 4 KB | same | archive 117 KB (agent-board), 44 KB (interiors) | keep; machinery auditor | Bounded, silent on error |
| Preface "propose additions as 'Context learned'" | Asks every agent for proposals | all of the above, incl. E | 1 line | rewrite for E | `grep -rn "Context learned" engine/lib` finds nothing: engine job proposals are dropped |
| Auto-memory `MEMORY.md` | Per-project feedback index | L, D, T (mine had it) | interiors 725 B, agent-board 635 B, master-gcp 1.4 KB | keep, prune | 3 of 5 interiors entries are lead-only and duplicate rules/hooks; stale paths below |
| Stale memory entries | | | | rewrite | agent-board `workspace-conventions.md` names `~/.claude/orchestrator.md` and `worker.md` links (both absent) and `~/.claude/ideas/`; `worktree-isolation.md` says long briefs truncate (fixed: `bin/tmux-ctl:607-608`) |
| Ideas inbox convention | `idea:` → file; ideas round | L, D | file: agent-board 75 KB, 41 open; rules 3 KB | move filing into engine (exists: `desk/actions.js:171-175`); ideas round stays resident-lead only | `orchestrator.md:61-76` |
| Handoff docs | Next lead's input | L, D | e.g. 8,455 B ≈ 2.1K | keep for resident lead | `CLAUDE.md` and `handoff/SKILL.md:40` both define "recent handoff" |
| Desk handoff notes | Next D lead's input | D (inlined, `lifecycle.js:53`) | 1.6-4.8 KB | delete with desk | Second handoff format |

Not audited: plugin JS mods, guard hooks' code (read only where a rule depends on one).

## 2. orchestrator.md block by block (Q1)

"Engine now" = code read. "Will" = the decided new direction (inferred mapping).

| Block (lines, bytes) | Engine does it now | Engine will | Resident lead only | Dead / redundant |
|---|---|---|---|---|
| Default team (6-31, 2.4K) | no | no | team sizing, briefing, file ownership | name-every-agent (12-16) and the shutdown wait (31) are hook- or script-enforced |
| Handoffs (33-57, 2.8K) | no | queue restart after relay (45) goes away | start-from-doc, when to relay | 53 spec-boundary handoff if specs run in the engine; 47 explains an old confusion |
| Ideas filing (59-63, 0.7K) | `idea` verb | yes | `idea:` typed at the terminal | 💡 reaction rule when desk owns the channel |
| regroup + Next steps (64-76, 2.3K) | no | no | all (brainstorming with user) | none; must never reach D leads |
| Queue step 1, up-front answers (77-78, 3.8K) | integration/push stored via `enqueue` | ask nothing: engine takes flags | asking the user, once | `metrics batch start` bookkeeping |
| Queue step 2, run each spec (79-80, 3.3K) | branch/run/merge/PR, metrics, outcome | yes | only a lead-run spec's plan + SDD | metrics commit, awake checks, boundary handoff |
| Up-front planning, stale, gates, pinned merge (81-96, 5.0K) | stale → `refresh` job (`strategy/spec_driven.js:356-357`); gates (`core.js` ~1446) | registry analyse, gates, merge pinning | planner dispatch | stale and entry-gate text on the engine path |
| Queue steps 3-5 (97-102, 2.8K) | skip-on-fail via architect; morning report (`queue_report.js`); `awake off` (`:254`) | yes | rulings appended for lead-run specs | the whole hand-written report |
| Engine queue (103-121, 3.9K) | this is the engine contract | replace with ~10 lines | `your turn`, `awaiting you` relay | the fallback "run the queue as steps 2-5 say" (107) is the reason steps 2-5 survive |
| Scout approvals (122, 0.8K) | no | yes (schedule/enqueue) | no | |
| Shared context (124-131, 1.8K) | no | no | curating | "Over 8 KB" is the nightly job's |
| Plan comments (133-138, 0.4K) | no | no | all | |
| Workflow table (140-168, 2.8K) | strategy covers execution/review for engine specs | | brainstorming, planning, finishing | row 146 (task-observer) wrong; extras column repeats CLAUDE.md |
| Models and effort (170-196, 2.4K) | engine picks tier per job | | teammates outside plans | tier/effort map repeats the SessionStart routing notice; 194-196 partly enforced by gates (inferred) |
| Teammate rules (198-224, 2.3K) | no | no | all | rule 3 repeats `worker.md:82-89` |
| Windows (226-254, 2.3K) | no | no | `agent`, `tests` | repeats tmux-orchestrator skill; 251-253 truncation warning is stale |
| Controlling agents (256-290, 2.9K) | `[Watch]` comes from the board | one engine watchdog | peer/teammate control | 266-269 triple-covered (hook, handoff skill, memory) |
| Remote: Discord (292-317, 4.1K) | desk/bridge post status, questions, controls | yes | reply style, attachments, access ban | with desk on, 298 voids every plugin sentence below it; 306 and 308 repeat each other |
| Approval protocol (318-343, 2.8K) | bridge buttons | yes | none | fallback only when no bridge runs (321) |
| Discord controls (345-350, 0.7K) | pause/resume/skip | yes | ✅/❌ | with desk on, 298 sends 🛑▶️⏭️ to the engine |
| Rules (352-387, 3.4K) | merges/pushes for engine specs | | permission, shared-checkout, brief-writing rules | 376-383 stalled-teammate rules overlap the handoff skill's teammate mode |

Estimate (inferred from the byte column): queue and scout lines 77-122 (19.4 KB) plus the approval protocol and controls (318-350, 3.5 KB) are the engine's now or soon, about 43% of the file as an upper bound (the lead keeps the up-front questions, planning and lead-run specs). The upfront/engine blocks are also gated on `docs/superpowers/metrics/configs/*.md`, which agent-board has and interiors does not, so interiors leads carry about 8 KB that can never apply there. Refactor note: `tools/tests/test_queue_engine_rule.zsh`, `test_queue_ask_rule.zsh` and `board/tests/test_boundary_rules.py` assert on this file's text and must change with it.

## 3. Token cost before the user says anything (Q2)

**Measured** (first assistant call's input + cache tokens in session transcripts, 2026-11-30): four agent-board leads on Opus 5.5 = **69.1K to 70.3K** (two of them the desk leads L1 and L2); an interiors lead's first recorded call 49.3K (looks like a post-compaction start, not comparable). Teammates = **31.4K-36.9K** across about 25 sessions.

Lead breakdown (transcript attachment sizes, chars / 4; session 021fed18):

| Contributor | Chars | ≈ tokens |
|---|---|---|
| orchestrator.md (in system prompt) | 54,391 | 13.6K |
| Skill listing | 26,459 | 6.6K |
| Rest of system prompt (incl. ~2.1K memory instructions) | ~12,800 | 3.2K |
| Agent-type listing | 12,700 | 3.2K |
| Deferred tool names | 8,571 | 2.1K |
| superpowers injection | 7,779 | 1.9K |
| Shared context | 7,213 | 1.8K |
| CLAUDE.md + MEMORY.md | 6,694 | 1.7K |
| MCP instructions | 5,364 | 1.3K |
| task-observer line, session/env | ~2,300 | 0.6K |
| **Subtotal** | | **≈ 36K** |
| Remainder: tool schemas and chars/4 undercount (inferred) | | ≈ 34K |

Biggest agent-board-controlled items: orchestrator.md (≈ 13.6K, likely more in real tokens), shared context, CLAUDE.md. agent-board's own skill descriptions are only about 1K of the skill listing (inferred); most of it is third-party.

After start: following row 146 adds task-observer ≈ 11K; one lead-run spec loads writing-plans + extras + SDD + extras + finishing + handoff ≈ 93 KB ≈ 23K. A teammate adds worker.md ≈ 1.9K.

## 4. Rules behind the four failures (Q3)

1. **Handoff written, no relay (11-24).** The skill puts relay after write, mark, team shutdown and a question branch (`handoff/SKILL.md:90-117`) and holds the user-facing sentence "This window restarts as a new orchestrator" (`:102`), easy to say without doing (inferred). Orchestrator splits the trigger over `:53` and `:79`. A mechanical fix followed on 11-25 (`handoff-arm.sh`, 3bc0cf0; Stop guard).
2. **`engine signal` wrapped in `cd; … | grep | tail` (11-25).** Nothing in `orchestrator.md:105-121` says to run engine commands bare. Nearby guidance pushes the other way: `CLAUDE.md` and context entries teach chaining `; echo rc=$?`, and an agent-board entry says "start each command with `cd <worktree>`" (that one is dated 11-29, after the incident; the link is inferred).
3. **L3 ran the queue-finished rules instead of wrapping up (11-30).** Direct cause in guidance. D leads get all of orchestrator.md (`lead_tmux.js:23,52`), whose `:119` says on `queue finished` "leave queue mode and run the ideas steps", `:72-75` says read ideas, ask, brainstorm, plan and run, `:8-10` says create a team without being asked, `:149` says start SDD as soon as the plan exists. The brief says "run it as a lead runs a lead-run spec" (`lifecycle.js:44`), omits the "finished → `engine done --lead`" line for spec asks (`:49`), and gives wrap-up one sentence (`:51`). No orchestrator rule ranks `[Desk] wrap up` above these. `note-L3.md` records exactly that path: queue finished, ideas round (group B), spec approved, teammates `impl-rerun`/`impl-drop` still open at wrap-up. The typed `/exit` and busy-window handling are the machinery auditor's.
4. **Transcript saving off in desk-typed leads.** No rule causes it. Two rules silently depend on it: "This session stays resumable" and the previous-session id (`handoff/SKILL.md:46,102`). My one search of agent-board transcripts for "lead-L3.md and follow it" returned no file (not exhaustive).

## Overlaps

| Job | Copies (keep the first named) |
|---|---|
| Name every agent / own window | `agent-name-guard` hook; `orchestrator.md:12-16`; interiors memory `agents-in-windows` |
| Never wait on shutdowns | `lead-stop-guard` + `tmux-ctl wait-gone`; `orchestrator.md:31,266-269,376-377`; `handoff/SKILL.md:94`; interiors memory (older advice: poll panes, not `wait-gone`) |
| Shutdown reply recipe | `worker.md:103-105`; `orchestrator.md:263-265`; `handoff/SKILL.md:94` |
| Teammate question rule | `worker.md:82-89`; `orchestrator.md:211-217` (near verbatim) |
| Never ask how to execute a plan | `plan-handoff-guard` hook; superpowers' handoff guard; extras §3; `orchestrator.md:149`; `CLAUDE.md:3-5` |
| "Load the extras too" | each extras description; `CLAUDE.md:1-14`; `orchestrator.md:149` |
| tmux-ctl reference | tmux-orchestrator skill; `orchestrator.md:226-254`; `worker.md:41-46`; dead `claude/skills` copy |
| Tier / effort map | routing SessionStart notice; `orchestrator.md:170-196`; `handoff/SKILL.md:18` |
| Shell and test gotchas | `CLAUDE.md:16-` ; shared context entries; `worker.md:41-53` (+ `kill-guard`) |
| Handoff paths | `handoff` relay + Stop guard; `[Desk] wrap up` notes; context-canary checkpoint; `CLAUDE.md` "recent handoff" |
| Watchers / stall detection | board `[Watch]` (`orchestrator.md:272-281`); engine stale re-ask and permission park; desk idle/wrap timers; `teammate-remind` hook + `orchestrator.md:381-383`; memory `lead-detects-stalls` |
| Status / control surface | engine desk verbs; overseer; `orchestrator.md:345-350` reactions; approval protocol vs bridge buttons |
| Project knowledge | shared context (core + archive); auto-memory; CLAUDE.md gotchas; task-observer log |

## Conflicts

| # | Side A | Side B |
|---|---|---|
| C1 | `orchestrator.md:146` "Every session, first … `task-observer`: invoke it and run its Session Start Protocol" (skill description says the same) | hook `:52` "Load the task-observer skill … only to write an observation, to run a review the user opted into, or to reconcile staged updates" |
| C2 | `lifecycle.js:31` "your ask is done … then stop" | `orchestrator.md:119` "Then leave queue mode and run the ideas steps" ; `:72` "first take any pending `Plan & run:` tasks" |
| C3 | interiors memory `no-frontier-planners`: "`writing-plans` is run by the lead itself" | `orchestrator.md:88` "a planner agent … on Opus … runs `writing-plans`" (+ a frontier `crossplan` agent). Latent: the memory is interiors', and that block is gated on a config interiors lacks |
| C4 | `worker.md:59` "Commit your work" ; `:13-15` "`requesting-code-review` … before you report" | `core.js:1237` "You are a reviewer … change no file but your report"; the engine dispatches its own reviews |
| C5 | `orchestrator.md:302-316` "Answer with the Discord plugin's `reply` tool …" | `:298` "With the engine desk on … a lead has no Discord plugin … every sentence … is for a lead that has the plugin" |
| C6 | writing-plans HARD-GATE: "You MUST call AskUserQuestion" | extras §3 "skip the `AskUserQuestion`"; `orchestrator.md:149` |
| C7 | SDD "Fresh subagent per task" | `orchestrator.md:157-159` "where the skill says 'dispatch a fresh subagent', start or reuse a teammate" |
| C8 | finishing-a-development-branch "present exactly these 3 options" | `orchestrator.md:79` "with the stored option instead of its menu" |
| C9 | `context-canary/SKILL.md:57` handoff "writes to `$TMPDIR`" | `handoff/SKILL.md:36` writes to `~/.local/state/agent-board/handoffs/` |
| C10 | `orchestrator.md:251-253` and dead skill `:73`: long typed task arrives truncated | `bin/tmux-ctl:607-608` writes a launch file and types only `. file` |
| C11 | interiors memory: after shutdowns "check `tmux list-panes` with a bounded Monitor/until-loop" | `orchestrator.md:266` "run `tmux-ctl wait-gone <names>` in the same turn" |
| C12 | `lifecycle.js:50` "Keep the remote rules of claude/orchestrator.md" (relative path) | desk leads start in the project repo, where that file exists only for agent-board (inferred) |
| C13 | `orchestrator.md` knows `engine` start/enqueue/done/signal/status/say/ask | `note-L3.md`: `engine drop` (just specified) is not in the rules; `note` is taught only by the wrap line |

## Top 5 recommendations

1. **Split orchestrator.md by role and cut it to a resident-lead core (about 10-12 KB, inferred).** Keep: team, teammate rules, workflow, ideas round, handoff triggers, shared context, remote reply style, safety rules. Move queue steps 2-5, up-front/stale/gate mechanics, scout approvals, approval protocol and Discord controls into the engine or an on-demand skill. Saves ≈ 9-10K tokens on every lead start and removes the fallback "run the queue yourself" path (`:107`).
2. **Give the engine contract one short section with a precedence rule:** the lines the secretary sends, one command each, run bare; "an engine control line overrides any workflow rule; finish nothing new". No ideas round, brainstorm or new run unless the user asks. This is the fix for failures 2 and 3. When the desk is retired, delete `brief()`, `WRAP`, desk notes and `:298`.
3. **Give engine jobs their own rules.** A reviewer, architect and implementer file each (or all rules in `briefFor`), no `worker.md` for E: no self-requested review, no commit for reviewers; either consume `Context learned` or drop the request.
4. **Fix the direct contradictions now, before the refactor (cheap):** delete the task-observer row (C1, up to 11K tokens per session), the truncation warning and dead `claude/skills/tmux-orchestrator` (C10), context-canary's `$TMPDIR` sentence (C9); settle planner policy (C3); prune stale memory entries (C11 and paths).
5. **One owner per rule: hook or code first, one text second, memory never.** Where a guard exists (agent names, shutdown wait, plan handoff, pattern kill, permission prompt), reduce the prose to one line in one file; merge the interiors "fresh worktree" context entries; update the three tests that pin orchestrator.md wording in the same change.

## Assumptions and not verified

- Token figures are chars or bytes / 4; only the 69-70K and 31-37K totals are measured.
- "Engine will" assigns blocks according to the decided direction; no spec for it was read.
- One of my Bash commands (a per-project desk-on check combined with a scan of transcript heads for L1-L5 briefs) was denied by the auto-mode classifier. I did not retry either part, so whether the desk is on per project is unverified.
- Engine coverage claims come from reading the cited functions and greps, not from running the engine.
- I did not read the full bodies of `docs-*`, `gitlab-ci-loop`, `writing-for-agents`, `requesting-code-review-extras`, `test-driven-development-extras` or the task-observer skill.

Context learned: none for interiors (the audit was of agent-board).
