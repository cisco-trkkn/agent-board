# SDD ledger — plan: docs/superpowers/plans/2026-11-30-engine-worker-trust.md
Spec: docs/superpowers/specs/2026-11-25-engine-worker-trust-design.md
Preflight:
| pair/task | shared | finding |
| T1/T2 | bin/tmux-ctl, tools/lib/trust.py | T2 adds agent --trust + TC_TRUST_LOG seam on T1's helper; sequential (T2 blockedBy T1) — ok |
| T3/T4 | engine/lib/engine/trust.js | T3 creates DIALOG_LINE, T4 adds rootOf/declaredHooks — ok |
| T4/T5 | trust_dialog park, launch --trust | T5 consumes T4 — ok |
| T1/T3 | none | disjoint files, no blockedBy — parallel-safe |
| T1 self | tests vs helper | TC_TRUST_TRACE seam named in test, implemented in readback — ok |
| T2 self | trust before new-window, after DRYRUN exit | ok |
| T3 self | fixtures + DIALOG_LINE | ok; mismatch → stop & report (spec D6) |
| T4 self | frontier, no steps | ok |
| T5 self | real ~/.claude.json two writes | documented in spec A4 — ok |
Ruling: run T1 and T3 in parallel — disjoint files, no dependency — cost if wrong: a merge conflict on a shared file, none listed.
Task 1: dispatched impl-trust (standard, sonnet), BASE 92acdc4
Task 3: dispatched impl-capture (standard, sonnet), BASE 92acdc4
Task 3: review dispatched rev-capture (standard, sonnet) on review-92acdc4..7e6b1b7.diff
Task 1: review dispatched rev-trust (standard, sonnet) on review-7e6b1b7..ac210f3.diff
Task 3: minor — README-trust.md: plain capture byte-identical to 2.1.328 trust.txt, unstated; ~/.claude.json check snippet elided (final wave)
Task 3: complete (commits 92acdc4..7e6b1b7, review clean)
Task 4: dispatched impl-engine (frontier, fable), BASE ac210f3
Task 1: minor — HOME check by string (case-insensitive FS), git errors treated as non-repo, submodule worktree root, no parse-error-then-retry test; folded into Task 2 scope
Ruling: ancestors of $HOME stay trustable — spec refuses only $HOME — cost if wrong: `trust /Users` trusts more than intended, caller-driven only
Task 1: complete (commits 7e6b1b7..ac210f3, review clean)
Task 2: dispatched impl-trust (standard, sonnet), BASE ac210f3 (engine commits interleave; review by path)
Ruling: Task 4 may edit engine_helpers.js (TC_CLAUDE_JSON in tmpEnv), engine_backend.test.js pins, engine_db.test.js ASK_KINDS pin — needed for --trust and A5 — cost if wrong: wider diff to review
Ruling: stuck pane closed by existing closeWindows at failure; approve kill is a guarded no-op — spec's "kills the stuck window" met earlier — cost if wrong: none user-visible
Task 2: review dispatched rev-agent (standard, sonnet) on review-ac210f3..ef4099e.diff
Task 2: minor — HOME refusal names typed spelling; --trust missing from help; TC_TRUST_LOG unwritable traceback; DRYRUN label names worktree (final wave: first three)
Ruling: inside tmux, trust's 2-3 read-only preamble tmux calls are acceptable — A5 concerns tests and writes — cost if wrong: none (read-only)
Task 2: complete (commits ac210f3..ef4099e, review clean)
Ruling: Task 4 green check accepted with 1 desk_lead.test.js failure — implementer shows it flaky on a base export (3/5 runs) — cost if wrong: a real regression in desk_lead hidden; final review re-runs it alone
Task 4: review dispatched rev-engine (frontier, fable) on review-ef4099e..0a3e860.diff
Task 4: minor — detection matches question alone (add 2nd dialog line); pid kill near-dead code; park_skipped leaves spec jobless (rare); no backend guard on trust_dialog status; rootOf git-error fallback differs from trust.py; policy.js comment placement; no crash test between trust and job_created
Ruling: D6 "job log" met by a worker_trust engine event in the engine log — lead approved event form in dispatch — cost if wrong: hooks line not in pane log file
Task 4: complete (commits ef4099e..0a3e860, review clean)
Task 5: dispatched impl-engine (frontier, fable), BASE 0a3e860; with Task 4 minors 1,5,6 first
Task 5: complete (commits 0a3e860..7eeeba9; incl Task 4 minors 1,5,6 fix 7bf0c14); task review folded into final whole-branch review
Ruling: Task 5 (a run note) and fix 7bf0c14 are reviewed by the final Fable review, not a separate task review — the note is evidence, and the fix is 3 small reviewed-finding fixes — cost if wrong: a defect in 7bf0c14 found one round later
Ruling: run 1 worker transcript dir left in ~/.claude/projects (Claude Code's own state) — not ours to delete — cost if wrong: one stray folder
Final: review dispatched rev-final (frontier, fable) on review-b472cd3..7eeeba9.diff
Final: review clean (0 critical, 0 important, 12 minor); no fix wave — no must-fix; gate: green engine run on 7eeeba9
Ruling: final-review minors (lost update between load and replace, ensure_ascii, HOME-ancestor refusal, note wording, etc.) wait for a follow-up — none must-fix per Fable review — cost if wrong: a rare lost Claude Code config write during trust
Final gate: all.zsh 254/259 (load); red jobs re-run alone on 7eeeba9 and on main b472cd3: branch green except test_discord_always_on (also red on main, 2 fails); bg_lock red on main alone, green on branch; desk_lead 104/104, pr_watch 36/36, queue_parking 16/16 on branch — gate met
