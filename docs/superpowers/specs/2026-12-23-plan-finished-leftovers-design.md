# "Plan finished" posts, leftovers: short design

Status: approved by the user on 2026-12-23 (Discord). Ideas: 2026-12-22 18:46 and 2026-12-22 19:07.
Evidence: `.claude/reports/regroup-recon-5.md`.

## Why

The board posts "plan finished" to Discord. After the last fix two ways to a wrong post are left. The board remembers
what it announced only in memory, so after a restart (every change to its code restarts it) an old plan can be announced
again. And it can take a session on another tmux server, such as a test one, for the project's lead, because it compares
only window and pane numbers, which repeat between servers.

## Goals

1. A finished plan is announced once, also across board restarts.
2. The board never takes a session of another tmux server for the project's lead.

Not goals: an announcement for a plan that finished while the board was down and was never seen running; any other
change to when a plan counts as finished.

## Approaches

**Announced once**
- **Remember the announced plan names on disk (recommended).** Cost: a plan that is announced and then gets more tasks
  stays silent when it finishes again.
- Remember the name and the number of tasks. The live list and the plan file of one plan can count differently, so this
  can bring the repeats back.

**The right lead**
- **Also require that the session's process runs in that pane (recommended).** Exact, whatever the server or session is
  called. Cost: one look at the process table.
- Compare the session name too. A test server with a session of the same name still passes, and how names look for the
  board's web sessions is not checked.

## Design

- `board/notify.py`: the announced set, as project and plan name, is kept in one file in the state directory. It is
  written, atomically, before the post goes out, so a crash in between loses a post and never repeats one. A missing or
  broken file counts as empty, and then the board behaves as it does today. Entries of plans whose file no longer exists
  are removed at load.
- `lead_entry` (`board/planview.py`): the window and pane match stays; the entry's `pid` must also be the pane's own
  process or a descendant of it. When the process table cannot be read, the match counts as not found, as when tmux
  gives no answer today.

## Done when

- The three cases of the recon (a finished live list after another plan, after none, and a stale file after an unrelated
  open list) post nothing when the plan was announced before the restart. A plan not announced before posts once.
- A newer entry of a scratch server with the same window and pane numbers, and also the same session name, is not taken.
  The real lead is, also when it was started with `agent-board lead --continue` and when seen through a web session.
- No test writes the real state directory.
- The overview is not measurably slower (measured on an ephemeral server, with the load average).

## Left to the builder

The file's name, and how the process table is read and faked in tests. Runs after group 4's spec. The engine can run it.
