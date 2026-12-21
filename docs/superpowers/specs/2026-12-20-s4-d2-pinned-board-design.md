# S4 d2: one pinned board per project

Date: 2026-12-20
Status: draft (design settled with the user on Discord 2026-12-20; not yet approved as a document)
Parent: `docs/superpowers/specs/2026-12-01-agent-board-refactor-program-design.md` §6 S4. Builds on S4 b
(`2026-12-15-s4-b-one-question-table-design.md`, approved, queued, not built). Planned after S4 b merges, and after quiet
pings (`2026-12-16-quiet-discord-pings-design.md`); it does not reopen either.

## Why

S4 d part 2 was "engine chore commands". Asked what bothers them about chores, the user (Discord, 2026-12-20): "I always
have to ask for updates because its unclear whats been worked on, what needs to be worked on and what needs me to
unblock". So d2 becomes a board the user glances at, not chore commands. Three questions, one message: what is being
worked on, what is next, what needs me.

Today those answers are in four places: the status card (`board/discord_feed.py:274` `render_card`: queue line, the
running spec's lead tasks, teammates, `waiting on you` as window names only), the presence line, spec threads, and the
lead's replies to "status". None says what finished since the user last looked, and none says why something waits on them.

Success: the user opens the project's home channel, reads one pinned message, and does not need to ask.

## Goals

1. One pinned message per project, always current, four sections in this order: **Needs you**, **Doing**, **Next**,
   **Done since you last wrote**.
2. Needs you: one line per open question from S4 b's table, saying what it is and why it waits on the user.
3. Pull, not push (the user picked the lead's pick A): the board adds no pings. Typing `status` in the home channel
   reposts the board as a fresh copy at the bottom of the channel and pings nothing else.
4. Never over 1,900 characters; collapses to counts when longer.

## Non-goals

- Left for later S4 d parts: engine chore commands, scout per-project posting (Decision 14), removal of the ops side
  (`#approvals`, `#command-center`, `board/discord_ops.py`, the bridge's `_ops`).
- A project with no engine gets no board and keeps today's presence line.
- No new pings, no scheduled digest, no per-user settings, no change to S4 b's table, buttons or ping rule.

## Anti-goals

- Two places to look (the reason approach 2 loses).
- A needs-you line missing or stale: Needs you comes from S4 b's table and nowhere else.
- A board edit that notifies, or a `status` that pings anyone.
- A board that lies by being old: it says "updated HH:MM", and says "engine stopped" when it is frozen.

## Constraints

- Editing a message never notifies; the bridge sends `allowedMentions: { parse: [] }` on cards
  (`tools/discord-bridge/bridge.js:118`) and the board keeps that.
- The board edit is a desk step (S4 b's path), not an outbox op, so it does not go through `_check`
  (`board/discord_feed.py:55`) or the bridge's `opCard` coalescing (`bridge.js:172`); the throttle below is the desk's.
- `claude/orchestrator.md` is capped at 14000 bytes (`tools/tests/test_lead_rules.zsh`): no new lead rule text.
- The bot needs Manage Messages (delete its pin notices) and Pin Messages (already needed, `bridge.js:120-122`).

## Approaches

1. **One pinned message on S4 b's card (picked).** The "Needs you" card S4 b adds becomes the board: its first section
   is S4 b's list, three more follow. One message, one pin, one edit path.
2. Two pinned messages: S4 b's card plus a rebuilt status card. Rejected: the user would look in two places, and
   "needs me" would appear in both.

## Design

**Built on S4 b as built.** d2's plan starts with a stale check of this spec against S4 b as merged, and extends what S4 b
built: its pinned-card step, its message-id key (kept, not renamed) and its renderer. d2 does not stand alone: if S4 b
has not merged when d2's turn comes, d2 waits. **Migration:** the first render edits S4 b's Needs-you message into the
board and deletes the old status card message (`st.card_message_id`, `bridge.js:136-143`); no second message appears.

**Who renders.** The engine's desk renders the board and edits the one message, since it owns the questions, the
`holdTag` buttons and the message id. Engine-side sections read the project's engine database. With no engine running,
nothing else renders it: the board is frozen, "updated HH:MM" goes stale, and once it is more than 10 minutes old the header
says "engine stopped". The keep-alive keeps the engine up for agent-board. Lead-side facts exist only in the board
server, whose notifier loop calls `feed_tick` for every project every `OVERVIEW_EVERY` = 10 s (`board/server.py:241`,
`:732`, `:748`); `discord_feed.tick` (`:692` area) writes `lead-board.json` into `tc_env.discord_dir(project)`
(`board/tc_env.py:62`) each tick: lead tasks (id, subject, status, owner), teammates busy or idle from `record["agents"]`
(still built by `board/overview.py:516` after S1 merged), `spec_floor`, and the completion snapshot below. The desk treats
a file older than 3 x 10 = 30 s as stale and prints "lead side unknown since HH:MM"; written with tmp-and-rename like
`feed-state.json` (`discord_feed.py:723`).

**Sections and their sources.**

| Section | Content | Source |
|---|---|---|
| Needs you | each open question: subject, the question in a few words, why it waits on the user, wait time; buttons or jump link as S4 b specifies | S4 b's `questions` table, rows with `answered_at` and `withdrawn_at` null |
| Doing | first line: pause state ("engine paused until HH:MM", "paused by you"); the running spec with `tasks done/total`; the running job (id, window); the lead's own `in_progress` tasks; teammates busy or idle | `pause.describe` as `engine/lib/desk/actions.js:46`; `jobs WHERE state='running'`, `specs` states (`engine/lib/engine/db.js:9`); `spec_progress` (`discord_feed.py:240`); `lead-board.json` |
| Next | queued specs in queue order, then pending `Plan & run:` lead tasks not yet enqueued, then other pending lead tasks as a count | `specs` (`actions.js:62` `queueText` order); `lead-board.json` (`_PLAN_RUN`, `discord_feed.py:257`) |
| Done since you last wrote | specs ended after the mark with their outcome word (merged, MR, kept, failed); completed lead tasks after the mark | `specs.outcome` and `events` (`spec_done`, `integrated`, `fail_spec`) by ts; lead-task snapshot diff |

"Why it waits on the user" is the question row's own text, or its source (hold, park, permission prompt, merge, scout,
lead question) when it has none, for example "approve write to claude/worker.md (protected file)"; never blank.

**Exactness.** Specs in Done come from engine events and are exact. Lead-task completions are best effort: the tick diffs
the current tasks against the snapshot kept in `lead-board.json`; a completion that happens while no tick runs may be
dropped, and the board does not claim otherwise.

**"Since you last wrote".** The mark is per project (not per user): the time of the last message from any allowlisted
user in the project's home channel or its spec threads, or the last button tap. A bare `status`, or any read-only desk
command (`status`, `queue`, `why`), does not count, or the repost would empty the list it exists to show. The bridge
records the mark as `st.user_seen_at` in `bridge-state.json` from its message handlers (`onDeskMessage`, `bridge.js:1074`;
`leadsText`, `:1067`; the thread and tap paths, `:1122`), using message timestamps. Done is capped at 6, newest first, then
"+N earlier"; with no mark yet, the last 24 hours.

**Refresh and throttle.** The desk edits when the open set, the running job, the queue or a done outcome changes: at most
one edit per 30 s, and no edit when only the time changed. Wait times are rounded to 5 minutes and never edit alone. A
10-minute heartbeat edit refreshes "updated HH:MM" while the engine runs.

**Size.** Hard cap 1,900 characters (`CARD_MAX`, `discord_feed.py:22`). Collapse order: Done to counts (`Done: 4, 3 merged, 1
failed`), then Next to counts, then Doing to one line per item. Needs you is never collapsed; if Needs you alone passes the
cap, the board shows its first lines plus "+N more, open the board" with the link. The collapsed board ends with "send
`status` for the full board". The link is the local board page, which the phone cannot reach (quiet pings spec, Why); the
full text is therefore also what `status` posts, split by S4 a's formatter (headline, at most about 8 bullets, detail as an
attached `.md`).

**The `status` command.** `match.js:74` routes `status` to the desk and `deskOwns` (`bridge.js:1064`) keeps it from the
lead. `status` no longer sends a text reply (`readText` -> `statusText`, `actions.js:45`, `:80`): it reposts the board.
`statusText`'s pause and spec lines move into the board's Doing and Next. `board_repost` runs in this order:

1. send the new message (no mention) and pin it; 2. record its id under S4 b's key; 3. unpin and delete the old message;
4. delete the "pinned a message" system notice that each pin posts.

If the pin fails (limit, permission), delete the new message, keep the old board and post a one-line error. A second
`status` within 30 s edits in place instead of reposting. A crash after step 1 leaves two boards at worst, never none.

**The old card and presence.** `render_card`, `card_op_due` and the `card` op (`discord_feed.py:274-316`, the tick call
`:692-696`, `bridge.js` `createCard`/`doCard`/`opCard` `:136-181`) are removed once the board is live. `presence` stays
(`discord_feed.py:319`, `bridge.js:424-433`): it is the member-list line, not a channel message. The `waiting on you:
<window names>` line goes; Needs you replaces it with reasons.

**Other projects.** Every project bridge with `ops` false (`bridge.js:118`) gets its own board in its own home channel from
its own engine database and `lead-board.json`; nothing is agent-board specific. A project whose engine database does not exist
(`engine/lib/engine/cli.js:307`) gets no board (non-goal). An ops-mode bridge keeps its card until S4 d removes the ops side.

## Builder's calls

L = the lead's call.

- L: Python tick writes `lead-board.json`, the desk renders (buttons and `holdTag` are the desk's). Confirmed 2026-12-20.
- L: d2 extends S4 b as built, keeps its message-id key, edits its message into the board, deletes the old card, waits for S4 b.
- L: the board is frozen with "engine stopped" when the engine is down; no project without an engine gets a board.
- L: stale limit for `lead-board.json` is 3 x the 10 s tick = 30 s.
- L: "exactly" holds for specs only; lead-task completions are best effort.
- L: "wrote" is any allowlisted message in the home channel or spec threads or a tap; read-only desk commands do not count.
- L: 1,900 cap, the collapse order above, Needs you never collapsed.
- L: `board_repost` order, delete the pin notice, delete-new-on-pin-failure.
- L: `status` sends no text reply; pause state is the first Doing line.
- L: the board edit is a desk step; 30 s throttle, 10-minute heartbeat.
- L: every `ops` false bridge gets a board; acceptance adds a second-project fixture.
- Wait times rounded to 5 minutes and never edit alone (the user dislikes noise).

## Left to the builder

- Line wording per section and how a question line is shortened.
- The wire shape of the `board_repost` desk step.
- The fields of `lead-board.json` beyond those named.
- Task split and tiers; tests.

## Acceptance

Verify command: `cd engine && node --test --test-timeout=540000 test/desk_*.test.js`, `cd tools/discord-bridge && npm test`
(`package.json:9`, `node --test test/*.test.js`) and `python3 -m unittest discover -s board/tests`.

- The pin is one message with four sections; an open S4 b question appears with its reason and leaves when answered.
- Replaying a fixture day gives a Done list holding exactly the specs that ended after the user's last message; `status`
  does not change it; a lead-task completion missed between ticks may be absent.
- `status` leaves one pinned board at the bottom, the old message and the pin notice gone, no mention sent.
- Over 1,900 characters the board is counts plus the `status` hint; Needs you alone over the cap shows its first lines and
  "+N more". With the engine stopped for over 10 minutes the header says "engine stopped".
- The same holds on a second project fixture (own channel, own engine database), not only agent-board.
- Existing `status` tests that pin the text reply are updated: `engine/test/desk_core.test.js` (the "status" tests at
  `:68`, `:178`, `:189`, `:613`, `:639`, `:780`), and `tools/discord-bridge/test/desk.test.js` where it asserts the status path
  (`:43`, `:129`, `:137`, `:180`, `:365`); `desk_cli.test.js` sends `status` as input (`:41` and later) and is rechecked.
