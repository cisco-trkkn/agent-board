# SDD ledger — plan: docs/superpowers/plans/2026-12-11-engine-jobs-no-agents-gaps.md
Spec: docs/superpowers/specs/2026-12-11-engine-jobs-no-agents-gaps-design.md (approved 2026-12-11). Branch engine-jobs-no-agents-gaps, rebased on main a0e23416 (docs-only moves since plan base b4d9092c).
Preflight:
| pair/task | shared | produces → consumes | found |
| T1↔T2 | hold.js, engine_hold.test.js | T1 noteAgentDenied(fields from caller) → T2 passes {via:"bash",command} | consistent; T2 runs after T1 |
| T1 | — | Workflow branch + via; tests named in its Verify pattern | self-consistent (planner ran plan code: 109/109) |
| T2 | — | startsClaude, bashWords {flags:true} | self-consistent |
| T3 | worker.md | one rule line; Verify greps it | self-consistent |
| T4 | — | verify only, no files | self-consistent |
Ruling: tasks 1-3 reviewed as one batch at standard, though hold.js is a permission hook — the guard is engine policy, not auth/secrets, and the batch reviewer is standard tier with the Review Focus list — cost if wrong: a subtle bypass reaches the final review instead of a task review.
Task 1: dispatched impl1 (mechanical, haiku), BASE c6374ff7
Task 1: green (verify 10/10 rc=0, file 72/72), head fbd51810; batched
Task 2: dispatched impl2 (mechanical, haiku), BASE fbd51810
Task 2: green (verify 109/109 rc=0), head e5646adc; batched
Task 3: dispatched impl3 (mechanical, haiku), BASE e5646adc
Task 3: green (verify grep=1 + test_plugin ALL PASS rc=0), head 171302f7; batch 1-3 closes
Batch 1-3: review dispatched rev13 (standard, sonnet) on review-c6374ff7..171302f7.diff
Batch 1-3: reviewed together (3 tasks): T1 spec ok/1 Imp, T2 spec fail/2 Imp (plan-mandated), T3 approved
Task 3: complete (commits e5646adc..171302f7, review clean)
Ruling: T2 Imp 1+2 (quoted $(claude) and FOO="a b" claude pass) are fixed — spec requires deny after VAR=x/env assignments, and a $( start inside double quotes is a real start, not a listed non-goal — cost if wrong: a slightly larger regex change than the plan text.
Ruling: T1 Imp (Workflow tool_name proven only by a hand-written fixture) goes to Task 4 as a real-run gate item, no code change — the name comes from the harness and only a real call settles it — cost if wrong: deny misses Workflow until Task 4 shows it.
Task 1: minor (deferred): queue_report.js:125 still says "Agent calls denied" though it now counts Workflow and Bash denies
Task 2: minor (deferred): redirect/closing paren defeats pass forms (claude --version 2>&1 denied)
Task 2: minor (deferred): lookahead lacks < > backtick; nohup/timeout/if-then/! prefixes pass
Task 2: minor (deferred): heredoc body line starting claude is denied
Task 2: minor (taken into fix round 1): exponential backtracking in --?[A-Za-z-]+
Task 1: complete (commits c6374ff7..fbd51810, 1 ruled to Task 4)
Task 2: fix round 1 dispatched fix2 (standard, sonnet; impl2 gone), FIX_BASE 171302f7
Task 2: fix round 1 green (verify 122/122 rc=0), head ef2a4435; re-review dispatched rev13 (standard, sonnet)
Task 2: fix round 1/5 (3 addressed, 0 open — quoted $(claude), FOO="a b" claude, backtracking; commits 171302f7..ef2a4435)
Task 2: minor (deferred): commit message via "$(cat <<'EOF' …)" with `claude -p` in backticks is now denied (final review: triage, likely hits workers' commits)
Task 2: minor (deferred): A=it\'s claude passes; stale test comment; echo "$(cd x && claude -p y)" passes; long -u run backtracks
Task 2: complete (commits fbd51810..ef2a4435, review clean)
Task 4: dispatched impl4 (mechanical, haiku), BASE ef2a4435; brief adds the real Workflow tool_name probe (T1 ruling)
Task 4: green (hold+queue_report && fast tier ALL 17 jobs exit 0 per history.jsonl, head ef2a4435; real-state checks 1-4 match); Workflow probe: claude -p offers no Workflow tool (2 tries, hook never fired)
Task 1: parked — Workflow tool_name unproven by a real call — Ruling: the tool is not offered to claude -p sessions here, so no real call is possible now; the deny keys on the harness's tool name "Workflow" as the spec states, and every Agent-starting tool is also routed by matcher * — cost if wrong: Workflow stays an open path until a session that has it shows its name.
Task 4: complete (no commits, verify only)
Final review: dispatched finalrev (session level, inherit) on review-a0e23416..ef2a4435.diff
Final review: clean (0 Critical, 0 Important, 4 Minor; all ledger items follow-ups), head ef2a4435
