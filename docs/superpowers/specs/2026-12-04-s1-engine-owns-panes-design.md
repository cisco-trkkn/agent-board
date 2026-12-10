# S1: the engine owns panes, one watchdog

Date: 2026-12-04 · Status: approved by the user, 2026-12-04 · Stage S1 of `docs/superpowers/specs/2026-12-01-agent-board-refactor-program-design.md` (§3 watchdog, §6 S1 row). It replaces the dropped run-watch spec (`2026-12-04-run-watch-bg-windows-design.md`, plan on branch `run-watch-bg-windows` `ac906ed`) and takes its rules in.

## Intent

Today about 12 mechanisms watch for stalls, and about 10 paths restart or hand off a lead. None of them saw an idle lead outside queue mode, a handoff whose relay never ran, a close that did not take effect, or a lead with no transcript (program spec §7, the four failures of 2026-11-24 to 2026-11-30). S1 gives every Claude pane one owner, the engine. The engine starts panes, checks their health, closes them and verifies the close, restarts them, and swaps a heavy one for a fresh one. One watchdog with one rule table decides when to act, in code, with no model call. S1 deletes the mechanisms it replaces in the same merge.

## Goals

1. **Pane lifecycle in the engine.** The engine has the following verbs: start, health, verified close, restart and context swap. Each is reachable as `tmux-ctl engine pane <verb> …`.
   - **Start** launches with a clean environment (S0's launcher rule: no `CLAUDECODE`, `CLAUDE_CODE_*` or `AGENT_BOARD_LEAD` leaks).
   - **Close** asks the agent to exit. It then checks that the process is gone. If the process is still there after 30 s, it retries the close once, then kills by PID (never by pattern). It records the outcome.
   - **Restart** is a verified close followed by a start, with the same window name, worktree and brief, resumed from the session (`--resume`) when one is recorded.
   - **Context swap** (decided with the user, option 2). The engine reads each agent's context size from the status-line tap, or from the transcript through `board/ctxsize.py`.
     - **Soft swap** (over **250K tokens**): the engine waits until the agent is idle at its prompt with no question pending, no permission prompt and no live teammate turn. It then types one line asking the agent to write its handoff note (the `agent-board:handoff` skill's doc). It waits for the doc, verifies the close, and starts a fresh agent in the same window, branch and worktree from that doc.
     - **Hard swap** (over **350K tokens**): the same steps at the next idle moment, whether or not a question is pending.
     - The thread or lead window sees one "refreshed" line. The 300K warning of `context-size-guard.sh` stays as the agent's own warning.
2. **One watchdog, one rule table** (decided with the user: the table below as proposed). The watchdog runs on every engine tick, for every project and always, not only in queue mode. It reads the pane snapshot (goal 3), process state, timers and queue state. Each rule has one fixed action, and every firing is one feed row with the rule number.

   | # | Condition | Timer | Action |
   |---|---|---|---|
   | 1 | an agent idle at its prompt with work pending (open tasks, a queued `your turn`) and **no live teammates** (an agent with live teammates is not idle) | 15 min | one nudge line in its pane; still idle 15 min later: ask the user once |
   | 2 | a teammate at its prompt with its task in progress | 30 min | nudge its lead (or thinker) with the teammate's name and its last report line |
   | 3 | a spinner running with a flat output-token count. The count comes from the status-line tap (`context_window.total_output_tokens`), not the spinner text, so a long label cannot hide it. No source: "unknown", never counted as flat | 15 min warn, 30 min one Escape, 60 min ask the user | as today's stall watch (`run-caps.json` `stall` keys keep their values) |
   | 4 | a run past its cap (`run-caps.json`) whose CPU time has not risen with the same PID set on 2 snapshots spanning ≥ 2 min. Applies in a `✦` pane **and** in a `<project>-bg` window or lane. Candidates are only runs with a run record; the pane's root process is never a run | cap + 2 snapshots / 2 min | TERM the run and its descendants by PID; 10 s later KILL any still in the current sample with the same command. Tell the caller: a lane `<win>·<name>` tells `<name>` in its own pane, a shared `tests`/`shell` window tells the project lead, and a `✦` pane tells its own agent. The caller's `tmux-ctl run` returns the run's exit status |
   | 5 | a window still held by an agent whose job or thread finished, or a close that did not take effect | 30 s after the close | retry the close once, then kill by PID |
   | 6 | an agent with no transcript file | 60 s after start | restart once; still none: ask the user |
   | 7 | a red CI run on a PR the engine opened or tracks | at once | post once in the spec's or idea's thread with the failed job names |
   | 8 | a queued item or thread with no progress row | 60 min | ask the user once |

   - "Ask the user once" means one entry in the engine's existing question path (the `[Engine] awaiting you` park and Discord card), deduplicated per rule, pane and condition. It is not re-sent until the condition clears and comes back.
   - Every timer lives in one place, a `watchdog` section of `docs/superpowers/run-caps.json` (renaming that file is left to the builder), with these values as defaults.
   - While a project shows a usage-limit hold, rules 1–3 and the Escape are held, as today (D9).
3. **One pane snapshot.** `tmux-ctl panes --json` prints every Claude pane of the project. Each pane has:
   - its pane id, window, role (lead, teammate, job, thinker), session id and transcript path;
   - its state from `board/paneclass.py` (prompt, spinner, permission prompt, question, gone) and since when;
   - its output-token count and context size from the status-line tap;
   - its live teammates;
   - its process tree, as PIDs with CPU time and command.

   The engine reads only this snapshot. The screen-reading code stays in Python, where it is tested (approach A).
4. **Runs have records and redacted text** (from the run-watch spec).
   - `tmux-ctl send` writes a run record, as `run` does, so rule 4 sees `send`-started runs.
   - Command text written anywhere (run records, feed rows, `kills.jsonl`, reports, Discord) is redacted before any length cut. That means values of `KEY=…`, `--token`, `--password` and `--secret`-style arguments, and anything matching `ghp_…`, `github_pat_…`, `AKIA…`, `sk-ant-…`, `xox[bp]-…` or a Discord bot token shape, all become `***`.
5. **Deletes, in the same merge** (program spec §6 S1 row). Each item goes once its replacement above is tested:
   - `board/relay.py` and `tmux-ctl relay`. Until S3 deletes the handoff skill, `tmux-ctl relay <doc>` stays as a one-line alias for `engine pane swap --doc <doc>` on the caller's own pane.
   - `tmux-ctl lead-restart` (→ `engine pane restart`).
   - The desk lifecycle and `lead_tmux.js` (`engine/lib/desk/lifecycle.js`, `engine/lib/desk/lead_tmux.js`).
   - The night, run and stall watches (`board/watch.py`).
   - The notifier's idle alerts (`board/notify.py` events for lead idle and teammate silent/gone).
   - The discord-watch job (`tools/discord_watch.py` and its launchd entry).
   - The whole overseer: `bin/claude-overseer`, `bin/tmux-overseer`, `claude/overseer.md`, `claude/overseer-settings.json`, overseer ensure, and `tmux-ctl overview`'s overseer-only parts (Decision 12).
   - `board/lead_state.py`, and the bridge's `lib/liveness.js` where only these watchers use them.
   - The Linux-only branches in files S1 touches (Decision 11).
   - The tests of everything deleted (`test_relay.py`, `test_overseer.py`, the `test_watch*`, `test_*stall*`, `test_notify_watch.py`, `test_overview_*` files, the discord-watch and relay fixtures, and the desk lifecycle tests).
   - The orchestrator rules that describe the deleted parts: the `[Watch]` lines, `relay`, `lead-restart`, and the overseer. Each becomes one line saying "the engine's watchdog does this", or is removed. Rule pins that test that wording change in the same merge (§7).

## Non-goals

- Thinking threads, `think`/`park`/`resume`, and engine-run swaps of thinkers (S3). S1's swap serves today's leads and teammates.
- The single question table and approvals as buttons (S4). S1 uses the existing `awaiting you` path.
- New cap values, and any change to the stall thresholds beyond moving them.
- Watching processes outside agent-board's tmux server.

## Anti-goals

- Killing anything the user typed into a window themselves: only runs with a record are candidates, and a pane's root process never is.
- Writing an unredacted command line anywhere new.
- A watchdog that calls a model, or acts in more than one place. If code outside the engine still nudges, kills or restarts a pane after S1, S1 has failed.
- A swap that loses work: never swap while a permission prompt is open or before the handoff doc exists on disk. A soft swap never interrupts a question to the user.
- Deleting a mechanism before its replacement is merged and tested.

## Constraints

- The engine stays deterministic. Rules are data plus small functions, and table tests cover every rule's fire and no-fire edges.
- Real-state tests run on a scratch tmux server (`-f /dev/null`, short `TMUX_TMPDIR`, `TMUX`, `TMUX_DASH_TMUX_ARGS` and `TMUX_PANE` unset). Each of the four §7 regression scenarios is replayed and must be caught:
  - a handoff with no relay (now: a swap whose doc never appears → rule 1 or 8);
  - an engine command in a chain;
  - a lead that keeps working after its wrap-up, plus a close that did not take effect (rule 5);
  - a lead with no transcript (rule 6).
- One real hung process in a bg lane: killed after its cap, the caller's `tmux-ctl run` returns, the lane owner is told. A run with no record is left alone.
- Redaction has table tests over the secret shapes in goal 4 and at least one string that must not be redacted.
- Context size: one real check against a live status-line tap file, captured in the plan.
- Track T's test rules apply to new tests: one real run per external boundary per module, canned output elsewhere, no fixed sleeps.
- `.github/workflows/test.yml` runs no engine node tests, so the plan's Verify lines run them locally.
- interiors smoke test after merge: start a lead, run one engine command, close it cleanly, and see the close verified in the feed.

## Approaches

- **A. The engine decides, and the board's pane reader stays (chosen by the user).** `tmux-ctl panes --json` exposes `paneclass.py`'s tested state reading. The engine holds the table, timers and actions. There is one owner, and the fragile screen-reading code is reused.
- **B. Rewrite the pane reader in node.** It removes Python from the loop, but rewrites the spinner and prompt detection that took several fixes to get right. Rejected: risk for little gain.
- **C. Grow `board/watch.py` into the watchdog.** It is the smallest change, but it keeps a second owner of panes, which is what the program removes. Rejected.
- **Split S1 into S1a (pane life) and S1b (watchdog)?** The user decided: **one spec, one merge**.

## Decided with the user

- Rule table as above (2026-12-04).
- Context swap at 250K tokens at a natural break, and at the next idle moment regardless past 350K (2026-12-04).
- Approach A, S1 not split (2026-12-04).
- Bg-window runs are killed and their callers told, not only alerted (run-watch spec, 2026-12-04).

## Settled after the builder check (lead's calls unless marked)

1. **Always-on engine.** Program spec §1 already says "deterministic, always on". One engine process per project, as today.
   - The dev session's start (and the restore job) runs `tmux-ctl engine start`.
   - The loop no longer exits when the queue is empty: it keeps ticking the watchdog. `queue finished` is still printed once per queue.
   - A launchd keep-alive per project restarts it if it dies.
   - `engine start` on a running engine stays exit 4 ("already running"), so the existing orchestrator rules hold.
   - The watchdog's own heartbeat is a feed row each tick, and the board's status shows its age (replaces `watch/heartbeat`).
2. **Start or adopt.**
   - The engine starts leads (`claude-orchestrator` and the dev layout call `engine pane start --role lead`), workers (`tmux-ctl agent` calls it) and its own jobs.
   - Teammates are adopted: Claude Code's Agent tool starts them. The engine learns them from the agent-status records (`paneclass.mod_records()`).
   - Every pane gets a row in a pane table in the engine db: window, role, worktree, brief path, session id, owner lead.
3. **Teammates.** The engine cannot create a team member. For a teammate over the swap threshold, or one rule 5 or 6 would restart, the engine types one line to its lead: `[Engine] swap teammate <name> (<reason>)`. The lead runs `agent-board:handoff teammate <name>`. The engine still kills a teammate pane by PID when rule 5 says so.
4. **Jobs keep their deadlines.** Engine jobs keep `core.js`'s attempt deadlines (`HEARTBEAT_S`, `NO_PROGRESS_S`, `NUDGE_GRACE_S`, `TOOL_LIMIT_S`, `NEEDS_YOU_PARK_S`). Rules 1, 2, 3 and 6 skip panes with role `job`. Rules 4 and 5 apply to every role. This is one actor per concern, not two.
5. **Asking about a pane with no spec.**
   - A watchdog wait is keyed on `(rule, pane)` in a small `watch_waits` table. It posts the same Discord card shape as a park, with the options each rule lists:
     - rule 1: nudge again / close / leave;
     - rule 3: Escape again / close / leave;
     - rule 6: restart / close / leave;
     - rule 8: show status / drop the item / leave.
   - It is answered with `tmux-ctl engine signal pane:<id> <option>`.
   - On a pane whose spec already has an open park, the watchdog question is dropped: the park already asks the user.
   - Kept small on purpose: S4's question table replaces it.
6. **Hard swap.**
   - The engine never types into a dialog: a pane in state `question` or permission prompt is never swapped, at either threshold.
   - "Question pending" in goal 1 means the agent asked the user in plain text and is waiting at its prompt. A soft swap waits for the answer; a hard swap goes ahead.
   - The handoff doc carries the open question, and the fresh agent asks it again first.
   - Past 350K with a dialog open for 15 min, rule 1's ask fires instead.
   - The engine's line is `[Engine] context swap: run agent-board:handoff (engine swap, no confirm)`. The handoff skill gets a small edit: on that line it skips its "Switch now?" question. That edit is in scope; only the relay alias avoids a second edit.
7. **Duties of the deleted watchers (user, 2026-12-04).**
   - **Kept, as rule 9:** a lead whose project has a Discord channel configured but whose Discord MCP server is disconnected gets `/mcp` reconnect typed at its idle prompt. Still disconnected after 2 min, or a lead with no channel: restart it (goal 1). This replaces `tools/discord_watch.py`.
   - **Kept, as rule 10, queue mode only:** a dropped keep-awake hold is re-taken (`tmux-ctl awake on --queue --lid`), and the outcome is a feed row.
   - **Kept, inside rule 2:** a teammate whose window is gone, or whose pane is dead, while its task is in progress nudges its lead at once with the teammate's name.
   - **Dropped:** the weekly usage-pace alert. The status line already shows 7-day usage.
   - **Dropped:** the overseer's `tmux-ctl overview` digest (Decision 12). Overview parts the board itself uses stay.
8. **Rule 7** is a feed row plus one thread or channel post, beside today's `ci_fix` jobs, not instead of them. "Tracks" means only PRs the engine opened. There is no new poller; the post fires from the existing `ci_red` event.
9. **The chained-command scenario.** The failure replayed: a lead runs `tmux-ctl engine done … && <more>`, the engine's next `[Engine] your turn` lands while the lead is busy, and the lead idles afterwards with the turn unclaimed. The pass condition: rule 1 nudges that lead within its timer, with the unclaimed turn named in the nudge line.
10. **Rule 8's progress row** is any feed row for that item except watchdog rows. Items `awaiting_you` or under a usage-limit hold are not stalled. "Thread" means nothing in S1: the word is removed from rule 8 until S3.

## Left to the builder (lead's calls, marked)

- *Lead's call:* the `relay` alias until S3. It keeps the handoff skill working without editing it twice.
- *Lead's call:* timers live in `run-caps.json` under `watchdog`. That is one file the user already edits for caps.
- How a run record maps to its process tree in a bg pane.
- The exact secret patterns beyond the shapes named.
- The engine tick interval (at most 30 s, so rule 5's 30 s means something), and how the snapshot is cached between ticks.
- Which `board/server.py` and overview wiring goes with the watch, and what the board UI shows instead (the feed's watchdog rows).
- Task split and order. Deletes go last, after their replacements' tests are green.

## Added 2026-12-10 (user): an approval hold keeps the turn

**Why.** A worker whose tool call hits a hold parks its spec at once: the engine closes the worker's window and dispatches the next runnable spec. The answer usually lands within seconds (2026-12-10: s1's fix12 was held on an `rm -rf $D`, discord-noise got the turn, s1's approve landed right after and was stored until s1's next turn). Every hold then costs two cold worker starts and the held worker's context. The user: "s1 should not rapidly switch to new specs just because it needs approval for a task. This is incredibly inefficient."

**Decided with the user.** Approach A, 10 minutes:
- A hold (an approval of one tool call) keeps the spec's turn for 600 s, the same grace `NEEDS_YOU_PARK_S` already gives a worker waiting on the user. In that time the engine dispatches no other spec, and the held worker stays live in its window at the held call.
- An answer inside the 600 s applies at once: approve lets the call run and the worker carries on in place; deny / fail act as today. No window is closed, no fresh worker starts.
- No answer by 600 s: the spec parks and hands over the turn exactly as today (the answer is then held until its turn).
- Questions, failures and every other park keep handing over at once. Only hold parks get the grace.

**Approaches considered.** A (chosen): keep the turn for a fixed time; bounded, so an asleep user stalls the queue by at most 10 min per hold. B: keep the turn until answered; rejected, the queue stalls all night on one hold. C: hand over but keep the held window warm; rejected, it still switches, which is the cost the user objects to.

**Constraints.** Builds on engine-keeps-going (held answers stored with their wait id, idle instead of exit, `[Engine] answered:` line); that branch merges to main first, so this task merges `main` into `s1-engine-owns-panes` before it starts if it has not been already. The grace is a `core.js` constant beside `NEEDS_YOU_PARK_S` (an `engine.json` override is the builder's call). The desk card and `[Engine] awaiting you:` line still go out at hold time so the user can answer within the 600 s.

**Left to the builder.** The event names for "hold kept the turn" and "grace expired, handed over"; how the grace timer is stored (a `timers` row like the existing deadlines is the expected shape).

## Added 2026-12-10 (user): the engine honours leadOnly tasks

**Why.** The engine runs a plan's tasks in array order and ignores `leadOnly` in their metadata. S1's plan ended with two lead tasks for after the merge, so they would have run as ordinary jobs before it, one of them on the live launchd install. The user: "make the engine honour leadOnly tasks".

**Behaviour.**
- The engine starts no job for a task whose metadata has `"leadOnly": true`, wherever it sits in the plan, and records one event per skipped task.
- After the spec's integration finishes (merged, MR opened or kept: any integration outcome other than a failure), the engine sends the lead one line, `[Engine] lead tasks: <spec>: Task <n>, Task <m>`, with the task numbers in plan order. The morning report lists them under that spec as lead tasks to run, with their subjects.
- The spec's outcome is unchanged: the engine does not wait for them. A spec with no lead-only task sends no line, and a failed spec sends none.

**Approaches considered.** A (chosen): skip them and hand them over after integration. B: hold the spec open until the lead reports each lead task done; rejected, it is heavier, and S1's own lead tasks are post-merge anyway.

**When it goes live.** Only when S1 merges. The live engine that runs S1 still ignores `leadOnly`, so S1's own two lead tasks are not in its plan: they are the checklist below.

### Post-merge checklist (lead)

The lead runs both after S1 merges to `main`, in this order. They were Tasks 46 and 47 of S1's plan.

#### Post-merge (lead only): live launchd and engine restart

**Goal:** After the merge to `main`, the live machine runs the new engine per project under its keep-alive, and the legacy discord-watch job is gone.

**Acceptance Criteria:**
- [ ] `tmux-ctl discord uninstall-watch` ran; `launchctl print gui/$(id -u)/com.user.agent-board-discord-watch` fails and the plist is gone.
- [ ] Each running engine was restarted (kill -TERM the PID in `~/.local/state/agent-board/engine/<project>.lock`, then `env -u AGENT_BOARD_LEAD tmux-ctl engine start --session <s>`), and `tmux-ctl engine keepalive install --project <p>` ran for each open project; `tmux-ctl engine keepalive status --project <p>` prints `loaded`.
- [ ] Real state: within 60 s, the live feed shows a `watchdog_beat` line per project and the board status shows `watchdog_age_s` under 60.

**Verify:** `tmux-ctl engine keepalive status --project agent-board` → `loaded`

#### Interiors smoke test after merge (lead only)

**Goal:** In the `interiors` project, start a lead through the engine, run one engine command, close it cleanly, and see the close verified in the feed.

> **USER-ORDERED GATE — NON-SKIPPABLE.** This task was requested by the user in the current conversation. It MUST NOT be closed by walking around it, by declaring it "verified inline", or by substituting a cheaper check. Close only after every item in `acceptanceCriteria` has been re-validated independently, with output captured.

**Acceptance Criteria:**
- [ ] `tmux-ctl engine pane start --role lead --session interiors --window claude` prints `started <pane> in claude`, and `tmux-ctl engine pane health <pane>` shows role `lead` with a `session_id` within 60 s.
- [ ] One engine command run in that lead (`tmux-ctl engine status`) completes; its output is captured.
- [ ] `tmux-ctl engine pane close <pane>` prints outcome `exited`, and `tmux-ctl engine events --project interiors | grep pane_close` shows that pane with `verified: true`.
- [ ] Captured output for all three is pasted into the run's report.

**Verify:** `tmux-ctl engine events --project interiors | grep pane_close` → a line naming the pane with `"verified":true`
