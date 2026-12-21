# S2 Task 1: budget defaults re-checked

## Finished engine specs

21 finished engine specs (state `done`, spent attempts above 0).

| spec | outcome | attempts | tokens | tasks | attempts ÷ tasks | class |
|---|---|---|---|---|---|---|
| 2026-11-23-new-project-remote | merged 5db87545be6c0272b628e75ad23856... | 24 | ≥1,705,920 | 7 | 3.4 | normal |
| 2026-11-23-hardening | failed — from Discord | 19 | ≥1,566,406 | 6 | 3.2 | runaway |
| 2026-12-04-engine-git-safety | denied: project tests are red before ... | 43 | 3,861,323 | 10 | 4.3 | runaway |
| 2026-12-04-discord-noise-and-scout-sources | merged e0f10d436e715bdaeb05d12ace32f6... | 25 | ≥1,909,374 | 3 | 8.3 | runaway |
| 2026-12-04-s1-engine-owns-panes | failed —  | 45 | ≥5,069,791 | 13 | 3.5 | runaway |
| 2026-12-11-context-guard-shows-cc-percent | merged 8284fae81c93f292a1b455889951ee... | 4 | 293,821 | 2 | 2.0 | normal |
| 2026-12-11-nightly-jobs-right-root | merged 26c43252b10bc7a9ef2543390e9c71... | 9 | 712,913 | 4 | 2.2 | normal |
| 2026-12-11-s1-a-watchdog-rules | kept s1-engine-owns-panes | 48 | 5,113,976 | 14 | 3.4 | scaled |
| 2026-12-11-s1-b-loop-and-launchers | kept s1-engine-owns-panes | 45 | 4,510,004 | 10 | 4.5 | runaway |
| 2026-12-11-s1-c-deletions-and-replays | denied: Part c waits: part b's Tasks ... | 2 | 364,164 | 0 | n/a | runaway |
| 2026-12-11-engine-leak-check-wal | kept engine-leak-check-wal | 3 | 233,085 | 1 | 3.0 | normal |
| 2026-12-11-engine-report-branch-field | merged 8b4c5801ad3a0e66fa50425376efc5... | 4 | 302,693 | 2 | 2.0 | normal |
| 2026-12-11-nightly-transcript-observer | merged 54751adb50775374ca73cb4da863c8... | 20 | 1,278,702 | 9 | 2.2 | normal |
| 2026-12-11-engine-set-integration | merged 7130ab55ea74fd0741cae343a638f9... | 7 | 606,548 | 3 | 2.3 | normal |
| 2026-12-13-context-guard-window-aware-threshold | merged 0af1b454f7b692ec6c2a7be0ecdeb4... | 9 | 590,656 | 2 | 4.5 | runaway |
| 2026-12-15-engine-desk-controls | merged bfb57ccfa05f239cc1f4eb28b7765b... | 36 | ≥3,556,087 | 10 | 3.6 | normal |
| 2026-12-15-s4-a-discord-formatter | merged 4c54fd18a857229361f27585101a57... | 37 | 2,812,561 | 13 | 2.8 | scaled |
| 2026-12-11-s1-c-deletions-and-replays#part-2 | kept s1-engine-owns-panes | 70 | 6,841,904 | 20 | 3.5 | scaled |
| 2026-12-16-s4-d1-worktree-sweep | merged 984b5b527f74d33f531c617f636efc... | 17 | 1,029,896 | 3 | 5.7 | runaway |
| 2026-12-15-engine-hold-grace-wait | merged 1346015c76343325a7653fd3de1af4... | 11 | 933,540 | 6 | 1.8 | normal |
| 2026-12-16-quiet-discord-pings | merged 9c0e568cf08183dbe9941899f3f950... | 19 | 1,432,321 | 5 | 3.8 | normal |

## Unfinished specs

3 engine specs in another state; they justify nothing.

| spec | outcome | attempts | tokens | tasks | attempts ÷ tasks | class |
|---|---|---|---|---|---|---|
| 2026-12-15-s4-c-fewer-hooks | - | 38 | 2,619,696 | 15 | 2.5 | scaled |
| 2026-12-15-s4-b-one-question-table | - | 38 | 2,919,969 | 14 | 2.7 | scaled |
| 2026-12-07-s2-lean-engine-jobs | - | 1 | 0 | 1 | 1.0 | normal |

## Decision

attempts: kept 60
tokens: kept 5000000

Over 21 finished engine specs, 8 of them runaways and 3 of them scaled, the largest floor-governed non-runaway spends were 36 attempts (2026-12-15-engine-desk-controls) and 3,556,087 tokens (2026-12-15-engine-desk-controls), under 75% of 60 attempts (45) and of 5,000,000 tokens (3,750,000), so neither default is raised.

## Query

Run 2026-12-21T06:57Z from the worktree, read-only:

```
sqlite3 -readonly ~/.local/state/agent-board/engine/agent-board.sqlite "SELECT s.id, s.state, COALESCE(s.outcome,'-'), s.spent_attempts, s.spent_tokens, (SELECT COUNT(DISTINCT task) FROM jobs j WHERE j.spec=s.id AND j.task IS NOT NULL), (SELECT COUNT(*) FROM jobs j WHERE j.spec=s.id AND j.ended_at IS NOT NULL AND j.started_at IS NOT NULL AND j.tokens IS NULL) FROM specs s WHERE COALESCE(s.runner,'engine')='engine' AND s.spent_attempts>0 ORDER BY s.created_at"
```
