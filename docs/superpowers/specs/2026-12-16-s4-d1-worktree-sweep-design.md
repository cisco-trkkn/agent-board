# S4 d1: worktree sweep removes merged worktrees held only by notes

Status: approved by the user (2026-12-16)
Size: a small change (short design)
Program: S4 d, split by the user on 2026-12-16 into four parts; this is the first (sweep), the others wait for S1,
S4 a/b and S3.

## Why

The user said all four S4 d pieces get in their way. Measured (`.claude/reports/recon-s4d.recon-s4d.md`, part b): of
22 linked worktrees, 15 are merged; 12 of those are kept only because they hold `.superpowers/` (SDD ledgers and
engine notes, ignored files), and 2 more only because of the plugin's generated
`claude/plugin/.claude-plugin/types/` and `tsconfig.json`. The sweep keeps any worktree with a non-cache ignored file
(`board/worktree_safety.py:27-28`, `:197-205`). Its log (`~/.local/state/agent-board/worktree-sweep.log`, 1,724 lines)
is mostly the same `kept` rows repeated.

## Goal

1. `.superpowers/` and the plugin's generated `types/` and `tsconfig.json` no longer keep a merged, clean worktree.
2. Before a worktree is removed, its `.superpowers/**/*.md` (and `.superpowers/engine/**` notes) are copied to
   `~/.local/state/agent-board/archive/<project>/<worktree name>/`, so nothing written there is lost.
3. The sweep log records changes only: a removal, an archive, a first `kept` for a worktree, or a change in its
   reason. It stops repeating the same `kept` row.

## Non-goals

- Moving the sweep into the engine (program row S4): it stays `agent-worktrees sweep`, run by its hook and the 04:00
  launchd job, because projects without engine runs need it too, and S4 c routes its hook unchanged.
- Unmerged or dirty worktrees: still kept; `stale` still only reported.

## Anti-goals

- Removing a worktree with uncommitted or untracked work, or with a live pane or lock.
- An archive that silently fails and the worktree still goes: a failed copy keeps the worktree and logs why.

## Approaches

- **A. Widen the sweep's removable list and archive first (picked, lead's call).** Small change in one module with
  existing tests.
- B. Move the sweep into the engine now: the program's end state, but it touches S4 c's router and leaves non-engine
  projects without a sweep. Later, if at all.
- C. Stop writing `.superpowers/` into worktrees: wider change across SDD and the engine, for the same result.

## Decided (lead's calls)

- The archive lives outside the repo, under the state dir, not committed: the SDD finish step already commits the
  ledgers that matter (`docs/superpowers/ledgers/`).
- The first run after the merge removes the 12 + 2 held worktrees, archiving first; it lists what it removed.

## Left to the builder

- Exact list of generated plugin paths (check what writes `types/` and `tsconfig.json`).
- How the log remembers the last `kept` reason per worktree.
