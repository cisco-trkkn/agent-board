# agent-board

The tmux `dev` toolkit (`bin/`), the Agent Board (`board/`), its tests (`tools/tests/`, `board/tests/`), and the lead and worker rules (`claude/`). See README.md for the layout and docs/INSTALL.md for the install.

## Commands

    zsh tools/tests/all.zsh --tier fast             # the fast tests: with the changed files' own tests, the local check before a PR
    zsh tools/tests/all.zsh                         # every suite, parallel; one verdict line
    python3 -m unittest discover -s board/tests     # board (server, artifacts, ideas, relay…)
    python3 -m unittest discover -s tools/tests -p 'test_*.py'   # install_lib (the install.sh --migrate helpers)
    zsh tools/tests/run-all.zsh                     # tmux-ctl, dev layout, hooks (scratch tmux server)
    python3 -m unittest discover -s claude/skills/docs-architecture/tests   # docs-architecture inventory
    python3 -m unittest discover -s claude/skills/docs-compose/tests        # docs-compose Sources check
    python3 -m unittest discover -s claude/skills/docs-report/tests         # docs-report cloud gate
    python3 -m unittest discover -s claude/statusline/tests                 # statusLine tap script
    for t in claude/hooks/tests/test-*.sh; do bash "$t" || echo "FAIL $t"; done   # claude/hooks shell tests

## Rules

- The live install (`~/.local/bin/agent-board`) links into this checkout: whatever branch is checked out here runs for every tmux session. Keep `main` working; switch back to `main` when a branch is done.
- Specs and plans go in `docs/superpowers/`; ideas for this project go in `~/.local/state/agent-board/ideas/agent-board.md` (the old `~/.claude/ideas/` file is still read).
- Conventional commits with scope: `feat(board): …`, `fix(tmux-ctl): …`, `docs(plan): …`.

## Final checks

- Before a PR, run the test files that cover the changed files, by name, plus `zsh tools/tests/all.zsh --tier fast`. Then push and open the PR: GitHub runs everything. This replaces the "full test suite" step of `finishing-a-development-branch` in this repo.
- `main` changes only through a PR with green checks. No local merges to `main`.
- GitHub runs nothing for a pushed branch without a PR, so open the PR as soon as the branch is pushed.
