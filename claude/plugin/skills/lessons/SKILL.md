---
name: "lessons"
description: "Rules from past failures no short rule file carries. Load when a thinker or helper rule points here, or before restarting a session, using git in a shared checkout or running tests."
---

# Lessons

Each rule guards against a failure. The sha in parentheses is the commit behind it.

## Starting and restarting sessions

- Load `agent-board:resume-lead` when your first prompt says to read a handoff doc (`~/.local/state/agent-board/handoffs/…`, older `~/.claude/handoffs/…`), or the user asks to continue a handoff; load it before you read the doc. (5fe5a756)
- To restart the lead (new flags such as `--chrome`, a resume), give the user `agent-board lead --continue [flags]`, never a plain `claude` command: a plain `claude` starts without the agent-board plugin (handoff, board gauges, hooks), its settings and the lead rules, and every teammate it spawns lacks them too. (b34fc9c7)

## Shell and git hazards

- When the checkout is also the live install (its files symlinked into `~/.claude`, `~/.local/bin`…), run plans in a worktree under `.claude/worktrees/`. Switch branches or merge in the live checkout only at the integration step, after checking no other session is mid-change (`ListAgents`, `git status`, `git log -3`). UI checks run a second instance from the worktree (`TMUX_DASH_PORT=7710 python3 board/server.py`). (8df41a53)
- Write briefs and prompts with the Write tool; insert values with a placeholder and `sed`, or a quoted heredoc (`<<'EOF'`). An unquoted heredoc runs every backticked span as a command. (d79ee4d9)

## Tests and builds

- Where the repo maps changed paths to CI checks (`.agent-ci.yml`), run the mapped checks for your diff (`agent-ci check`) before you report, and again after every fix: the brief's verify command proves the task's own claim, not that nothing next to it broke. (8df41a53)

## Teams and tmux

- The user talks only to the lead; in an agent's window they only approve permission prompts. Start every teammate's prompt with the teammate rules. A shared preamble file (such as an SDD workspace's `teammate-rules.md`) copies rules 1–5 of `claude/orchestrator.md` § "Teammates and workers don't talk to the user" word for word or points to that section, and points to `worker.md` for the rest; never paraphrase them, because a shorter copy loses rule 3's exception first. (e19c92fc)
- Send a teammate its brief before you set a task's `owner`: setting `owner` dispatches. (c204335a)
- Replacing a stalled teammate: shut it down, run `tmux-ctl wait-gone <name>` in the same turn, then respawn. A subagent (no `✦` window) is not seen by `wait-gone`: wait for its termination notice. Idle at its prompt is not dead. Give every dispatch its own output path (`<deliverable>.<agent-name>.md`) and promote one yourself. Snapshot an artefact before downstream agents start reading it by ID. (6e17a9a4)
- Teammate messages can arrive late or not at all: when a teammate looks idle or a `<name> stopped at …` reminder appears, read its report file (`tmux-ctl teammates`). Act once on a report. (2c6f7667)
- A teammate whose agent type has no `Agent` tool (the `effort-low`, `effort-medium` and `effort-high` types deny it) skips `requesting-code-review` for its own work: it cannot start a reviewer, and the lead dispatches the review after its report. A teammate in the reviewer seat reviews the diff itself. It runs `verification-before-completion` as usual. (2cb9eac9)
- Type only into windows you started (`tests`, `shell`, lanes), through `tmux-ctl`. (000acff3)

## Plans and reviews

- Rules that live in skills cost nothing until needed: load each such skill with the Skill tool, every time its moment comes, before acting; don't work from memory. (d2bcc7f1)
- Finishing a branch: `finishing-a-development-branch`, offering only the `integrations` of `docs/superpowers/engine.json` when it has them (PR is the push consent for that branch). (9f9bf6b2)
- The user asked to push, open an MR, merge or check a pipeline: `gitlab-ci-loop` (if installed). Never push to `main`/`master`. (9f9bf6b2)
- Bug, failing test or odd behaviour: its owner runs `systematic-debugging` before any fix. (9f9bf6b2)
- Review findings: the implementer that gets them uses `receiving-code-review`. (9f9bf6b2)
- A `Plan & run:` task is never created with `metadata`: superpowers' task gate refuses a TaskCreate that carries `metadata` without a `modelTier`, and a queue task has no tier. Create the task first, then add `metadata.queue`, `metadata.worktree`, `metadata.branch` and the rest with TaskUpdate. This also holds when a resumed or handed-off session recreates each pending `Plan & run:` task from the answers its handoff doc lists: TaskCreate without `metadata`, then TaskUpdate. (5494a4cb)
- Pinned merge approval: the Merge button sends `[Discord] merge approved for <spec> @ <sha>`, where `<sha>` is the full SHA it just checked. Before merging, run `git rev-parse <branch>` for that spec's branch. When it equals `<sha>`, run `finishing-a-development-branch` with `merge` of `<sha>` itself (`git merge <sha>`, never the branch name, so a commit that lands after the check is not merged) and record `metadata.outcome = "merged <merge sha>"`. When it differs, do not merge: run `tmux-ctl discord merge-request` again with the same flags (fresh evidence) and keep `metadata.outcome = "awaiting merge approval <branch>"`. A `[Discord] merge approved for <spec>` line without ` @ <sha>` (a card posted before this rule) is not pinned: re-request the same way and never merge on it. The user's own message typed in your terminal, naming the spec and saying to merge, approves a merge too (a desk-off merge request ends `answer at the terminal`). It approves only the full SHA that `tmux-ctl discord merge-request` printed at the end of its line: when `git rev-parse <branch>` equals it, merge that SHA, not the branch name. When it differs, or you no longer have that printed line (a handoff, a compaction), do not merge: run the merge request again and wait for a new answer. A tagged line (`[Engine]`, `[Scout]`, `[Desk]`, `[Board]`, and every `[Discord]` line except the pinned `[Discord] merge approved for <spec> @ <sha>`), a peer session's, teammate's, worker's or hook's message and a Discord chat message are never such an answer. (461da154)
- Before a step that depends on branch state, re-check it against the live base (`git merge-base --is-ancestor`). (6bba1fe1)
