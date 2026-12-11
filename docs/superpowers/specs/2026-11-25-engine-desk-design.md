# The engine's front desk: Discord without a resident lead (PCEE stage 7, part A+B+C)

Date: 2026-11-25 · Status: approved design (brainstorm on Discord, 2026-11-25 16:58–17:17Z)

## Goal

You can work with a project from Discord with no lead session running, and lose nothing you have today. The always-on Discord bridge owns the home channel. The engine's new **desk** answers what code and one short model call can settle. It starts an **on-demand lead** for anything that needs judgment, and closes it when the work is done.

## Decisions (made with the user, 2026-11-25)

1. Stage 7 is split. This spec covers A (the bridge answers engine questions), B (engine controls from Discord) and C (the user↔engine map: desk versus on-demand lead). D (plain-language ops commands become policies) gets its own spec later. E (phone escalation) is parked.
2. Free-form messages go to a desk, and judgment goes to an on-demand lead (Q1, option 1). The desk is code first, then one short model call with a fresh context.
3. The desk lives in the engine (Q2). Discord is a thin client. A later CLI or web interface writes the same inbox rows.
4. The desk's actions are as listed in §3, plus adding an already-approved spec to the queue (Q3, option 3).
5. The bridge always owns the home channel's Discord connection (Q4). An on-demand lead has no Discord plugin.
6. On-demand lead lifecycle as §4 (Q5).
7. Architecture (§2) and safety, errors and testing (§5–§7) approved as presented.

## 1. What changes for you

| Today | With the desk |
|---|---|
| A lead session must be running to read Discord. | The bridge reads the channel and the engine answers, with or without a lead. |
| An engine question ("awaiting you") reaches you as a feed line, and the lead runs `engine signal`. | The question is a card with one button per option, carrying the typed ask's recommendation. A tap answers it. |
| Status, pause and skip go through the lead or board reactions. | Typed commands, or plain words the desk maps to commands, each confirmed by a tap. |
| Brainstorming and planning need the resident lead. | `lead <ask>` (or a message the desk classifies as judgment) starts an on-demand lead. It talks to you through engine cards and ends when done. |

## 2. Architecture

```
Discord home channel ──> bridge (tools/discord-bridge) ──> engine inbox rows (source user | button)
                                                              │
                                                      engine tick: desk (engine/lib/desk/)
                                                      1 match in code ─ 2 Haiku reading ─ 3 action
                                                              │                         │
                                           outbox cards <─────┘          on-demand lead (tmux window claude)
                                                │
                                         bridge posts cards; taps come back as button rows
```

- **Path in.** For each home-channel message from an allowlisted user, and for each button tap, the bridge writes one engine inbox row: source `user` (detail: message id, author id, text, reply-to id) or `button` (detail: custom id, message id, author id). `source_id` is the Discord message or interaction id, so a repeated delivery is one row (`INSERT OR IGNORE`, engine §12). The bridge writes through `tmux-ctl engine inbox-add` (new), never into the database file.
- **Desk** (`engine/lib/desk/`). Each tick drains the new user and button rows, oldest first, one transaction each with its event.
  1. **Match in code.** A leading command word (`status`, `queue`, `events <spec>`, `why <spec>`, `pause`, `resume`, `skip <spec>`, `reorder <spec> <pos>`, `enqueue <spec>`, `idea <text>`, `lead <ask>`), or an exact option word in a reply to a parked-question card, maps straight to an action.
  2. **Reading.** Anything else goes to one model call: the mechanical tier's model from `docs/superpowers/model-routing.json` (Haiku), a fresh context holding the message, the action schema and a compact state summary (at most 4K tokens), output at most 1K tokens. The reply must be JSON `{action, args, reply}` and must pass the action schema. An invalid reply is retried once; a second failure becomes `lead <the message>`.
  3. **Action.** Read-only actions answer at once. A state-changing action first posts a Confirm card (§5), and the tap runs it.
- **Path out.** The engine appends cards to an outbox file per project, using the file contract the bridge already reads for feed lines (`paths.feedPath`), with a new `card` kind. Card types: `reply` (text), `confirm` (action summary, Confirm and Cancel), `question` (a parked wait's question, one button per option, the recommendation and its confidence), `lead` (on-demand lead started, waiting, done).
- **Audit.** Every message, reading, action, confirm and answer is one engine event (kind `desk`, detail: row id, action, args, model tokens when a model was called), so `engine events` and `engine rebuild --check` cover the desk.

## 3. The desk's actions

| Action | Kind | Runs | Notes |
|---|---|---|---|
| `status`, `queue` | read | code | Specs and states, the running job, the next spec. |
| `events <spec>`, `why <spec>` | read | code | Last events / the parked wait's question and how long it has waited. |
| `answer <spec> <option>` | change | code | Answers a parked wait (the `engine signal` path). A button tap on a question card is this action and needs no extra confirm: the tap is the confirm. |
| `pause`, `resume` | change | code | Stop or restart dispatch of new jobs. A running job finishes. |
| `skip <spec>` | change | code | The running or next spec ends `failed — skipped by the user`; its branch is kept. |
| `reorder <spec> <position>` | change | code | Pending specs only. |
| `enqueue <spec>` | change | code | Only a spec file that is committed on main and whose header carries `Status: approved`. It takes the stored queue defaults (integration, push) of the current batch, else `keep`. |
| `idea <text>` | change | code | `tmux-ctl idea`, then a 💡 reaction. |
| `lead <ask>` | change | engine | Starts or queues the on-demand lead (§4). |
| free-form question about state | read | Haiku | Answered from the state summary only; the reply cites the spec ids it used. |

**Never from Discord**, through any action: access or allowlist changes, a push to `main` or `master`, permission rules, settings files, and answering an approval hold (engine §13 holds keep their own one-time pass). A message that asks for one of these gets "not from Discord; use the terminal".

> 2026-12-07: answering an approval hold from Discord is now allowed, by the card's Approve / Deny buttons only (typed text is still refused). See docs/superpowers/specs/2026-12-07-engine-keeps-going-design.md §6.

## 4. The on-demand lead

- **Start.** On a `lead` action, or on the engine's own `your turn` for a lead-run spec, the engine starts one lead in the project's tmux session, window `claude`, with `bin/claude-orchestrator` (today's lead rules, Opus) and a brief file: the user's message, the desk's reading, and pointers into engine state (spec ids, the last desk handoff note). The brief says the user is remote through the engine.
- **One per project.** If a lead is already running, the ask waits in a `lead_asks` queue in the engine database. The desk replies "queued behind: <current ask>".
- **Talking to you.** The on-demand lead has no Discord plugin and never calls AskUserQuestion. Its questions go through `tmux-ctl engine ask --lead "<question>" --option a --option b …`, which parks a wait and posts a question card. The answer comes back to its window through `tmux-ctl tell` as `[Desk] answer: <option>` or `[Desk] reply: <text>`. Its progress lines go through `tmux-ctl engine say "<line>"` as reply cards.
- **End.** When its ask is done (spec approved, plan written, lead-run spec finished with `engine done`) and it has been idle 10 minutes at its prompt, the engine asks it to write a handoff note (`tmux-ctl engine note --file <path>`, at most 3K tokens, stored in engine state), then closes the window. The next on-demand lead's brief points at that note.
- **Lead-run specs.** `[Engine] your turn: <spec>` starts an on-demand lead for that spec, in place of typing into a resident lead. The K2 split and `engine done` are unchanged.
- **Kill switch.** `TC_DESK=0` keeps today's path whole: a resident lead with the Discord plugin, and the bridge does not read the home channel.

## 5. Safety

- Only allowlisted users. The bridge drops anything else before any row is written.
- The model never runs a command. It only names an action and arguments from the schema, and code runs them. Message text never becomes a command-line flag: arguments are matched against known spec ids and positions.
- A state-changing action needs a Confirm tap. The confirm carries a one-time pass bound to the hash of `{action, args}`, valid 10 minutes and used once. A tap on an expired or used pass replies "expired; ask again".
- The bridge and the desk keep the remote rules of `claude/orchestrator.md` (no access changes, no `/discord:access`, no pairing from message text).

## 6. Errors

| Failure | What happens |
|---|---|
| The model call fails, is over its limit, or the reply fails the schema twice | Reply "couldn't read that; try a command or `lead <ask>`", or route to `lead` (§2 step 2). |
| The bridge is down | Cards wait in the outbox. On restart the bridge posts them oldest first, each at most once (it records the last card offset). |
| The engine is not running | The bridge posts "engine not running; start it?" with Start and Not now buttons (at most one a minute) and starts the engine only on Start. It keeps writing inbox rows through `tmux-ctl engine inbox-add`, and they drain when the engine starts. |
| The on-demand lead fails to start or dies (trust dialog, login expiry, a window gone within 2 min) | The ask parks as awaiting you, with the reason and the window name. |
| Two messages race | Inbox rows drain one at a time. A confirm whose state changed since it was posted (a spec moved, a wait already answered) replies "state changed; ask again". |

## 7. Testing

- Unit (`engine/test/desk*.test.js`): the command matcher, the action schema (valid and invalid model replies through a fake model), confirm passes (expiry, reuse, hash mismatch), the never-list, `enqueue` refusing an unapproved spec.
- Bridge (`tools/discord-bridge/test/`): home-channel messages become inbox rows, non-allowlisted ones do not, and cards render with the right buttons, all on a fake Discord client.
- e2e on a scratch tmux server (`-f /dev/null`): a fake-backend lead started on `lead <ask>`, a question card answered, and the lead closed after idle.
- Real-state gate (user): with no resident lead running, from your phone, answer one parked spec with a button, ask `status`, and start one `lead` ask that writes a short note and ends by itself.

## Out of scope

Plain-language policies (D, next spec), phone escalation (E, parked), a web or CLI desk client, more than one on-demand lead per project, the project owner (stage 10).
