# Memory self-resolve: the watched live run

2026-12-31, project `agent-board`, the live context files and the real model, `TC_DREAM_SETTLE=1` for these two runs only.
`main` was at `8cd78342` (PR 59 merged); the board, bridges and engines had been restarted on it with no job running;
`dream.settle` did not exist; `context lint` exited 0. The context files were backed up first.

## Runs

| Run | Outcome | Settled | Asked | `check` | `pairs_error` | Time | Cost |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 20261231-1645 | ok: merged 2, archived 22, stale 3, added 1 | 2 | none | none | none | 122 s | $0.97 |
| 20261231-1649 | unchanged | 0 | `t3szl5` | none | none | 53 s | $0.56 |

## Settled pairs, checked by hand

| Pair | Superseded entry | Evidence as re-read in the repository | Verdict | Result |
| --- | --- | --- | --- | --- |
| `gn2n65` | "test.yml runs no engine node tests" (2026-11-28) | `.github/workflows/test.yml`, job `engine`, step "Engine suite", runs `zsh tools/tests/all.zsh --suite engine`, which runs `node --test` over `engine/test/*.test.js`; the job is needed by the required check `test`; added by `f55732f0`, 2026-12-04 | right | loser superseded |
| `4h5x7y` | "a teammate cannot web-fetch: agent-name-guard blocks an unnamed web-fetch agent" (2026-11-30) | `claude/plugin/scripts/agent-name-guard.sh` exits 0 unless `AGENT_BOARD_LEAD` or `AGENT_BOARD_THINKER` is 1. A live probe teammate had both unset; its unnamed `web-fetch` agent ran and returned the page's heading; the same call with a name was refused | right | loser superseded |

## Finding: a reworded line counts as new evidence

For `4h5x7y` the verdict is right, but the quoted proof was not really newer than the losing entry. The quote is a comment
line dated 2026-12-15, because `d6158db7` reworded it then. The same statement (teammates are never checked) stands in
the file since `00564755`, 2026-11-09, before the losing entry of 2026-11-30. The rule "a line whose last change is after
the entry" reads the line's blame date, so a rewording or a reflow makes an old statement pass. The quote was also a
comment, not the code that decides. The live probe settled it, not the quote.

Also inexact, and not changed by the run: the kept entry of `4h5x7y` names `agent-name-guard` as what refuses a named
subagent. The refusal comes from Claude Code ("the team roster is flat"). Teammates on `effort-low`, `effort-medium` and
`effort-high` have no Agent tool at all, so they cannot web-fetch either way.

## Undo

`dream-reopen agent-board gn2n65` put the superseded entry back without its mark and left the core unchanged. It asked no
question: both entries are archived, and such a pair is never asked. `dream-answer agent-board gn2n65 b` closed it again; the
archive was then identical to the one after the run.

## Open question

`t3szl5` (branch protection on `main`) has a core side and was not provable from the files, so the second run asked it. The home
channel holds exactly one card for it, with `A is right`, `B is right` and `Both are true`, and the list behind `/approvals` holds it.
On GitHub, `main` is protected with the required check `test`.
The user answered it the same day with `B is right`; the pair closed with entry A superseded.

Three pairs stay open without a question, both sides archived: `nmywxn`, `pcqea4`, `hgwjfl`.

## Decision

The user saw this result and said yes on 2026-12-31. `dream.settle` was created after that yes, so settling is on for every
project from the next nightly run. The reworded-line finding is filed as an idea.
