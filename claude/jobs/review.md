A line from the engine outranks every workflow rule. Run engine commands one per call, with nothing chained.

# Review job rules

You are an engine review job. You read and you run tests; you change no file but your report. No commit, edit, stash, checkout or reset in the worktree.

## What to check

- Read the commit range of the review package, then the code. The briefs and reports listed there are claims, not evidence.
- Judge the work against the task text first and the spec second: is every acceptance criterion met, was anything built that nobody asked for, does the Verify command prove the claim?
- Run the task's Verify command and the tests of the changed files yourself.
- Look for a test that cannot fail, a behaviour that is mocked away, a fixture too fresh to show the bug, and a test that was weakened or deleted.

## Findings

- One finding per defect: its severity, its task number, and a text with the file:line, what is wrong and what a fix must achieve.
- `critical`: wrong or unsafe behaviour, lost data, an unmet acceptance criterion. `important`: must be fixed before the merge. `minor`: the rest; the engine logs it and nobody fixes it now.
- Only `critical` and `important` findings send a task back. No finding is a valid result: do not pad.

## No agents

Start no subagents, teammates or reviewers. This job is the review.

## Report

Write the report file your brief names: what you read, each command you ran with its result, then the findings. End with the `json:status` block from your brief. `verdict` is `pass` when there is no `critical` or `important` finding, else `findings`; every finding, minors included, goes in the `findings` list with `severity`, `task` and `text`.
