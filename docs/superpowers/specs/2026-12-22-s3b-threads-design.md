# S3 b, part 1: idea threads

Date: 2026-12-22
Status: draft, not approved
Parent: `docs/superpowers/specs/2026-12-15-s3-thinking-threads-design.md` ("S3 b", "Decisions after the builder check")
Inputs: `.claude/reports/s3b-recon-threads.md` (facts with file:line), `.claude/reports/s3b-probe.md` (measurements),
`docs/superpowers/specs/s3-inventory.md` ("The user's answers"). The two reports are in the main checkout, uncommitted.

Marks: **[user]** decided or confirmed by the user; **[call]** the lead's call, open to correction. The user confirmed
the behaviour in "What the user sees" on 2026-12-22 ("ok"), after reading it as a proposal.

## Why

Each idea gets its own Discord thread and its own session (a "thinker"), instead of one lead in one channel juggling
every idea. The work also gets cheaper: a thread carries one idea, and no session stays alive while nobody uses it.

S3 b was too big for one spec. The user agreed to three parts, in this order, threads first (2026-12-22):
1. **Threads** (this spec).
2. **Engine:** it takes an approved spec to merge without a lead (planning job, plan refresh, entry gates, Scout).
3. **Leftovers** of the lead: `[Engine]` lines, report commit, roadmap table, awake hold, `leadOnly` tasks, and the
   nightly run that keeps the shared context (answer 4). [call: answer 4 was in none of the three parts as sent]

## Goals

1. `think <idea>` opens a thread whose own session brainstorms with the user, writes the spec and queues it.
2. Sessions end when unused, and any later reply continues from a summary.
3. A queued spec's updates, buttons and permission prompts appear in the thread it came from.
4. No user message is lost silently, whatever is stopped, busy or crashed.
5. Today's lead keeps working unchanged and never sees or answers an idea thread.

## Non-goals

- Planning by the engine (part 2). Until then a spec queued without a plan is `queued for the lead`.
- The free-text home channel opening threads, and any deletion of lead files (S3 c).
- Threads for specs that did not start in one. They keep posting where they post today.
- Projects without a running bridge and engine desk: `think` does not exist there.

## Anti-goals (a failure even if it works)

- A thinker that implements, plans, reviews or merges.
- Idle sessions kept alive.
- A user's message text typed into a terminal as keystrokes.
- Two sessions answering the same message.

## What the user sees [user]

```
home channel
  you:  think faster board startup
  bot:  Opened the thread "faster board startup" (1 of 3 active)

thread "faster board startup"
  bot:  Session starting
  bot:  Here is what I understood … What makes it feel slow to you?
  …
  bot:  Merge, pull request, or keep the branch?
  you:  merge
  bot:  Spec queued, 2nd in line. Thread parked, reply to reopen.
  bot:  Started, 9 tasks
  bot:  Needs you: budget reached           [Approve] [Fail]
  bot:  Merged
```

| The user does | Result |
| --- | --- |
| `think <idea>` in the home channel | a thread opens and its thinker starts with the idea as its first message |
| `think` with 3 active | a question with one button per active thread: which to park. The idea is kept until the answer |
| `park` in a thread | the thinker writes its summary and ends; the thread says "parked; reply to reopen" |
| `reopen`, or any reply that is not a command, in a parked thread | a fresh thinker starts from the summary and gets the message |
| that reply with 3 active | the same "which to park" question; the message is kept |
| `status` in a thread | the thread's and its spec's state, without starting a session |
| a button tap in a thread | handled by the desk, without starting a session |
| `idea: <text>` or `idea <text>`, home or thread | filed in the ideas inbox by the desk, no session [call: the user's answer 3 says the thinker files them; the desk does the same for free and also in a parked thread] |
| `regroup` in a thread | the thinker runs the ideas round (answer 5) |
| free text in the home channel | today's lead, unchanged |

A thinker parks by itself after 1 hour without activity, or when its spec is queued. It does not park while one of its
helpers is working. Commands match only when they are the whole message, ignoring case, except `think` and `idea`,
which take text.

After queueing, the spec's updates and buttons appear only in its thread. The pinned board in the home channel still
counts what needs the user, and shows how many threads are active.

When something is off:
- Engine stopped: the thread says the message is waiting; it is delivered when the engine is back. Nothing parks
  meanwhile.
- Thinker busy: the message gets a reaction when it is received, and is read next.
- Thinker crashed: the thread says so; the next reply starts a fresh one from the last summary plus the messages since.

## Constraints

- The bridge and the lead's Discord plugin use the same bot token, and each receives every message. The plugin has no
  per-thread filter.
- Only allowlisted users count, by the gate the home channel uses today. A message in a thread from anyone else is
  ignored.
- `claude/thinker.md` stays within its 8 KB target; what does not fit goes in a skill loaded on demand.
- `claude/orchestrator.md` stays under 14000 bytes (`tools/tests/test_lead_rules.zsh`). This spec should not need to
  change it.
- The live install links into the main checkout, so the work is built in a worktree and tried on a scratch project first.
- This spec is run by today's lead: part 2 does not exist yet.

## Approaches

How a message reaches the right session. The user picked 1 on 2026-12-22.

1. **The engine delivers it into the session's window (chosen).** Most of the path exists for the home channel's
   commands. The thinker needs no plugin. Costs: needs the engine running, attachment download is new, and it relies
   on typing one line into a pane.
2. The Discord plugin in every thinker. Works without the engine. Rejected: every session gets every message unless we
   maintain a filter in third-party code, every session reacts to every permission tap, and up to five connections on
   one token is untried.
3. Our own channel server per thinker. Cleanest delivery. Rejected for now: most new code, and it is not known whether
   Claude Code accepts a non-official channel. It is the fallback if typing proves unreliable.

## Design

### 1. The thread record

The engine's database owns one record per idea thread, and no other process writes it. It holds: key
(`idea:<slug>`, unique), title, Discord thread id, state, pane, last activity, summary path, linked spec, and the
undelivered messages.

States: `opening → active → parking → parked`, and `parked → opening` on reopen. A crash moves `opening`, `active` or
`parking` to `parked` with a "crashed" note. `opening`, `active` and `parking` count toward the limit of 3. The slot is
taken in the same transaction that moves a thread to `opening`, so two messages at once cannot start a fourth.

Per-thread files live in `~/.local/state/agent-board/threads/<project>/<slug>/`: the messages, `log.md` (every message in
both directions, with its time) and `summary.md`. This is not the handoffs folder: a lead's context swap takes the newest
handoff doc of the project and could take a thinker's summary (`engine/lib/engine/swap.js`, `findDoc`).

### 2. Inbound: Discord → bridge → engine → pane

- The bridge recognises an idea thread by its id. A plain message there from an allowlisted user becomes one inbox row
  of a new kind with the thread key, message id, author, time, text and attachments. It must not be parsed as a home
  command. The message id makes a repeat harmless.
- The bridge downloads attachments to the thread's folder, and an attachment without text is a valid message.
- After the row is stored the bridge reacts to the message. If the engine is not running, it posts the "waiting" line,
  once per stop and thread.
- The engine takes the commands (`park`, `reopen`, `status`, `idea`) itself and writes everything else to a file. The
  file names the Discord message id, so a repeated delivery is recognisable.
- It then types one line, `[Desk] message: read <file>`, only when the thinker's pane is at its prompt and shows no
  dialog. Several waiting messages go into one file and one line. The user's text itself is never typed.
- A message counts as delivered when the session's transcript or pane state shows the line was taken. If not, it is
  typed again, at most 3 times, and then the thread says that delivery failed.

### 3. Outbound

- The thinker replies with `tmux-ctl discord send --thread <key>`, with files when needed. Its key is in its
  environment, so the thinker does not have to type it.
- The reply shape check that guards the lead's `reply` tool also applies to these sends, with the same refusal text.
- A send to an unknown idea thread fails with an error. It does not fall back to the home channel, as other sends do.
- `AskUserQuestion` is always refused in a thinker: it asks in the thread as a numbered list.

### 4. Keeping today's lead out

- The bridge keeps a file in the bot's state folder that lists the idea threads' ids. It is written before the first
  message is posted in a new thread.
- A small patch to the Discord plugin's gate drops messages whose channel id is in that file, before they are
  acknowledged or delivered. The file is read per message, so the lead needs no restart for a new thread.
- The lead's launcher checks that the patch is in place. If a plugin update removed it, the launcher applies it again
  when it still fits, and otherwise warns the user and starts anyway.
- As a second guard, `agent-board:remote-discord` gets one line: a lead never answers a message from an idea thread.
- S3 c removes the patch with the lead.

### 5. The thinker session

- Started by the engine in its own window, named after the idea, in the project's main checkout, through a variant of
  `bin/claude-orchestrator`: `claude/thinker.md` as its rules, no Discord channel, the lead's model, and trimmed skill,
  agent and tool lists where a documented option allows it.
- It carries its own marker, not `AGENT_BOARD_LEAD`. Each of the seven plugin scripts that read the lead marker gets an
  explicit answer for thinkers. Expected: `agent-name-guard`, `remote-ask-guard`, `teammate-remind` and
  `discord-env-scrub` apply; `handoff-arm`, `lead-stop-guard` and `revise-claude-md-nudge` do not. [call]
- The board's pane snapshot gives the window the role `thinker` and its thread key. Every watchdog and swap rule states
  whether it covers thinkers. The rules written for a lead or a worker do not.
- It may start read-only helpers, as `thinker.md` says. It never starts implementers.
- `thinker.md` changes: replies go through `discord send`, the "nothing opens a thread yet" note goes, the summary moves
  to the thread's folder, and one more `tmux-ctl engine start` is tried before the user is told (answer 10).
- The parts of `queue-mode` that still apply, the ideas round first, move to a small skill the thinker loads on
  `regroup` (answer 2). The `queue-mode` skill itself stays for today's lead.

### 6. Parking and reopening

- To park, the engine types one line asking for the summary. When `summary.md` is newer than that request and names this
  thread, the engine closes the pane with its verified close and marks the thread `parked`.
- No summary after 5 minutes: the engine asks once more. After 5 more minutes it closes the pane, and the thread says
  the summary is missing. The next session then starts from the previous summary plus `log.md` since then.
- Idle means: at its prompt, no message in either direction for 1 hour, no undelivered message, no live helper.
- A message that arrives while a thread is `parking` is kept and reopens it.
- The summary keeps the fields listed in `thinker.md`, and adds the thread key.
- To reopen, the engine starts a thinker whose brief points to `summary.md` and to the undelivered messages. It reads no
  ledger, plan or source to rebuild context.
- When the context guard warns a thinker, it writes its summary and asks the engine for a fresh session: a park followed
  directly by a reopen. The slot is kept, and the thread gets one short line.

### 7. From the thread to the queue

- After the user approves the spec, the thinker asks for merge, pull request or keep, offering only what the project
  allows (answer 12), and queues the spec with its thread key.
- The queue entry stores the key. Every engine event that reaches Discord today, every desk card, and every report for
  that spec carries it and is posted in that thread. An entry without a key posts as today.
- When such a spec goes to today's lead, the thread says so, and the lead-run feed posts into the same thread instead of
  opening its own. Its archive step at the outcome is skipped for idea threads.
- Permission prompts from a thinker's window, or from an engine job of a spec with a key, are posted in that thread.
- A button works in the home channel or in an idea thread, only for an allowlisted user, and only in the channel where
  the card was posted. Any other place answers `Not authorized.`, as today.
- The thinker parks after a successful enqueue. If enqueue fails, it stays and tells the user.

## Failure cases to cover

| Case | Expected |
| --- | --- |
| Engine restarts with threads active | records are matched to live panes; a missing pane is a crash |
| Bridge restarts | thread ids survive. Messages sent while it was down are fetched when it is back, or the thread says that messages from that period may be missing |
| Mac sleeps for longer than 1 hour | sleep does not count as idle time |
| The same Discord message arrives twice | one delivery |
| The user deletes the thread in Discord | the thinker is asked for a summary and closed, the record is kept as `parked`, and the home channel gets one line |
| Discord archives the thread after 24 h | a reply or a spec update still works |
| A permission dialog is open when a message arrives | the message waits and nothing is typed into the dialog |

## Measurements

From `.claude/reports/s3b-probe.md`; to fill in before approval:
- Typing into a busy pane: pending.
- Thinker startup tokens against today's lead (47.7K) and the target (40K): pending.

## Done when

1. On a scratch project with a real bot: an idea goes from `think` to a queued spec, with one park, one reopen by a
   plain reply, and one image from the user, and nothing is typed in a terminal by hand.
2. The same run shows today's lead's transcript without a single message from the idea thread.
3. A fourth `think` asks which to park, and the kept idea opens after the answer.
4. With the engine stopped, a thread message gets the "waiting" line and is delivered after the engine starts.
5. A killed thinker is reported in the thread, and the next reply continues with the decisions made before the kill.
6. A queued spec's updates and one button tap work in its thread, and none of its posts appear in the home channel.
7. A thinker idle for 1 hour parks (with a shortened limit in the test), and one with a live helper does not.
8. Every failure case above has a test.
9. Thinker startup is measured from a real thread session and recorded next to 47.7K and 40K.

## Left to the builder

- Names of the new inbox kind, table, op, window option and environment variables.
- How the bridge learns that the engine is stopped, and how the engine detects that a typed line was taken.
- How the lead-run feed shares the thread (an alias in the bridge's thread map, or a lookup by spec).
- The exact form of the plugin patch and of the launcher's check.
- Task order. Suggested: record and commands; inbound and outbound; the thinker's start; park and reopen; spec posts and
  buttons; the plugin patch; the end-to-end run.
