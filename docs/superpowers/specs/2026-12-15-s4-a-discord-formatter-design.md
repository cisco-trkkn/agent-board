# S4 a: one Discord message shape, for automatic posts and for replies

Date: 2026-12-15
Status: approved by the user 2026-12-15 (after builder check)
Parent: `docs/superpowers/specs/2026-12-01-agent-board-refactor-program-design.md` §6 S4 (Decision 15). S4 is split
like S1: S4 a formatter (this spec), S4 b one question table, S4 c fewer hooks, S4 d chores. The user chose S4 a
first (2026-12-15): "the formatter gets in my way most".

## Why

The user reads agent-board on Discord, mostly on a phone. What gets in the way: "large blocks of text without
formatting to tell me what's really important". To learn whether anything needs them, and what happened, they read
a whole block. This comes from the automatic posts (engine, board, bridge) and just as much from the free-text
replies of the lead and the agents.

Success: every message shows at a glance what happened and whether the user must act; detail is one tap away, not
in the way.

## Goals

1. **One message shape** for everything posted to Discord:
   - Line 1: a kind icon (needs you / done / failed / info), the subject (spec or topic), and the outcome, on one
     line.
   - Line 2: what is needed from the user, in bold, or nothing when nothing is needed.
   - Then at most about 6 short bullets.
   - Evidence, logs, long lists and anything else go to a thread reply or an attached `.md` file, never in the
     message body.
   - No code block in the body, except a single command the user may copy.
2. **Automatic posts** (engine outbound, board feed/outbox, bridge command replies) are built from structured
   fields — kind, subject, outcome, ask, bullets, detail — by one shared formatter, so they are always in shape.
3. **Free-text replies** from the lead and from agents (the Discord plugin's `reply` tool) are checked before they
   are sent; a reply that is not in shape is refused with a note saying exactly what to fix, and the writer
   reshapes and resends (user chose this, 2026-12-15).
4. **A sent-text log** so the shape can be measured: what was sent, by which path, whether it passed, and how many
   refusals preceded it.

Example of the shape:

```
⏸ S1 b needs you: budget reached (35/35 attempts)
**Recommend: approve.** It is progressing (6 tasks done, on Task 7 of 10)
• Approve: +17 attempts
• Fail: stop, keep the branch
details attached ↓ (detail.md)
```

## Non-goals

- One question table and one answer path (S4 b), fewer hooks overall (S4 c), deleting `#command-center`,
  `#approvals` and `board/discord_ops.py` (S4 d, after S1 deletes the overseer). S4 a only changes how messages are
  shaped, not which paths exist.
- Rewriting replies automatically. Only the writer knows what is important, so a machine rewrite would often put the
  wrong line first (user chose refusal over rewrite).
- Taking the plugin's `reply` tool away (a later option, once S4 b's one path exists).
- Card buttons and their logic (engine-desk-controls spec, S4 b).

## Anti-goals (a failure even if it works)

- A message that passes the check but still hides the point (e.g. a headline that says "Update" and the outcome in
  bullet 5). The headline rule must require the outcome on line 1.
- A refusal loop: a writer refused again and again for the same reply. The note must be specific enough to fix in
  one retry, and the check must let a reshaped reply through.
- A cut message: nothing is ever truncated mid-text or mid code block; overflow moves to a thread or file.
- Slower or lost urgent posts: the formatter never drops or delays a post that needs the user.

## Constraints

- Today's posters and their hard cuts (recon 2026-12-15): `board/discord_ops.py` (897 lines; `text[:2000]` at :285,
  :297, :361, :660, :773; `[:1900]` at :475; `CARD_MAX = 1900` at :33), `board/discord_controls.py:49`,
  `tools/discord-bridge/lib/commands.js:74` (`fenced()` wraps a whole message in a code block, cut at 1900),
  `engine/lib/desk/cards.js` (its own `cut()`), `engine/lib/engine/feed.js` (no format step). Board posts go
  through `board/discord_feed.py` `outbox_write` (:160) to the bridge.
- Discord's 2000-character message limit stays a hard limit; the shape keeps a body well under it.
- The reply check lives in the existing `remote-ask-guard.sh` script (`claude/plugin/scripts/`), registered for the
  plugin's reply tool (`mcp__plugin_discord_discord__reply`) next to its `AskUserQuestion` entry, so S4 a adds no
  new hook script (S4 c cuts hooks).
- The `remote-discord` skill tells the lead how to reply; its reply-shape text changes with this spec (it is a lead
  skill; check `docs/superpowers/improve/protected.txt` — if protected, that task runs lead-side).
- Engine CLI usage-line pins (`engine/test/engine_cli.test.js:90`, `engine/test/engine_stop.test.js:246`) if a new
  engine subcommand is added.

## Approaches

- **A. Shared formatter for automatic posts, plus a refuse-with-a-note check for replies (chosen).** One rule set
  implemented once; the automatic side builds from fields, the reply side checks free text against the same rules.
  The writer fixes its own reply, so the right line comes first; cost is an occasional retry.
- B. Rewrite replies automatically (cut to headline + bullets, move the rest to a file). No retries, but a machine
  cannot tell what matters — the problem the user named.
- C. Remove the `reply` tool; everything goes through one structured send command. Cleanest, but a larger change
  that overlaps S4 b and needs a change to a plugin agent-board does not own.

## Design (decided with the user)

- **One rules module** defines the shape (kind icons, line-1 and line-2 rules, bullet cap, body length cap, the
  one-command code-block exception) and exposes two functions: `format(fields) -> {body, thread_parts[], files[]}`
  for automatic posts, and `check(text) -> {ok, problems[]}` for replies. The automatic side and the reply check use
  the same module so they cannot drift.
- **Automatic posts** go through `format` at the last hop before Discord, so engine, board and bridge posts are all
  covered by one call site where possible; each existing poster passes fields instead of pre-cut text. The hard
  cuts and the whole-message code fence (`commands.js:74`) go.
- **Reply check:** on each `reply` call, `remote-ask-guard.sh` runs `check` on the text. Fail: deny the call with a
  note listing each problem and how to fix it (e.g. "line 1 must say the outcome", "move the 14-line log into a
  file and attach it with `files`", "3 bullets over the cap"). Pass: allow. A reply that attaches files may have a
  short body.
- **Sent-text log:** one JSON line per sent message (time, path: engine/board/bridge/reply, writer, length, passed
  first time or after N refusals). Kept local, rotated by size.
- **Rules for writers:** the `remote-discord` skill and the worker reply guidance state the shape in a few lines,
  with the example, so most replies pass first time.

## Decisions after the builder check (2026-12-15)

User's answer:
- Detail goes into an attached `.md` file. When a post belongs to a spec, its detail also goes into that spec's
  existing thread (`thread_key` / `link_thread_key`, `board/discord_feed.py:27`, `:572`). No new per-message thread
  op is built.

Lead's calls (shown to the user with the question):
- Short replies pass unchanged: at most 2 lines and 200 characters ("queue paused", "1", the Google re-auth post).
  The icon and bold-ask rules apply only to longer replies. A reply with attached files may have a short body.
- The reply check covers the lead and every agent that holds the plugin, remote or not. It fails open (a crashing
  check lets the reply through). After 2 refusals of the same reply (same text hash, kept in the sent log's state)
  the third attempt passes and is logged as forced. `edit_message` (interim progress edits) is not checked.
- `check` is structural only: line count, bullets, paragraph length, total length, code blocks, icon on line 1 of a
  long reply. Whether line 1 states the outcome is a writing rule (skill text and worker guidance), not a machine
  check.
- Caps: replies at most 6 bullets, no paragraph over 3 lines, at most 1,200 characters; automatic posts at most 900
  characters in the body. Discord's 2,000 stays the hard limit.
- One rules table (JSON) with two small implementations, JS (engine, desk, bridge) and Python (board, and the hook
  via `python3 -I`, stdlib only), sharing one file of accept/reject test examples so they cannot drift. The hook
  check must take under 200 ms.
- Each producer formats its own posts (no outbox schema change). Cards keep their buttons and layout; only their
  text follows the shape. `edit` ops follow the same text rules as the post they edit.
- `/tasks` and status replies lose the whole-message code block (`tools/discord-bridge/lib/commands.js:74`) and
  become bullets.
- Attached detail files are written by the producer under `~/.local/state/agent-board/discord/detail/` and deleted
  after sending (the outbox's existing `delete_files`).
- The sent log is `~/.local/state/agent-board/discord/sent.jsonl`: time, path, writer, length, text hash, headline
  line, refusals before it; never the full text. The writer rotates it at 1 MB.
- `remote-ask-guard.sh` branches on `tool_name` first; its AskUserQuestion logic and tests stay as they are, and its
  hook tests gain the reply cases. `claude/plugin/skills/remote-discord/SKILL.md` is protected
  (`docs/superpowers/improve/protected.txt`), so its task runs lead-side. No engine subcommand is added, so the CLI
  usage-line pins are untouched.

## Left to the builder

- The language and home of the rules module (the engine and bridge are JS, the board is Python; the hook is shell —
  one implementation callable from all, e.g. a node CLI the others shell out to, or one module per runtime generated
  from one rules table; state the choice and why).
- Exact caps (bullets ~6, paragraph ~3 lines, body ~900 characters) and the icon set.
- Where the single call site sits (bridge send vs each producer) and the order of converting posters.
- Log location and rotation.
- How a refused reply's note is worded, and tests that a reshaped reply passes.
- Task split and tiers.
