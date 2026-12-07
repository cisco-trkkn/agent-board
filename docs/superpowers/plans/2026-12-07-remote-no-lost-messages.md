# Remote: no lost Discord messages Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep the Mac awake while a Discord-enabled lead runs, and deliver home-channel messages the bridge missed while offline to the lead once it reconnects.

**Architecture:** `tmux-ctl awake` gains a lead hold (`on --lead`) that `off` falls back to instead of releasing; the lead launcher starts it. The Discord bridge records the newest home-channel id it handled and, on `ready`/`shardResume`, fetches what came after it up to the reconnect moment, runs each message through the live path, and writes a `missed` event for the lead's free text; the board types that event into the lead's window and the orchestrator rules say how to treat it.

**Tech Stack:** zsh (`tools/lib/awake.zsh`, `bin/claude-orchestrator`), node (`tools/discord-bridge`, `node --test`), python (`board/discord_controls.py`, unittest).

**Spec:** `docs/superpowers/specs/2026-12-07-remote-no-lost-messages-design.md`

```json:manifest
{"spec": "docs/superpowers/specs/2026-12-07-remote-no-lost-messages-design.md", "base": "6cfc8688857525df2f13c652eb86bc488c600353",
 "depends_on": [],
 "writes": [
  {"path": "tools/lib/awake.zsh", "mode": "modify"},
  {"path": "bin/tmux-ctl", "mode": "modify"},
  {"path": "tools/tests/test_ctl_awake.zsh", "mode": "modify"},
  {"path": "bin/claude-orchestrator", "mode": "modify"},
  {"path": "tools/tests/test_claude_orchestrator_dc.zsh", "mode": "modify"},
  {"path": "tools/discord-bridge/bridge.js", "mode": "modify"},
  {"path": "tools/discord-bridge/test/fake-client.js", "mode": "modify"},
  {"path": "tools/discord-bridge/test/catchup.test.js", "mode": "create"},
  {"path": "board/discord_controls.py", "mode": "modify"},
  {"path": "board/tests/test_discord_controls.py", "mode": "modify"},
  {"path": "claude/orchestrator.md", "mode": "modify"}],
 "reads": ["tools/tests/lib.zsh", "tools/discord-bridge/test/desk.test.js", "engine/lib/desk/match.js", "board/discord_feed.py"],
 "produces": ["awake on --lead", "awake off --all", "bridge missed event"], "consumes": [],
 "tests": ["tools/tests/test_ctl_awake.zsh", "tools/tests/test_claude_orchestrator_dc.zsh", "tools/discord-bridge/test/catchup.test.js", "board/tests/test_discord_controls.py"]}
```

## Global Constraints

- **`missed` event schema (Task 3 writes, Task 4 reads), exactly:** `{"type": "missed", "text": <string, trimmed, at most 4000 chars>, "message_id": <string>, "channel_id": <string>, "user": <string>, "created": <ISO-8601 UTC of the Discord message, e.g. "2026-12-05T01:40:04.000Z">, "ts": <ms epoch when written>}`, one file per message in `<discord dir>/events/` via the bridge's existing `writeEvent`.
- **Lead line (Task 4), exactly:** `[Discord] missed while offline (<HH:MM>Z): <text>` where `<HH:MM>` is the hour and minute of `created` in UTC and `<text>` is the text with all whitespace runs collapsed to one space (as the `react` branch does).
- **Catch-up bounds (Task 3):** at most 50 messages per catch-up (one `messages.fetch({ after, limit: 50 })`), none older than 24 h before now, none with an id newer than the reconnect snapshot (a message after the reconnect arrives live). A catch-up that hit the 50 cap or skipped old ones logs the counts.
- **Awake record (Task 1):** `awake.json` gains `"lead": <pid>`; existing keys keep their meaning. `off` without `--all` never releases a hold whose `lead` pid is a live claude process.
- No test touches the real `~/.local/state`, the real `caffeinate`/`pmset`/`sudo`, or real Discord.
- Commits: conventional with scope; end with the attribution trailer your harness specifies.

**User decisions (already made):**
- "Whenever the lead runs" — the hold is on for any lead started with the Discord channel, not only while remote, not only on AC.
- "Typed to the lead" — a missed message is typed into the lead's window; no Discord resend note.
- The bridge restart and the morning-report text are not part of this plan (bridge already restarted 2026-12-07).

## Review Focus

1. A message delivered live by both consumers right after a reconnect: it must not also come back as `missed` (reconnect snapshot bound; Task 3 test `a message newer than the reconnect snapshot is not caught up`).
2. `ready` then `shardResume` back to back: one catch-up, not two (in-flight guard; Task 3 test `two reconnects in a row write one missed event per message`).
3. A desk command word sent while offline: it reaches the desk row path and is NOT typed to the lead (Task 3 test `a missed desk command goes to the desk, not to the lead`).
4. A stranger's message in the home channel while offline: nothing typed, audited `rejected` (Task 3 writes nothing; Task 4 test `test_missed_event_of_a_stranger_is_rejected`).
5. `awake off` after a queue on a lead hold whose lead has exited: a full off, no orphan caffeinate (Task 1 test `off with a dead lead pid is a full off`).

---

### Task 1: `awake on --lead`, `off` keeps the lead hold, `off --all`

**Goal:** A hold can be marked as the lead's; `off` drops only the queue/lid part and re-points the hold back to a live lead; `off --all` is today's full off.

**Files:**
- Modify: `tools/lib/awake.zsh` (the `on`, `off`, `status` branches of `awake_cmd`, lines ~94-160)
- Modify: `bin/tmux-ctl:37-38` (usage comment)
- Test: `tools/tests/test_ctl_awake.zsh`

**Acceptance Criteria:**
- [ ] `awake on --pid <claude pid> --lead` writes `awake.json` with `"lead": <pid>` and prints `awake: on (pid <cp>, watching <pid>)`.
- [ ] `on --lead` without `--pid` uses the claude ancestor as today; `--lead` with `--queue` is a usage error (exit 2).
- [ ] After `on --lead` then `on --queue`, the record watches the tmux server, has `queue: true` and keeps `lead`.
- [ ] `off` with a live claude `lead`: kills the current caffeinate, starts one watching the lead pid, drops `queue`, releases a lid hold as today, keeps `lead`, prints `awake: queue hold dropped; lead hold kept (pid <lead>)`.
- [ ] `off` with no `lead`, or a `lead` pid that is gone or not claude: today's full off (`awake: off`, record removed).
- [ ] `off --all`: full off whatever the record says.
- [ ] `status` prints `lead: <pid>` when recorded.

**Verify:** `zsh tools/tests/test_ctl_awake.zsh; echo rc=$?` → no `FAIL -` line, `rc=0`

**Steps:**

- [ ] **Step 1: Write the failing tests** in `tools/tests/test_ctl_awake.zsh`, using its existing stubs (the `claude-fake`/`claude/versions/9.9.9` copies for a live claude pid, `$S/bin/caffeinate`, `check`): `on --lead records the lead pid`, `on --lead --queue is a usage error`, `on --queue after on --lead keeps lead`, `off with a live lead re-points to it` (assert: record has `lead`, no `queue`, `.pid` == lead pid, a caffeinate alive watching it per `$S/caffeinate.args` last line `-i -s -w <lead>`, output line exact), `off with a dead lead pid is a full off` (mutation: drop the liveness check → record kept, test fails), `off --all releases a lead hold`, `status shows lead`. Name the mutation next to each guard test as a comment.
- [ ] **Step 2: Run** `zsh tools/tests/test_ctl_awake.zsh` → the new checks FAIL (unknown option `--lead`), the old ones pass.
- [ ] **Step 3: Implement** in `awake_cmd`: parse `--lead` in `on` (reject with `--queue`); when set, add `.lead = $pid` to the written record (both the new-record and re-point paths; a re-point by a later plain `on` keeps `lead` unless `--lead` names a new one). In `off`: parse `--all`; read `.lead`; when not `--all` and `_aw_is_claude "$lead" "${TC_AWAKE_ANCESTOR:-claude}"`, kill the current caffeinate, release the lid hold as today (keeping the record on release failure, as today), start `caffeinate -i -s -w "$lead"`, rewrite the record to `{pid: lead, caffeinatePid, since, lead}` and print the kept line; otherwise run today's path. `status`: print `lead: <pid>` after the `on` line when `.lead` is set. Update the usage strings (`on [--queue | --pid N] [--lid] [--lead]`, `off [--all]`) in `awake.zsh` and `bin/tmux-ctl:37`.
- [ ] **Step 4: Run** the Verify command → all pass, `rc=0`.
- [ ] **Step 5: Commit** `tools/lib/awake.zsh bin/tmux-ctl tools/tests/test_ctl_awake.zsh` as `feat(awake): lead hold that off keeps; off --all`.

```json:metadata
{"files": ["tools/lib/awake.zsh", "bin/tmux-ctl", "tools/tests/test_ctl_awake.zsh"], "verifyCommand": "zsh tools/tests/test_ctl_awake.zsh; echo rc=$?", "acceptanceCriteria": ["on --pid N --lead records lead", "--lead with --queue exits 2", "on --queue after on --lead keeps lead", "off with live claude lead re-points and prints the kept line", "off with dead/non-claude lead or no lead is today's full off", "off --all is a full off", "status prints lead: <pid>"], "modelTier": "standard"}
```

### Task 2: the launcher starts the lead hold

**Goal:** A lead that gets the Discord channel starts `tmux-ctl awake on --pid $$ --lead` before `exec claude`, never blocking or failing the launch.

**Files:**
- Modify: `bin/claude-orchestrator:91` (next to the `DC_ADDED` cache clear)
- Test: `tools/tests/test_claude_orchestrator_dc.zsh`

**Acceptance Criteria:**
- [ ] With `DC_ADDED=1` the launcher runs `"$AB_REPO/bin/tmux-ctl" awake on --pid $$ --lead` once, output to `/dev/null`, `|| true`, before `exec`.
- [ ] With no Discord channel (no token, or the bot held by another lead) it is not run.
- [ ] A failing `tmux-ctl awake` does not change the exec'd claude argv or the exit path.

**Verify:** `zsh tools/tests/test_claude_orchestrator_dc.zsh; echo rc=$?` → no `FAIL -` line, `rc=0`

**Steps:**

- [ ] **Step 1: Write the failing tests** following the file's existing stub of `claude` and its token fixtures: stub `tmux-ctl` on the path the launcher calls (`$AB_REPO/bin/tmux-ctl` — check how the test sets `AB_REPO`; if it points at the real repo, add an override env `AB_TMUX_CTL` read by the launcher, default `"$AB_REPO/bin/tmux-ctl"`) that appends its argv to a file. Tests: `a Discord lead starts the lead hold` (argv file holds `awake on --pid <n> --lead`, `<n>` numeric), `a lead without the channel starts no hold` (mutation: drop the `DC_ADDED` condition → argv file exists, fails), `a failing awake does not stop the launch` (stub exits 1; the claude stub still receives the same argv as without it).
- [ ] **Step 2: Run** → new checks FAIL.
- [ ] **Step 3: Implement** one line after the cache clear: `(( DC_ADDED )) && { "${AB_TMUX_CTL:-$AB_REPO/bin/tmux-ctl}" awake on --pid $$ --lead || true } >/dev/null 2>&1`.
- [ ] **Step 4: Run** the Verify command → pass.
- [ ] **Step 5: Commit** both files as `feat(claude-orchestrator): a Discord lead holds the Mac awake`.

```json:metadata
{"files": ["bin/claude-orchestrator", "tools/tests/test_claude_orchestrator_dc.zsh"], "verifyCommand": "zsh tools/tests/test_claude_orchestrator_dc.zsh; echo rc=$?", "acceptanceCriteria": ["DC_ADDED lead runs awake on --pid $$ --lead before exec", "no channel: not run", "a failing awake does not change the launch"], "modelTier": "standard"}
```

### Task 3: bridge catch-up on reconnect

**Goal:** On `ready`/`shardResume` the bridge fetches home-channel messages it missed and handles each as a live one; the lead's free text also becomes one `missed` event.

**Files:**
- Modify: `tools/discord-bridge/bridge.js` (`track` ~479, `onReady` ~680, `onDeskMessage` ~912, `onMessage` ~931, state defaults)
- Modify: `tools/discord-bridge/test/fake-client.js` (channel `messages.fetch` accepts `{ after, limit }`)
- Create: `tools/discord-bridge/test/catchup.test.js`

**Acceptance Criteria:**
- [ ] `track()` keeps `st.home_last_id`: the newest (by `newer`) home-channel message id seen, any author, persisted.
- [ ] `onReady` takes a snapshot id (the newest id seen live at that moment is not enough: use a Discord snowflake for `now()`, i.e. `((BigInt(now()) - 1420070400000n) << 22n).toString()`) and, when `st.home_last_id` is set and no catch-up is in flight, fetches `messages.fetch({ after: st.home_last_id, limit: 50 })` from the home channel; processes the results oldest first; skips ids newer than the snapshot and messages older than 24 h; runs each through `onMessage`.
- [ ] A fetched message from an allowlisted user that is plain, non-empty, not a reply to an armed dialog, and (with the desk on) not a desk command or reply to a desk card, also writes one `missed` event with the Global Constraints schema — unless its id is in `st.missed_sent` (bounded to the last 200 ids, like the bridge's other id maps).
- [ ] With no `st.home_last_id` (first run), no fetch; the id is recorded from live traffic.
- [ ] A fetch failure logs `catch-up failed: <msg>` and does not throw out of `onReady`.
- [ ] One log line per catch-up: `catch-up: <n> fetched, <m> to the lead, <k> too old` plus `, cap hit` when 50 came back.
- [ ] Delivery semantics: a repeat (second reconnect) writes nothing new (`missed_sent`); concurrent `ready`+`shardResume` run one catch-up (in-flight flag); out of order is impossible within one catch-up (sorted by id) and the board processes events by file name (`ts`-prefixed, written in id order).

**Verify:** `cd tools/discord-bridge && npm test; echo rc=$?` → `# fail 0`, `rc=0`

**Steps:**

- [ ] **Step 0:** in a fresh worktree run `npm ci` in `tools/discord-bridge` first.
- [ ] **Step 1: Extend the fake** — `messages.fetch(arg)`: a string keeps today's behaviour; an object `{ after, limit }` returns a `Map` of the channel's messages with id newer than `after`, newest first (as discord.js does), at most `limit`, and records `('fetchMessages', arg)`. No other behaviour changes; confirm `npm test` still passes before Step 2.
- [ ] **Step 2: Write the failing tests** in `catchup.test.js`, using `createBridge` with the same `setup` pattern as `desk.test.js` (temp dir, `access.json` with an allowlisted id, fake client, fixed clock). Tests, each with the mutation that fails it:
  - `a missed free-text message becomes one missed event` (schema fields exact, `created` ISO from the message timestamp) — mutation: no writeEvent → fails.
  - `a message newer than the reconnect snapshot is not caught up` — mutation: drop the snapshot bound → an extra event.
  - `two reconnects in a row write one missed event per message` (call `onReady()` twice, also once concurrently: `await Promise.all([onReady(), onReady()])`) — mutation: drop `missed_sent` / the in-flight flag.
  - `a missed desk command goes to the desk, not to the lead` (text `status`) — desk fake's `add` gets the row; no `missed` event.
  - `a stranger's missed message writes nothing`.
  - `a message older than 24 h is skipped and counted`.
  - `no last id: no fetch` (no `fetchMessages` record).
  - `a fetch failure is logged and onReady resolves`.
- [ ] **Step 3: Run** `npm test` → the new tests FAIL, others pass.
- [ ] **Step 4: Implement.** Factor a predicate `leadsText(msg)` out of the existing checks (allowlisted, `isPlain`, non-empty trimmed content, not `reply_armed[ref]`, and with `desk`: not `st.desk_msgs[ref]` and `deskMatch.match(text, { specs: [], replyCard: null }) === null`); `onDeskMessage` keeps its behaviour using the same pieces. Add `catchUp()` called at the end of `onReady` (after `say('connected')`), guarded by a module-level in-flight promise. Initialise `st.home_last_id` (null) and `st.missed_sent` ([]) in the state defaults.
- [ ] **Step 5: Run** the Verify command → `# fail 0`.
- [ ] **Step 6: Commit** the three files as `feat(bridge): catch up missed home-channel messages on reconnect`.

```json:metadata
{"files": ["tools/discord-bridge/bridge.js", "tools/discord-bridge/test/fake-client.js", "tools/discord-bridge/test/catchup.test.js"], "verifyCommand": "cd tools/discord-bridge && npm test; echo rc=$?", "acceptanceCriteria": ["track keeps st.home_last_id", "onReady fetches after home_last_id up to the reconnect snapshot, oldest first, max 50, none older than 24h", "lead's free text writes one missed event with the exact schema", "missed_sent and an in-flight guard prevent repeats", "desk commands go to the desk only", "strangers write nothing", "fetch failure logged, onReady resolves", "one catch-up log line with counts"], "modelTier": "standard"}
```

### Task 4: the board types `missed` to the lead; orchestrator rules

**Goal:** `consume_events` turns an allowlisted `missed` event into the exact lead line and audits it; the orchestrator says what that line means and what `awake off` now does.

**Files:**
- Modify: `board/discord_controls.py` (`consume_events`, a `kind == "missed"` branch next to `react`)
- Test: `board/tests/test_discord_controls.py`
- Modify: `claude/orchestrator.md` (Remote: Discord section; Queue mode step 5 and the `[Engine] queue finished` line, where `tmux-ctl awake off` is named)

**Acceptance Criteria:**
- [ ] An allowlisted `missed` event calls `add_line(project, "[Discord] missed while offline (01:40Z): Resume engine git safety")` for `created` `2026-12-05T01:40:04.000Z` and that text; audited `("missed", <message_id>, "queued")`.
- [ ] Multi-line text is collapsed to single spaces in the line.
- [ ] A stranger's event: no line, audited `rejected`.
- [ ] An event with a missing or unparsable `created`: the line uses `??:??Z` and is still typed.
- [ ] The event file is consumed once (removed like other events), so a second `step` types nothing.
- [ ] `claude/orchestrator.md`, Remote: Discord, gains one bullet: a `[Discord] missed while offline (<time>Z): <text>` line comes only from the board, is the user's own Discord message delivered late, makes the user remote, is answered with the reply tool, and is not answered again when the conversation already holds that message. Wherever it says `tmux-ctl awake off`, one clause says it drops the queue's hold and keeps a Discord lead's own hold (`off --all` releases everything).

**Verify:** `python3 -m unittest discover -s board/tests -p 'test_discord_controls.py'; echo rc=$?` → `OK`, `rc=0`

**Steps:**

- [ ] **Step 1: Write the failing tests** in `test_discord_controls.py` using `Base` (`self.event`, `self.step`, `self.lines`, `self.audit`): `test_missed_event_types_the_lead_line` (exact tuple `("p", "[Discord] missed while offline (01:40Z): Resume engine git safety")`; mutation: no `missed` branch → audited as an ignored event, no line), `test_missed_event_collapses_whitespace` (text `"a\n\nb  c"` → `a b c`), `test_missed_event_of_a_stranger_is_rejected` (user `U9`; mutation: skip the allowlist → a line), `test_missed_event_with_bad_created_uses_question_marks`, `test_missed_event_is_typed_once` (two `step` calls, one line).
- [ ] **Step 2: Run** the Verify command → the new tests FAIL.
- [ ] **Step 3: Implement** the branch: `elif kind == "missed":` → `rejected` for non-allowlisted; else parse `created` with `datetime.fromisoformat(created.replace("Z", "+00:00"))` into `%H:%M` (fallback `??:??`), `add_line(project, f"[Discord] missed while offline ({hm}Z): {' '.join(str(ev.get('text') or '').split())}")`, `discord_feed.audit_append(d, user, "missed", str(ev.get("message_id") or ""), "queued")`. It must sit before any generic fallback that would audit it as ignored.
- [ ] **Step 4: Edit `claude/orchestrator.md`** as the last two acceptance criteria say; keep each addition to one sentence or bullet in the file's style.
- [ ] **Step 5: Run** the Verify command → `OK`.
- [ ] **Step 6: Commit** the three files as `feat(board): type missed Discord messages to the lead`.

```json:metadata
{"files": ["board/discord_controls.py", "board/tests/test_discord_controls.py", "claude/orchestrator.md"], "verifyCommand": "python3 -m unittest discover -s board/tests -p 'test_discord_controls.py'; echo rc=$?", "acceptanceCriteria": ["allowlisted missed event types the exact line and audits queued", "whitespace collapsed", "stranger rejected, no line", "bad created uses ??:??Z", "typed once", "orchestrator.md: missed-line bullet and awake off clause"], "modelTier": "standard"}
```

### Task 5: real-state check after the branch is merged (lead)

**Goal:** Confirm on the live install that the restarted bridge runs a catch-up against the real home channel (this is the only real call of `messages.fetch({after, limit})` and the proof that the bot has Read Message History there) and that the live lead's hold survives `awake off`.

**Files:**
- Read: `~/.local/state/agent-board/discord/agent-board/bridge.log`, `tmux-ctl awake status`

**Acceptance Criteria:**
- [ ] A catch-up needs a last id, and the live state has none until a home-channel message is seen: `tmux-ctl discord bridge stop` / `start` on the merged `main`, wait for one home-channel message of any author (a bot post counts), `stop` / `start` again. `bridge.log` then has a `catch-up: <n> fetched, …` line after the last `connected` line (`n` may be 0) and no `catch-up failed` line after it.
- [ ] After the lead restarts through the launcher, `tmux-ctl awake status` shows `lead: <pid>` equal to the claude pid of the lead pane (`tmux display -p -t <session>:claude '#{pane_pid}'`); `tmux-ctl awake off` then prints `awake: queue hold dropped; lead hold kept (pid <pid>)` (several leads on the machine: `lead holds kept (pids <a> <b>)`), and `tmux-ctl awake status` still lists `lead: <pid>`.

**Verify:** see verifyCommand → after the last `connected` line the log has at least one `catch-up:` line and no `catch-up failed` line; status shows `on (…)` and `lead: <pid>`

**Steps:**

- [ ] **Step 1:** `tmux-ctl discord bridge stop`, `start`; post or wait for one home-channel message; `stop`, `start`; read the log after the last `connected` line.
- [ ] **Step 2:** run the awake sequence above and read `status`.

```json:metadata
{"files": [], "verifyCommand": "L=~/.local/state/agent-board/discord/agent-board/bridge.log; n=$(grep -n 'connected' $L | tail -1 | cut -d: -f1); tail -n +$n $L | grep -c 'catch-up:'; tail -n +$n $L | grep -c 'catch-up failed'; tmux-ctl awake status | head -3", "acceptanceCriteria": ["after the last connected line, bridge.log has a catch-up line and no catch-up failed line (after a message was seen and a second restart)", "awake off keeps the live lead hold and status lists lead: <pid>"], "modelTier": "standard"}
```
