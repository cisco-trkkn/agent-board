# Engine jobs start no agents: close the Workflow and `claude` gaps

Status: approved by the user 2026-12-11 (Discord). Size: small change.

## Intent

An engine worker does its own job's work; the engine reviews it after the job. engine-keeps-going Task 19
enforces that only for the `Agent` tool (`engine/lib/engine/hold.js`, `AGENT_DENY`). A worker can still start
helpers through the `Workflow` tool or by running `claude …` in Bash: tokens spent outside the job's budget, work
that skips the review. Close those two gaps.

## Goals

- Inside an engine job (`ENGINE_JOB` set, as Task 19 decides), the hold hook denies:
  - the `Workflow` tool, with the same `AGENT_DENY` reason and an `agent_denied` event carrying `via: "Workflow"`;
  - a Bash command in which any simple command starts `claude`: after leading `VAR=x` assignments, after `env`
    (with its options and assignments), as a path ending `/claude` (`~/.local/bin/claude`), and
    `npx [-y] @anthropic-ai/claude-code`. Same reason; `agent_denied` with `via: "bash"` and the command text.
  - `claude --version`, `claude -v` and `claude --help` alone pass.
- The existing `Agent` deny keeps its event; it gains `via: "Agent"` for symmetry.

## Non-goals / anti-goals

- Not a sandbox: `sh -c "claude …"`, `bash -c`, `eval`, a script or a node process that spawns claude are not
  caught. This catches the honest slip, not a determined worker.
- Outside an engine job nothing changes: the lead, teammates and plain sessions are untouched. A deny there would be
  a failure even if the job-side works.
- No change to how workers are launched.

## Constraints

- Reuse hold.js's existing Bash parsing (the `rm` rules' command splitting and `leadingAssignments`); do not add a
  second shell parser.
- The deny is flat (no inbox row, no wait, no pass), as Task 19's.
- `agent_denied` stays best effort (no engine database → no event, no failure), as `noteAgentDenied` does now.

## Approaches

1. **Extend the hold hook** (picked): it already sees every tool call in a job, parses Bash, and records
   `agent_denied`. One place, events included.
2. Launch flag `--disallowedTools Agent,Workflow` on engine workers: harness-enforced for tools, but blind to Bash
   and records no event, so the hook is still needed. Rejected.
3. Deny only `claude -p` / `--print`: an interactive `claude` inside a job pane is an agent too. Rejected
   (the user confirmed: deny any `claude` start).

## Left to the builder

- Exact tokenisation of `env` options; test names; wording of the worker.md line
  (`claude/worker.md`, the engine-job rules: no `Agent`, `Workflow` or `claude` inside a job).
- Tests: engine hook tests for each deny form, each passing form (`--version`, a word containing `claude` such as
  `claude-notes.md` as an argument, `grep claude`), and a no-`ENGINE_JOB` run that passes all of them; the
  `agent_denied` event's `via` field.
