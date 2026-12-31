# Three small fixes: worktree PATH, reworded proof, restart test

Date: 2026-12-31. Size: a small change. Runs after the S4 d3 follow-ups.

## Why

- A session launched from a worktree runs main's `tmux-ctl`, so a branch's own tools are not the ones being tried.
- Memory settling can close a pair of contradicting notes on proof that only looks new. Pair `4h5x7y` was settled by a
  comment reworded on 2026-12-15; the same statement had stood in the file since 2026-11-09, before the losing entry.
- `test_restart_orchestrator` fails when a real lead sits in pane `%7`, because it reads the live machine's state.

## 1. The worktree's own tools come first

**Today.** `ab_path` (`bin/_ab_claude.zsh:4`) returns `PATH` unchanged when `$AB_REPO/bin` is anywhere in it. Inside a
session, the user's `~/.zshrc` puts `~/.local/bin`, which links to the main checkout, in front again.

**Change.**
1. `ab_path` always puts `$AB_REPO/bin` first, and only once.
2. A SessionStart hook of the agent-board plugin puts `$AGENT_BOARD_REPO/bin` first inside the session, by writing the
   export to `CLAUDE_ENV_FILE`. It does nothing when `AGENT_BOARD_REPO` or `CLAUDE_ENV_FILE` is unset.

**Probe first.** It is not verified that the hook's `PATH` wins over the shell setup Claude captures. The first task of
the plan is one real session, launched from a worktree, that resolves `tmux-ctl` by name. If the hook does not win, only
change 1 ships, and the report says so. No other way around it is built.

**Done when**
- `ab_path` with `$AB_REPO/bin` late in `PATH` returns it first and once.
- With the hook shipped: in a real session launched from a worktree, `tmux-ctl` resolves to that worktree's `bin`; in one
  launched from the main checkout it resolves to the main checkout, directly or through its link.
- `tools/tests/test_prompt_argv.zsh` no longer needs the line that strips `<repo>/bin` from its own path.

The hook is under `claude/plugin/hooks`, a protected path. Approval of this spec covers that hook and its entry in the
hook inventory test, nothing else there.

## 2. A reworded line is not new proof

**Today.** `history_refusal` (`board/dream_evidence.py`) searches the history for the exact text of the quoted line, so a
rewording or a reflow passes.

**Change.** Two more reasons to refuse, both for quotes from a file:
1. **Nothing new.** Take the file as it stood on the pack's branch at the end of the losing entry's day. If an old
   passage already holds every word of the quoted line, the line is not new proof. Case, punctuation and line breaks do
   not count; numbers, names and paths are words.
2. **Only a comment.** In a code file, a quote that lies wholly in a comment cannot settle a pair. In prose files such as
   Markdown, `#` is a heading and this rule does not apply.

A refusal does what `history_refusal` already does: the pair is not settled. It follows the existing path for a refused
pair, including the rule that a pair with both sides archived is never asked. When the old file cannot be read because
git fails or runs out of time, the verdict is refused; when the file did not exist yet, rule 1 does not apply. The
existing time limit covers the added work.

**Known limits.** A prose line reworded with new synonyms still passes. A line that only lost a word ("runs no tests" to
"runs tests") is refused although it is new; that costs a question or leaves the pair open, never a wrong settlement.

**Done when**
- The `4h5x7y` case, rebuilt as a fixture from the two real versions of the comment, is refused by rule 1 alone and by
  rule 2 alone.
- A reflowed prose line is refused; a line whose number or name changed after the entry still settles.
- A quote of code after the entry's date still settles, also when a comment follows on the same line.

Pairs already settled are not reopened.

## 3. The restart test uses its own state

`board/tests/test_restart_orchestrator.py` sets a temporary `TC_STATE` for each test and removes it after.

**Done when** the file passes when run directly with `python3 -m unittest`, while the default state folder it would
otherwise read holds a busy status for pane `%7`. The check simulates that folder; it writes nothing to the live one.

## Not in scope

- Changing `~/.zshrc`, or the `~/.local/bin` links.
- Asking the model to compare old and new wording.
- Isolating every board test, or the other tests that read live state.

## Approaches

| Fix | Considered | Trade-off | Picked |
| --- | --- | --- | --- |
| PATH | `ab_path` only | one line, but the agent's own shell probably still finds main's copy | no |
| PATH | `ab_path` and a session-start hook | covers the shell too; needs a probe and touches a protected path | **yes** |
| PATH | a guard in `~/.zshrc` | no hook, but the fix lives outside the repo | no |
| Proof | compare with the old file, and no comments | predictable and free to run; misses synonyms in prose | **yes** |
| Proof | the model judges both versions | handles synonyms; costs tokens nightly, less predictable | no |
| Proof | only ban comments | smallest; reworded docs still pass | no |
| Test | isolate every board test | wider than this bug needs | no |
| Test | isolate this test | about three lines | **yes** |

The user picked these on 2026-12-31 ("go with your recommendations").

## Left to the builder

How an old passage is matched (for example, a window of neighbouring lines), which file types count as code and how
their comments are recognised, and the names of functions and tests.
