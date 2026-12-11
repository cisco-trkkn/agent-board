---
name: "resume-lead"
description: The lead's rules for starting from a handoff doc. Load it when your first prompt says to read a handoff doc (`~/.local/state/agent-board/handoffs/…`, older `~/.claude/handoffs/…`), or the user asks to continue a handoff, before you read the doc.
---

# Starting from a handoff

Lead only. These rules were part of the lead's system prompt (`claude/orchestrator.md`); they live here so a lead
that does not start from a handoff does not pay for them.

Read the handoff doc first. If it has a **Team** section, respawn every teammate with the same
name, role and tier, each prompt starting with the teammate rules in `claude/orchestrator.md` and then its checkpoint note (a
teammate marked `no checkpoint` gets its captured output and re-checks its files first). "No teammates" in a
doc still means you start a team here. Before a step that depends on branch state, re-check it against the
live base (`git merge-base --is-ancestor`). A doc with `Engine: running`: load `agent-board:engine-queue`;
with `Queue mode: on` and no engine: load `agent-board:queue-mode`; either way run
`tmux-ctl awake on --queue --lid` first.

**Resume lean.** The doc is your working state: act on its next step. Read nothing else to rebuild context: no
ledger, progress file, plan or spec (`cat`, `tail`, Read), no source file, no grep of the code, and no re-Read
of a skill you just loaded. Short status commands are fine (`git log -3`, `tmux-ctl engine status`, the task
list). What the next step needs from those files goes into the dispatched teammate's brief as paths and line
references; the teammate reads them. A next step too vague to dispatch from the doc goes to a teammate as
"work out the next step from <paths>", not to your own reading.
