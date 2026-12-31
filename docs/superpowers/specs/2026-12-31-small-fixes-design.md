# Small fixes, batch of 2026-12-31: design

Status: approved by the user 2026-12-31. Builds on S3 b (PR #54); start only after it is on `main`.

## Why

Small faults that cost the user attention (false alerts, dead buttons, commands that do nothing) or waiting time
(full local test runs before a PR, tests that fail for reasons outside the change).

Causes with file and line: `.claude/reports/2026-12-31-recon-small-fixes.md` (read at `c139c03c`; item numbers below
are its section numbers). Re-check the lines after the merge.

## What changes

| Item | Change |
|---|---|
| 2 | `test_outcome_status` checks that an `O1 <verdict>` line prints and the exit codes, not the verdict. The "real engine db" block leaves `test_desk_e2e.zsh`. `test_restart_orchestrator` sets a temp `TC_STATE` in `setUp`. |
| 3 | `test_ctl_dialog_press.zsh` polls for `GOT:` with a deadline in both places that read once. |
| 4 | No stuck alert while the running tool is `Yield`, until the wait reaches 70 minutes; then the alert fires as today. |
| 6 | An answered slot, option (budget) or Confirm/Cancel card is edited: buttons gone, the choice shown. |
| 7 | The user's message enters a thread's `log.md` when it is first handed over for delivery, so before any reply. `loop.js` reads the log's mtime before `forBrief`, so a new idea is not briefed as resumed. |
| 8 | `engine stop` refuses during `final_review` with the reason, as in every other active state. The ⏭️ skip reaction works in `final_review`. |
| 9 | A board comment waits while the input box holds a draft on any row. The older `│ >` box keeps its current check. |
| 10 | `tmux-ctl discord token` always names the folder it saved to. |
| 11 | `test_remote_ask_guard.zsh` times each run and requires the fastest under 0.2 s. |
| 12 | The final-checks rule below, in this repo's `CLAUDE.md`. |

Shell test failures of the 2026-12-31 local run (`.claude/reports/2026-12-31-finish-s3b.md`): `test_bg.zsh` "no stuck
records" is a race in the test, on `main` too, fixed by two lines in `tools/tests/bg_common.zsh` as the report says.
`test_remote_ask_guard.zsh` is item 11. `test_discord_gate_patch.zsh` is fixed on PR #54, the branch that adds it.

## Final checks (item 12)

- Before a PR: run the test files that cover the changed files, by name, plus `zsh tools/tests/all.zsh --tier fast`.
  Open the PR; GitHub runs everything. This replaces the "full test suite" step of `finishing-a-development-branch`
  in this repo.
- `main` changes only through a PR with green checks. No local merges to `main`.
- A pushed branch without a PR runs nothing on GitHub, so the PR is opened as soon as the branch is pushed.

## Approaches

- **One PR, one commit per fix (picked):** one review and one GitHub run; each fix can still be reverted alone.
- One PR per fix: easier to hold one back, but every PR needs its own 11 to 15 minute run.

## Not in this batch

- `ab_path` and worktree sessions that run `main`'s `tmux-ctl`: the filed fix is not enough, because an interactive
  shell puts `~/.local/bin` first again. Needs a probe first; the idea stays open.
- The other tests that touch live folders (report, section 2, "Others of the same kind").
- `_dlg_input` in `tools/lib/dialog.zsh`, which has the same gap as item 9.
- `engine stop` ending a paused engine in the middle of a spec: a new feature.

## Constraints

- Each behaviour change starts with a failing test.
- The uncommitted metrics rows in the main checkout stay uncommitted until item 2 is on `main`.
- Items 6 and 8 share `engine/lib/desk/index.js`, items 6 and 7 share `engine/lib/threads/`: one implementer, in order.
- The repository is public: no other project's or client's name in code, tests, commits or the PR.

## Left to the builder

Helper names, the wording of the closed card line, and where the 70 minute limit is defined.
