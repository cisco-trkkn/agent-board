# S1 part a: Task 13 fixes and the watchdog rules Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the three Important findings of the S1 Task 13 review, then add the watchdog's ten rules (parent plan Tasks 14–23) on the watchdog core already on branch `s1-engine-owns-panes`.

**Architecture:** Rules are pure `{ n, check(snap, mem, now, caps, ctx) -> Action[] }` objects, one file each under `engine/lib/engine/watchdog/`, listed in `watchdog/rules.js`, which the core's watchdog context passes as `rules`. The runner (`watchdog/index.js`), executor (`act.js`) and ask path (`waits.js`) exist; they change only in Task 1 (stale answers) and Task 8 (the kill log). The Python snapshot (`board/panes.py`) gains the fields the rules read (Task 4).

**Tech Stack:** node ≥ 22.13 (`node:test`, `node:sqlite`), Python 3 stdlib (unittest), zsh e2e on a scratch tmux server (`tools/tests/lib.zsh`).

**Spec:** `docs/superpowers/specs/2026-12-11-s1-a-watchdog-rules-design.md` (carries out the parent spec `docs/superpowers/specs/2026-12-04-s1-engine-owns-panes-design.md`, unchanged; parent plan `docs/superpowers/plans/2026-12-04-s1-engine-owns-panes.md`, whose Global Constraints still bind: snapshot contract, exact texts, timers, roles, kills by PID, redaction).

```json:manifest
{"spec": "docs/superpowers/specs/2026-12-11-s1-a-watchdog-rules-design.md", "base": "e4fe4227e5df56bdc21d18d8e0071aac46b2a026",
 "refreshed_from": {"base": "20a4ef18f912a1b4e6d60af6cadc9e8fd4888db9", "stale_paths": ["board/overview.py", "board/panes.py", "board/tests/test_panes.py", "docs/superpowers/plans/2026-12-04-s1-engine-owns-panes.md", "engine/lib/engine/core.js", "engine/lib/engine/panes.js", "engine/lib/engine/panetable.js", "engine/lib/engine/queue_report.js", "engine/lib/engine/redact.js", "engine/lib/engine/snapshot.js", "engine/lib/engine/watch_caps.js", "engine/lib/engine/watchdog/act.js", "engine/lib/engine/watchdog/index.js", "engine/lib/engine/watchdog/waits.js", "engine/test/engine_queue_report.test.js", "engine/test/watchdog_core.test.js"]},
 "depends_on": [],
 "writes": [
  {"path": "engine/lib/engine/watchdog/index.js", "mode": "modify"}, {"path": "engine/lib/engine/watchdog/waits.js", "mode": "modify"},
  {"path": "engine/lib/engine/watchdog/act.js", "mode": "modify"}, {"path": "engine/test/watchdog_core.test.js", "mode": "modify"},
  {"path": "engine/lib/engine/queue_report.js", "mode": "modify"}, {"path": "engine/test/engine_queue_report.test.js", "mode": "modify"},
  {"path": "tools/tests/test_watchdog_real_tick.zsh", "mode": "create"},
  {"path": "engine/test/fixtures/watchdog/scratch-snapshot.json", "mode": "create"}, {"path": "engine/test/fixtures/watchdog/README.md", "mode": "create"},
  {"path": "board/panes.py", "mode": "modify"}, {"path": "board/tests/test_panes.py", "mode": "modify"},
  {"path": "engine/lib/engine/watchdog/rules.js", "mode": "create"}, {"path": "engine/lib/engine/core.js", "mode": "modify"},
  {"path": "engine/test/watchdog_helpers.js", "mode": "create"},
  {"path": "engine/lib/engine/watchdog/rule1.js", "mode": "create"}, {"path": "engine/test/watchdog_rule1.test.js", "mode": "create"},
  {"path": "engine/lib/engine/watchdog/rule2.js", "mode": "create"}, {"path": "engine/test/watchdog_rule2.test.js", "mode": "create"},
  {"path": "engine/lib/engine/watchdog/rule3.js", "mode": "create"}, {"path": "engine/test/watchdog_rule3.test.js", "mode": "create"},
  {"path": "engine/lib/engine/watchdog/rule4.js", "mode": "create"}, {"path": "engine/test/watchdog_rule4.test.js", "mode": "create"},
  {"path": "engine/lib/engine/watchdog/rule5.js", "mode": "create"}, {"path": "engine/test/watchdog_rule5.test.js", "mode": "create"},
  {"path": "engine/lib/engine/watchdog/rule6.js", "mode": "create"}, {"path": "engine/test/watchdog_rule6.test.js", "mode": "create"},
  {"path": "engine/lib/engine/watchdog/rule7.js", "mode": "create"}, {"path": "engine/test/watchdog_rule7.test.js", "mode": "create"},
  {"path": "engine/lib/engine/watchdog/rule8.js", "mode": "create"}, {"path": "engine/test/watchdog_rule8.test.js", "mode": "create"},
  {"path": "engine/lib/engine/watchdog/rule9.js", "mode": "create"}, {"path": "engine/test/watchdog_rule9.test.js", "mode": "create"},
  {"path": "engine/lib/engine/watchdog/rule10.js", "mode": "create"}, {"path": "engine/test/watchdog_rule10.test.js", "mode": "create"}],
 "reads": ["engine/lib/engine/panes.js", "engine/lib/engine/panetable.js", "engine/lib/engine/snapshot.js", "engine/lib/engine/queue.js",
  "engine/lib/engine/integrate.js", "engine/lib/engine/redact.js", "engine/lib/engine/paths.js", "engine/lib/engine/watch_caps.js",
  "engine/test/engine_helpers.js", "engine/test/engine_integrate.test.js", "board/planview.py", "board/overview.py",
  "tools/discord_watch.py", "tools/lib/discord.zsh", "tools/tests/lib.zsh", "tools/tests/fixtures/fake_claude_tui.zsh",
  "docs/superpowers/plans/2026-12-04-s1-engine-owns-panes.md"],
 "produces": ["watchdog rules 1-10", "watchdog/rules.js", "snapshot open_tasks|task_in_progress|last_report|awake_live|discord_token|discord_held", "watch_ask state"],
 "consumes": ["tmux-ctl panes --json", "watch_waits table", "watch_timers table", "panes table", "integrated ci_red event", "queue.drop", "queue.unfinished"],
 "tests": ["engine/test/watchdog_core.test.js", "engine/test/engine_queue_report.test.js", "tools/tests/test_watchdog_real_tick.zsh",
  "board/tests/test_panes.py", "engine/test/watchdog_rule1.test.js", "engine/test/watchdog_rule2.test.js", "engine/test/watchdog_rule3.test.js",
  "engine/test/watchdog_rule4.test.js", "engine/test/watchdog_rule5.test.js", "engine/test/watchdog_rule6.test.js",
  "engine/test/watchdog_rule7.test.js", "engine/test/watchdog_rule8.test.js", "engine/test/watchdog_rule9.test.js",
  "engine/test/watchdog_rule10.test.js"]}
```

**Refresh (2026-12-11, job `s1-a-watchdog-rules:refresh:1`):** `tmux-ctl registry stale` listed the 16 paths in `refreshed_from`. No task changed.
- The manifest's `base` is a commit of this branch, not of `main`: the plan builds on the parent plan's Tasks 1 to 13, which are on the branch and not yet on `main`. All 16 paths differ from `main` (`675ecc06`) only by that branch work.
- `main` changed 31 files since the commit this branch last merged (`94bd3994`). None is in this manifest's `writes` or `reads`, and no `create` path exists on `main`.
- `base` moves to `e4fe4227`, the branch head the tasks start from (the old base plus plan and spec documents only). `registry stale` keeps printing `stale` for this plan until the branch merges; that is expected and needs no second refresh.

**Post-merge checklist (lead only, not engine tasks):** none for this part. The engine restart after S1 merges and the live launchd steps are part c's (parent spec "Post-merge checklist (lead)").

## Global Constraints

- The parent plan's Global Constraints apply unchanged: the snapshot contract, the exact typed and posted texts, the timers in `run-caps.json` `watchdog` (read as `caps.<key>`, never a literal), roles (rules 1, 2, 3, 6 skip `job`; 4 and 5 apply to every role), kills by PID only, redaction before any cut, "ask the user once", and no live tmux server, engine, daemon or `~/Library/LaunchAgents` touched.
- **Rule contract** (every rule task):
  - `check` is pure. It reads only `snap`, `mem`, `now`, `caps` and `ctx.db` (read-only), and returns actions `{subject, cond, kind, target, text, options?, reason?, signal?, log?}`. Act kinds are in `act.KINDS`.
  - **Stretch**: a condition's stretch starts at the snapshot row's `since` (or at the event or row time a rule names). The rule keeps it in its timer as `data.since`. A different `since` is a new stretch: the stage goes back to 0 and the old wait is cleared (`mem.clear`).
  - **Stage**: each firing advances the timer's `stage`, so one firing happens per stage per stretch. Two ticks past a timer give one action.
  - **Clearing**: on every tick the rule walks `mem.list()`. For each of its subjects whose condition is over, or whose pane is not in `snap.panes` (or is `gone`, for rules that need a live pane), it calls `mem.clear(subject, cond)`. This happens on every tick, not only for subjects it has a timer for, so a vanished pane's wait does not cover a new agent on a reused pane id (Task 13 review, Minor 3).
- **`<n> min`** in every text is `Math.floor(seconds / 60)`.
- **Engine tests** run one file per `node --test` call, with `TMUX`, `TMUX_PANE` and `TMUX_DASH_TMUX_ARGS` unset (`env -u …`) and `--test-reporter=tap`. Pass = `# fail 0`.
- Rule tests drive real ticks: `watchdog.tick` with `ctx.rules = [ruleN]` on a scratch engine db, with recording seams (`engine/test/watchdog_helpers.js`, Task 5). They assert on `watchdog` events, typed keys, kills and `watch_waits` rows, not on a mocked executor.
- Commits are conventional with a scope (`fix(engine): …`, `feat(engine): …`, `feat(board): …`). Stage by path, and end with the attribution trailer your harness specifies.
- The executor is unattended: no task needs a human, live launchd, live `~/.local/state`, or another project. `engine/lib/engine/hold.js` and `claude/worker.md` are not touched.

**User decisions (already made):** the parent plan's list. In particular: the rule table as in the parent spec; rule 7 beside `ci_fix`; the chained-command pass condition is rule 1's nudge naming the unclaimed turn; rule 8's progress is any non-watchdog row; rules 9 and 10 are kept (10 in queue mode only).

**Planner assumptions (sent to the lead with the report):**
- B1: Rule 1's "unclaimed `your turn`" for a lead is a spec with `runner='lead'` and `state='running'` (the core emits `lead_turn` and sets `running`; `engine done` ends it). The `<spec>` named is that spec's id.
- B2: Open tasks come from the lead's live task list (`planview.live_tasks`), with status `pending` or `in_progress`. A teammate's count is the tasks it owns. A worker or job has 0 (it has no readable list).
- B3: Rule 9's no-channel restart keeps `discord_watch.py`'s conditions: the project has a bot token, nobody holds the bot, and the lead is idle at its prompt on 2 consecutive ticks. Its 15-min `RESTART_EVERY` becomes "once per stretch", so no new timer key is added. Its 45 s start grace becomes `r9_mcp_s` measured from the pane table's `started_at`.
- B4: Rule 7 reads `integrated` events with `outcome = "ci_red"` (there is no separate `ci_red` event kind). It dedupes on `(url, round)` and keeps a `seq` cursor in its timer.
- B5: An answered pane question is acted on only while the pane is in the state it was asked in (Task 1). This is a guard on the existing "until the condition clears" rule, not a new behaviour.

## Review Focus

1. **An answer given while the engine was down, about an agent that has since gone back to work.** Nothing is typed, closed or restarted. This is pinned by Task 1's two tests: the rule clears the condition on the same tick, and the pane's state changed.
2. **A lead whose teammates are all working, sitting at its prompt with open tasks.** Rule 1 does not fire. Pinned by Task 5's `live teammates → no fire` row.
3. **A run the user typed into `tests` or `shell` with no run record (`candidate: false`), past its cap and flat.** Never killed, and no tell. Pinned by Task 8's `candidate false never` row.
4. **A pane id reused by a new agent after a tmux server restart, while an old wait for that id is still answered.** The rule's clearing pass clears the old wait when the pane left the snapshot, so the new agent is asked afresh. Pinned by Task 5's `pane vanished → wait cleared` row.
5. **The engine restarts mid-stretch.** No second nudge and no second kill: the stage is in `watch_timers`. Pinned by Task 5's `fresh engine object → one nudge` row and Task 8's `restart between TERM and KILL` row.

---

### Task 1: An answer acts only while its condition holds

**Goal:** Fix Task 13 review Important 1. A pending answer is acted on only after this tick's rules have run, and only if no rule cleared its condition on this tick and the pane is still in the state it was asked in.

**Files:**
- Modify: `engine/lib/engine/watchdog/index.js` (the `tick` order; `memFor` exposes the keys it cleared)
- Modify: `engine/lib/engine/watchdog/waits.js` (`ask` stores `state` in `watch_ask`; `asked` returns it)
- Modify: `engine/lib/engine/watchdog/act.js` (`identity` carries `state`; `refusal` checks it)
- Test: `engine/test/watchdog_core.test.js`

**Acceptance Criteria:**
- [ ] `tick` runs the rules first, collecting their actions and buffered mems. It then reads `waits.pending(db)`. An answer whose wait is cleared in the db, or whose `(rule, subject, cond)` a rule `mem.clear`-ed on this tick, is recorded once with `{ok: false, skipped: "the condition cleared before the answer was acted on"}` and finished. Answers still run before the rules' actions in the action order. The blocking-last order is unchanged.
- [ ] A `watch_ask` event about a pane carries `state` (the pane's snapshot state when asked). `waits.asked()` returns `{pid, session_id, state}`.
- [ ] `act.refusal` checks the identity first (unchanged message). For an answer whose `asked.state` is a string and differs from the pane's current state, it then returns `` `${target} was ${asked.state} when asked, now ${row.state}` ``. An ask with no recorded state skips this check.
- [ ] Test `an answer about a condition the rule itself clears on the same tick does nothing`. A rule asks while `pending` is true and calls `mem.clear("%3", "idle")` when it is false, with the pane still at its prompt. Signal `close`, set `pending = false`, tick → `w.keys` is `[]`, there are no `pane_close` events, and the answer events are `[["close", false, "the condition cleared before the answer was acted on"]]`. Mutation: read `waits.pending` before running the rules → `/exit` is typed into `%3`.
- [ ] Test `an answer about a pane whose state changed since the ask does nothing`. `always(1, [ASK])` asks at `prompt`. Signal `close`, set `w.rules = []` and `worker({ state: "spinner" })`, `w.t += 7200`, tick → no keys, no `pane_close`, and `skipped` is `"%3 was prompt when asked, now spinner"`. Mutation: drop the state check in `refusal` → a `pane_close` event.
- [ ] The existing test `the ask records who was asked…` also asserts `state: "prompt"`. All 47 existing tests stay green.

**Verify:** `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_core.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1: Write the two tests** (in the "ask the user once" section, after `an answer whose condition cleared before the engine acted on it does nothing`), using the file's `world`, `tick`, `signal`, `events`, `fired`, `ASK` and `worker`:

```js
test("an answer about a condition the rule itself clears on the same tick does nothing", async (t) => {
  let pending = true;   // the rule's own condition (work pending); the pane stays at its prompt throughout
  const rule = { n: 1, check: (snap, mem) => (pending ? [{ ...ASK }] : (mem.clear("%3", "idle"), [])) };
  const w = world(t, { rules: [rule] });
  await tick(w);
  assert.equal((await signal(["pane:%3", "close"])).rc, 0);
  pending = false;
  await tick(w);
  // mutation: read waits.pending before the rules run -> /exit typed into %3 and a pane_close
  assert.deepEqual(w.keys, []);
  assert.equal(events(w, "pane_close").length, 0);
  assert.deepEqual(fired(w).filter((e) => e.option).map((e) => [e.option, e.ok, e.skipped]), [["close", false, "the condition cleared before the answer was acted on"]]);
});

test("an answer about a pane whose state changed since the ask does nothing", async (t) => {
  const w = world(t, { rules: [always(1, [ASK])] });
  await tick(w);
  assert.equal((await signal(["pane:%3", "close"])).rc, 0);
  w.rules = [];
  w.panes = [lead(), worker({ state: "spinner" })];   // the agent went back to work while no engine ran
  w.t += 7200;
  await tick(w);
  // mutation: drop the state check in act.refusal -> a pane_close
  assert.deepEqual(w.keys, []);
  assert.equal(events(w, "pane_close").length, 0);
  assert.deepEqual(fired(w).filter((e) => e.option).map((e) => [e.option, e.ok, e.skipped]), [["close", false, "%3 was prompt when asked, now spinner"]]);
});
```

- [ ] **Step 2: Run the Verify command.** Expected: 2 failures. The first is a `pane_close` from the stale answer. The second is the same, because nothing yet checks the state.
- [ ] **Step 3: Implement.**
  - `memFor` returns `cleared: () => ops.filter((o) => o.op === "clear").map((o) => keyOf(o.subject, o.cond))`.
  - In `tick`, move the rules loop above the answers loop. Build `clearedNow` as a set of `` `${rule.n}\0${subject}\0${cond}` `` from each mem. In the answers loop, treat `clearedNow.has(...)` like `wait.cleared_at !== null`. Push answer entries to the queue before the rules' actions.
  - `act.identity` adds `state: row.state`. `waits.ask` writes `state` beside `pid` and `session_id`. `waits.asked` returns it. `act.refusal` gets the state check after the identity check.
- [ ] **Step 4: Run the Verify command** → `# fail 0`.
- [ ] **Step 5: Commit:** `git add engine/lib/engine/watchdog/index.js engine/lib/engine/watchdog/waits.js engine/lib/engine/watchdog/act.js engine/test/watchdog_core.test.js` and `git commit -m "fix(engine): a watchdog answer acts only while its condition holds" -- <those paths>`.

```json:metadata
{"files": ["engine/lib/engine/watchdog/index.js", "engine/lib/engine/watchdog/waits.js", "engine/lib/engine/watchdog/act.js", "engine/test/watchdog_core.test.js"], "verifyCommand": "cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_core.test.js", "acceptanceCriteria": ["rules run before pending answers; an answer whose condition a rule cleared this tick is skipped", "watch_ask records the pane state; an answer is refused when the pane's state changed", "two new tests with named mutations; 47 existing tests green"], "modelTier": "standard"}
```

---

### Task 2: The queue report redacts its Outcome line

**Goal:** Fix Task 13 review Important 2. `queue_report.render` prints `- Outcome:` through `redact()`, so a parked spec's held command (`failed — awaiting you: <question>`) and a gate line (`failed — gate <g>: <line>`) never print a secret.

**Files:**
- Modify: `engine/lib/engine/queue_report.js:109`
- Test: `engine/test/engine_queue_report.test.js`

**Acceptance Criteria:**
- [ ] The new test `render: the Outcome line is redacted…` passes, and fails on the current code (the planner ran it: `not ok`, with the raw `Bearer abc.def` and `API_KEY=gate123` in the output).
- [ ] Every other test in the file stays green.

**Verify:** `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/engine_queue_report.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1: Add the test** after the test `render: every command the report prints is redacted…`:

```js
test("render: the Outcome line is redacted: a held command a parked spec's outcome quotes, and a gate's line", (t) => {
  const env = tmpEnv(); t.after(() => env.restore());
  const d = dbm.open("demo");
  dbm.put(d, "specs", { id: "docs/s.md", position: 0, runner: "engine", state: "done", outcome: "failed — awaiting you: Bash: curl -H 'Authorization: Bearer abc.def' https://x", integration: "keep", push: 0, batch: null, created_at: 1, updated_at: 1 });
  dbm.put(d, "specs", { id: "docs/g.md", position: 1, runner: "engine", state: "done", outcome: "failed — gate G1: export API_KEY=gate123 && make", integration: "keep", push: 0, batch: null, created_at: 2, updated_at: 2 });
  for (const id of ["docs/s.md", "docs/g.md"]) dbm.event(d, { spec: id, kind: "spec_added", ts: T_START, queued: true, rows: [] });
  const md = qr.render({ db: d, project: "demo", outputs: {}, now: () => T_START });
  // mutation: print s.outcome as stored -> abc.def and gate123 are in the report
  assert.ok(md.includes("- Outcome: failed — awaiting you: Bash: curl -H 'Authorization: Bearer *** https://x\n"), md);
  assert.ok(md.includes("- Outcome: failed — gate G1: export API_KEY=*** && make\n"), md);
  assert.ok(!md.includes("abc.def") && !md.includes("gate123"), md);
});
```

- [ ] **Step 2: Run the Verify command.** Expected: `# fail 1` (this test).
- [ ] **Step 3: In `render`, change line 109's Outcome item** from `` `- Outcome: ${s.outcome || s.state}` `` to:

```js
`- Outcome: ${redact(s.outcome || s.state)}`
```

- [ ] **Step 4: Run the Verify command** → `# fail 0`.
- [ ] **Step 5: Commit:** `git add engine/lib/engine/queue_report.js engine/test/engine_queue_report.test.js` and `git commit -m "fix(engine): the queue report redacts its Outcome line" -- <those paths>`.

```json:metadata
{"files": ["engine/lib/engine/queue_report.js", "engine/test/engine_queue_report.test.js"], "verifyCommand": "cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/engine_queue_report.test.js", "acceptanceCriteria": ["Outcome line printed through redact()", "new test fails before, passes after; file green"], "modelTier": "mechanical"}
```

---

### Task 3: The watchdog on a real snapshot and real tmux

**Goal:** Fix Task 13 review Important 3. One e2e test runs `tmux-ctl panes --json` and a watchdog tick with its default seams (no `run`, `tmux` or `kill` seam) on a scratch tmux server. A captured snapshot from that server becomes a committed fixture with its origin, and a core test runs on it.

**Files:**
- Create: `tools/tests/test_watchdog_real_tick.zsh`
- Create: `engine/test/fixtures/watchdog/scratch-snapshot.json` (captured, not hand-written)
- Create: `engine/test/fixtures/watchdog/README.md` (origin)
- Modify: `engine/test/watchdog_core.test.js` (one test on the fixture)

**Acceptance Criteria:**
- [ ] The zsh test follows `tools/tests/test_ctl_panes.zsh`: `tt_setup claude "✦ mate" shell` and the fake TUI (`fixtures/fake_claude_tui.zsh` through a `claude` symlink) in `claude` and `✦ mate`. It waits with `tt_wait`, never a fixed sleep. It also sets `export TC_ENGINE_DIR="$TT_DIR/engine"`. Checks:
  - `tmux-ctl panes --json` has two rows, lead and teammate, both `prompt`, carrying every Pane key of the parent plan's snapshot contract.
  - A node driver runs one `watchdog.tick` with ctx `{db: edb.open("tt"), project: "tt", caps: {...DEFAULTS}, rules: [stub], swap: false}` and nothing else, so `snapshot.read` spawns the real `tmux-ctl` and the key seam is the real `tmux`. Its stub rule (n 4) returns two actions: a `type` of `/mcp reconnect plugin:discord:discord` into the lead pane, and a `type` into `%99`. The driver prints the tick result and the `watchdog` events.
  - The tick result is `{"tick":1,"panes":2,"actions":2}`. The lead's event has `ok: true`. The `%99` event has `skipped: "%99 is not in this project's snapshot"`.
  - Within 10 s the lead pane shows `Successfully reconnected` (the fake TUI's answer to that line, so the keys and Enter really arrived).
  - `ALL PASS`.
- [ ] Mutation check, reported by the implementer: change the driver's `type` target to the teammate pane → the `Successfully reconnected` check fails on the lead pane.
- [ ] `scratch-snapshot.json` is the output of `"$C" panes --json | jq .` from that same setup, saved once. Its only edits are path normalisation: `$TT_DIR` → `/tmp/tctest.X` and the checkout path → `/repo`. `README.md` gives the capture command, the date, the tmux and Claude-stub versions (fake TUI; no real Claude), the normalisation, and what the fixture does not cover (no tap, no transcript, no runs).
- [ ] The test `a captured scratch-server snapshot drives a tick` in `watchdog_core.test.js`:
  - Its world's `run` seam returns the fixture's text with `ts` set to `w.t`. Its ctx has `project: "tt"`.
  - A tick adopts both panes into the pane table with roles `lead` and `teammate`.
  - A stub rule's `type` into each fixture pane id reaches the `tmux` seam with that id.
  - Mutation: rename `pane` to `id` in a copy of the fixture → no keys and no adopted rows.

**Verify:** `zsh tools/tests/test_watchdog_real_tick.zsh && cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_core.test.js` → `ALL PASS`, then `# fail 0`

**Steps:**

- [ ] **Step 1: Write the zsh test.** The planner ran this driver on 2026-12-11 against a scratch server (`-L tctest-…`, fake TUI): the result was `{"tick":1,"panes":1,"actions":1}`, and the pane showed `Successfully reconnected`. Query events with a bound parameter (`kind=?`), not a quoted literal. Write the driver to `$TT_DIR/tick.js` with a heredoc and run `node "$TT_DIR/tick.js" "$TT_REPO"`. Its core:

```js
const R = process.argv[2];
const wd = require(R + "/engine/lib/engine/watchdog");
const edb = require(R + "/engine/lib/engine/db");
const caps = require(R + "/engine/lib/engine/watch_caps");
const db = edb.open("tt");
const rule = { n: 4, check: (snap) => [
  ...snap.panes.filter((p) => p.role === "lead").map((p) => ({ subject: p.pane, cond: "probe", kind: "type", target: p.pane, text: "/mcp reconnect plugin:discord:discord" })),
  { subject: "%99", cond: "probe", kind: "type", target: "%99", text: "nothing" }] };
wd.tick({ db, project: "tt", caps: { ...caps.DEFAULTS }, rules: [rule], swap: false }, Date.now() / 1000).then((r) => {
  console.log(JSON.stringify(r));
  for (const e of db.prepare("SELECT detail FROM events WHERE kind=? ORDER BY seq").all("watchdog")) console.log(e.detail);
});
```

- [ ] **Step 2: Run it** with `zsh tools/tests/test_watchdog_real_tick.zsh` → `ALL PASS`. Run the mutation, then revert it.
- [ ] **Step 3: Capture the fixture** with a copy of the setup that prints `"$C" panes --json | jq .`. Normalise the paths, write the fixture and its README.
- [ ] **Step 4: Add the core test** and run the Verify command.
- [ ] **Step 5: Commit** the four paths: `git add …` and then `git commit -m "test(engine): the watchdog on a real scratch-server snapshot" -- <paths>`.

```json:metadata
{"files": ["tools/tests/test_watchdog_real_tick.zsh", "engine/test/fixtures/watchdog/scratch-snapshot.json", "engine/test/fixtures/watchdog/README.md", "engine/test/watchdog_core.test.js"], "verifyCommand": "zsh tools/tests/test_watchdog_real_tick.zsh && cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_core.test.js", "acceptanceCriteria": ["real tmux-ctl panes --json on a scratch server has the contract's keys", "one tick with default seams types into the real pane (Successfully reconnected seen); a pane outside the snapshot is refused", "captured fixture with origin README; a core test ticks on it"], "modelTier": "standard"}
```

---

### Task 4: Snapshot fields the rules read

**Goal:** `board/panes.py` adds per-pane `open_tasks`, `task_in_progress` and `last_report`, and top-level `awake_live`, `discord_token` and `discord_held`. Rules 1, 2, 9 and 10 read these fields; the parent plan's Tasks 14, 15 and 23 said to add them "if absent", and they are absent at base.

**Files:**
- Modify: `board/panes.py` (`snapshot()`)
- Test: `board/tests/test_panes.py`

**Acceptance Criteria:**
- [ ] For each session with a lead row, the tasks are read once: `tasks = planview.live_tasks(Path(home) / ".claude", lead.session_id, lead.pid)`, or `[]` without a session id. Then:
  - lead `open_tasks` = the count with status `pending` or `in_progress`;
  - teammate `open_tasks` = that count restricted to `owner == name`;
  - teammate `task_in_progress` = any `in_progress` task with `owner == name`, gone rows included;
  - every other row has `open_tasks: 0` and `task_in_progress: false`.
- [ ] `last_report` (teammate rows; `null` otherwise or without a transcript) = the last non-empty line of the last main-thread assistant text in its transcript. This is the tail read `last_text_ends_in_question` uses, shared as one helper. The line is passed through `redact()` and then cut to 120 chars.
- [ ] `awake_live` = `overview.awake_live(state_dir)`.
- [ ] `discord_token` = `<TC_STATE or ~/.local/state/agent-board>/discord/<project>/.env` has a `DISCORD_BOT_TOKEN=` line longer than 18 chars. This is `discord_watch.projects_with_token`'s test; the state dir is passed in as a new keyword `discord_dir=None`, whose default resolves as in `discord_watch.state_dir`.
- [ ] `discord_held` = `null` unless `discord_token` is true and some lead row has `mcp_discord == "none"`. Only then is `dc_holder` run (same call as `discord_watch._holder`, through an injectable `holder=None` keyword). A failure reads as `true`, so the engine never restarts on a guess.
- [ ] Tests, each a `test_*` method with a named mutation:
  - `test_open_tasks_and_in_progress`: a lead with tasks `pending` (unowned), `in_progress` (owner `alive`) and `completed` → lead 2. The teammate `alive` has 1 and `task_in_progress` true; the gone teammate `m2` with a `pending` task has `task_in_progress` false. Mutation: count `completed` → 3.
  - `test_last_report_is_redacted_last_line`: the teammate transcript text is `"done\nGITHUB_TOKEN=abc ok"` → `"GITHUB_TOKEN=*** ok"`.
  - `test_awake_live`: the field follows `awake.json` with a live pid.
  - `test_discord_fields`: no token → `discord_token` false and `discord_held` null, and the holder is not called. Token plus a lead with no channel → `holder` called once, `""` → false. A raising holder → true.
- [ ] The existing `test_panes.py` and `test_panes_runs.py` stay green.

**Verify:** `python3 -m unittest board.tests.test_panes board.tests.test_panes_runs` → `OK`

**Steps:**

- [ ] **Step 1:** Write the four tests with `Env`/`FakeTmux`. Task files go to `e.home/.claude/tasks/session-<sid[:8]>/<id>.json` as `{"id", "subject", "status", "owner", "blockedBy": []}`.
- [ ] **Step 2:** Run → 4 failures (`KeyError`).
- [ ] **Step 3:** Implement in `snapshot()` after the rows are built (the teammates pass is where `lead["teammates"]` is set).
- [ ] **Step 4:** Run the Verify command → `OK`.
- [ ] **Step 5: Commit:** `git add board/panes.py board/tests/test_panes.py` and `git commit -m "feat(board): snapshot fields for the watchdog rules" -- <those paths>`.

```json:metadata
{"files": ["board/panes.py", "board/tests/test_panes.py"], "verifyCommand": "python3 -m unittest board.tests.test_panes board.tests.test_panes_runs", "acceptanceCriteria": ["open_tasks and task_in_progress from the lead's live task list", "last_report redacted last line of the teammate transcript", "awake_live, discord_token, discord_held (holder only when needed, failure = held)", "four new tests with mutations; existing panes tests green"], "modelTier": "standard"}
```

---

### Task 5: Rule 1, idle with work pending

**Goal:** (parent Task 14) `watchdog/rule1.js` handles a lead, worker or teammate idle at its prompt with work pending and no live teammates. It sends one nudge after `caps.r1_idle_s` and asks once (`nudge|close|leave`) when the pane is still idle `caps.r1_ask_s` later. This task also creates the rule table and the shared test helpers that later rules use.

**Files:**
- Create: `engine/lib/engine/watchdog/rule1.js`, `engine/lib/engine/watchdog/rules.js` (`module.exports = [require("./rule1")]`; later rules append), `engine/test/watchdog_helpers.js`, `engine/test/watchdog_rule1.test.js`
- Modify: `engine/lib/engine/core.js` (the watchdog ctx gets `rules: require("./watchdog/rules")` before the `...opts.watchdog` spread), `engine/test/watchdog_core.test.js` (requires its helpers from `watchdog_helpers.js`, no test changes)

**Acceptance Criteria:**
- [ ] `watchdog_helpers.js` exports `world`, `engine`, `tick`, `events`, `fired`, `waitRows`, `typed`, `always`, `signal`, `lead`, `worker`, plus a new `teammate(o)` (`%4`, pid 44, window `✦ m1`, name `m1`, role `teammate`). These are moved from `watchdog_core.test.js`, which stays at 50 tests (47, plus 2 from Task 1 and 1 from Task 3), all green.
- [ ] Work pending:
  - for a lead: a spec with `runner='lead'` and `state='running'` (B1), giving `unclaimed your turn for <spec id>`; else `open_tasks > 0`, giving `<k> open tasks`;
  - for a worker or teammate: `open_tasks > 0`;
  - role `job` is skipped.
- [ ] Rows, each a test on real ticks:
  - prompt `since` 15 min ago with a lead-run running spec `docs/x.md` → one `type` into the pane, text `[Engine] idle 15 min with work pending: unclaimed your turn for docs/x.md`;
  - worker prompt 15 min with `open_tasks: 2` → `… : 2 open tasks`;
  - 14 min → none;
  - **live teammates** (`teammates: ["m1"]`) → none (mutation: ignore `teammates` → fires);
  - spinner → none; role `job` → none; no work → none;
  - nudged, then still idle `r1_ask_s` later → one `ask` with options `["nudge","close","leave"]` and question `<name> (<pane>) idle <n> min with work pending: <what>`;
  - the state leaves `prompt` → the timer is dropped and the wait is cleared;
  - **pane vanished** (no longer in `snap.panes`) with an answered wait → the wait is cleared (mutation: clear only subjects with a timer that the snapshot still shows → the wait stays covered).
- [ ] One nudge per stretch: two ticks past the timer give one `type`. A fresh engine object on the same db (helpers' `engine(w)`) gives no second nudge.
- [ ] `core.start` with the watchdog on and no `rules` override runs `rules.js`. A test in `watchdog_rule1.test.js` checks `require("../lib/engine/watchdog/rules").map((r) => r.n)` deep-equals `[1]`. Later rule tasks extend that assertion.

**Verify:** `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_rule1.test.js && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_core.test.js` → `# fail 0` twice

**Steps:**

- [ ] **Step 1:** Move the helpers, then run `watchdog_core.test.js` → green.
- [ ] **Step 2:** Write the row tests, then run → FAIL (no `rule1.js`).
- [ ] **Step 3:** Implement `check` per the rule contract (stretch = `row.since`; stage 0 → 1 nudge, 1 → 2 ask). Create `rules.js` and wire `core.js`.
- [ ] **Step 4:** Run the Verify command.
- [ ] **Step 5: Commit** the six paths: `git commit -m "feat(engine): watchdog rule 1, idle with work pending" -- <paths>`.

```json:metadata
{"files": ["engine/lib/engine/watchdog/rule1.js", "engine/lib/engine/watchdog/rules.js", "engine/lib/engine/core.js", "engine/test/watchdog_helpers.js", "engine/test/watchdog_rule1.test.js", "engine/test/watchdog_core.test.js"], "verifyCommand": "cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_rule1.test.js && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_core.test.js", "acceptanceCriteria": ["nudge text names the unclaimed turn or open task count", "no fire with live teammates, spinner, job role, no work, under timer", "ask nudge|close|leave after the second timer", "one nudge per stretch, also across an engine restart; leaving prompt or vanishing clears", "rules.js wired into core's watchdog ctx; helpers shared"], "oneDeliverable": "the rule table file and helpers are rule 1's wiring and test support", "modelTier": "standard"}
```

---

### Task 6: Rule 2, teammate idle or gone with its task in progress

**Goal:** (parent Task 15) `watchdog/rule2.js` handles a teammate whose task is in progress. At its prompt for `caps.r2_teammate_s`, it nudges its lead with the teammate's name and last report line. If its window is gone (state `gone`), the lead is nudged at once.

**Files:**
- Create: `engine/lib/engine/watchdog/rule2.js`, `engine/test/watchdog_rule2.test.js`
- Modify: `engine/lib/engine/watchdog/rules.js` (append), `engine/test/watchdog_rule1.test.js` (the rules list assertion becomes `[1, 2]`)

**Acceptance Criteria:**
- [ ] Rows:
  - teammate prompt 30 min with `task_in_progress: true` and `last_report: "tests green"` → one `tell_lead`. Its `target` is the pane table `owner` of the teammate (from `snapshot.adopt`), or omitted when there is none. Text: `[Engine] teammate m1 idle 30 min with its task in progress; last report: tests green`. With `last_report: null` the text ends `last report: none`.
  - 29 min → none.
  - `task_in_progress: false` → none. Spinner → none.
  - gone with its task in progress → `[Engine] teammate m1 is gone with its task in progress` on the first tick (mutation: apply the 30-min timer to gone → no fire at 0 s).
  - gone without a task → none. A lead or worker row → never.
- [ ] One nudge per stretch. The clearing pass follows the rule contract.

**Verify:** `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_rule2.test.js && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_rule1.test.js` → `# fail 0` twice

**Steps:**

- [ ] **Step 1–4:** Write the row tests, run → FAIL, implement and append to `rules.js`, run the Verify command.
- [ ] **Step 5: Commit:** `git commit -m "feat(engine): watchdog rule 2, teammate idle or gone" -- <the four paths>`.

```json:metadata
{"files": ["engine/lib/engine/watchdog/rule2.js", "engine/lib/engine/watchdog/rules.js", "engine/test/watchdog_rule2.test.js", "engine/test/watchdog_rule1.test.js"], "verifyCommand": "cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_rule2.test.js && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_rule1.test.js", "acceptanceCriteria": ["30 min idle with task in progress tells the lead with name and last report", "gone with task in progress tells at once", "no fire without task, at spinner, under timer, for lead or worker"], "modelTier": "standard"}
```

---

### Task 7: Rule 3, spinner with flat output tokens

**Goal:** (parent Task 16) `watchdog/rule3.js` handles a spinner whose tap `output_tokens` has not changed. It warns at `caps.r3_warn_s`, sends one Escape at `caps.r3_escape_s`, and asks (`escape|close|leave`) at `caps.r3_ask_s`. An unknown count is never flat.

**Files:**
- Create: `engine/lib/engine/watchdog/rule3.js`, `engine/test/watchdog_rule3.test.js`
- Modify: `engine/lib/engine/watchdog/rules.js`, `engine/test/watchdog_rule1.test.js` (list `[1, 2, 3]`)

**Acceptance Criteria:**
- [ ] The stretch starts at the first tick that saw the current `output_tokens` value in state `spinner` (timer `data: {tokens, since}`). A different value starts a new stretch and clears the wait.
- [ ] Rows:
  - flat 15 min → one warn, text `[Engine] <name> spinner flat 15 min (output tokens unchanged)`. For a teammate or worker it is a `tell_lead`; for a lead it is a `feed`.
  - 30 min → one `escape` to the pane. 60 min → one `ask`.
  - tokens change → reset.
  - `output_tokens: null` or `tokens_src: "unknown"` for 2 h → none (mutation: treat null as a value → fires).
  - role `job` → none. State `prompt` → timer dropped.
  - a row whose cut spinner text would look stuck but whose tokens change never fires: the rule reads no screen text.

**Verify:** `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_rule3.test.js && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_rule1.test.js` → `# fail 0` twice

**Steps:**

- [ ] **Step 1–4:** Row tests, run → FAIL, implement and append, run the Verify command.
- [ ] **Step 5: Commit:** `git commit -m "feat(engine): watchdog rule 3, flat output tokens" -- <the four paths>`.

```json:metadata
{"files": ["engine/lib/engine/watchdog/rule3.js", "engine/lib/engine/watchdog/rules.js", "engine/test/watchdog_rule3.test.js", "engine/test/watchdog_rule1.test.js"], "verifyCommand": "cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_rule3.test.js && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_rule1.test.js", "acceptanceCriteria": ["warn 15, escape 30, ask 60 on flat tap tokens", "changing tokens reset; unknown never flat", "job role and prompt state never fire"], "modelTier": "standard"}
```

---

### Task 8: Rule 4, overdue flat run is killed and its caller told

**Goal:** (parent Task 17) `watchdog/rule4.js` handles a candidate run past its cap whose `cpu_s` has not risen and whose `pids` set is the same on `caps.r4_flat_samples` snapshots spanning ≥ `caps.r4_flat_s`. The run is TERMed, KILLed `caps.r4_kill_grace_s` later if it is still there with the same command, and its caller is told. Each kill is one `kills.jsonl` line.

**Files:**
- Create: `engine/lib/engine/watchdog/rule4.js`, `engine/test/watchdog_rule4.test.js`
- Modify: `engine/lib/engine/watchdog/act.js` (the `kill` kind appends the kill log), `engine/lib/engine/watchdog/rules.js`, `engine/test/watchdog_rule1.test.js` (list `[1, 2, 3, 4]`)

**Acceptance Criteria:**
- [ ] The subject is the run `id`. The stretch is the first sample with the current `pids` set; timer `data: {pids, cpu_s, n, first_at, cmd}`.
- [ ] Rows:
  - `candidate: true`, `elapsed_s > cap_s`, `cpu_s` equal and the same `pids` on 2 snapshots 2 min apart → one `kill` of `pids` with `signal: "SIGTERM"`;
  - 1 snapshot → none; `cpu_s` rose → none; the PID set changed → a new stretch; under the cap → none;
  - `candidate: false` → never, at any age (mutation: drop the candidate check → fires);
  - the pane's root PID is never in a kill (the executor already refuses it; the test asserts it).
- [ ] KILL: at stage 1, once `now - term_at ≥ r4_kill_grace_s`, a `kill` with `signal: "SIGKILL"` goes only to PIDs still in the current run's `pids` whose run `cmd` is unchanged. Nothing is sent when none are left.
- [ ] **Restart between TERM and KILL:** a fresh engine object on the same db sends no second TERM and sends the KILL at the grace.
- [ ] Tell, with `<cmd>` = `redact(run.cmd)` then cut to 80:
  - `tell.to == "agent"` → `type` into `tell.pane`: `[Engine] killed <cmd> after <n> min (cap <m> min) in <window>: report to the lead`;
  - `"lead"` → `tell_lead`: `[Engine] killed <cmd> after <n> min (cap <m> min) in <window>, no progress: check its log.`
- [ ] Kill log: a `kill` action carrying `log: {window, bg_window, cmd, cap_s, elapsed_s}` makes `act.js` append one line to `path.join(paths.stateDir(), "watch", "kills.jsonl")`. The line is `{at: ISO, project, window, bg_window, pid, cmd: redact(cmd), cap_s, elapsed_s}`, one per PID signalled with SIGTERM. This is the shape `queue_report.seenLines` reads; a test renders it through `qr.seenLines` to one line.
- [ ] Every role, including `job`. Not held by `limit_hold`.

**Verify:** `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_rule4.test.js && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_core.test.js && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_rule1.test.js` → `# fail 0` three times

**Steps:**

- [ ] **Step 1–4:** Row tests (the snapshot's `runs` array in the helpers' world), run → FAIL, implement the rule and the kill log, then run the Verify command (`# fail 0` three times). `TC_STATE` is set by `tmpEnv()`, so the log lands in the test's scratch dir.
- [ ] **Step 5: Commit:** `git commit -m "feat(engine): watchdog rule 4, kill overdue flat runs and tell the caller" -- <the five paths>`.

```json:metadata
{"files": ["engine/lib/engine/watchdog/rule4.js", "engine/lib/engine/watchdog/act.js", "engine/lib/engine/watchdog/rules.js", "engine/test/watchdog_rule4.test.js", "engine/test/watchdog_rule1.test.js"], "verifyCommand": "cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_rule4.test.js && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_core.test.js && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_rule1.test.js", "acceptanceCriteria": ["TERM only candidates past cap, flat on 2 snapshots over 2 min, same pids", "KILL only same pid+cmd after grace; restart keeps the stage", "exact tell texts to agent or lead", "kills.jsonl line in the queue report's shape, redacted", "every role, not held by limit hold"], "modelTier": "standard"}
```

---

### Task 9: Rule 5, a close that did not take effect

**Goal:** (parent Task 18) `watchdog/rule5.js` handles a pane still in the snapshot `caps.r5_close_s` after its pane-table `closed_at`, or after its engine job ended. It returns one `close` (the verified close, which retries and then kills by PID).

**Files:**
- Create: `engine/lib/engine/watchdog/rule5.js`, `engine/test/watchdog_rule5.test.js`
- Modify: `engine/lib/engine/watchdog/rules.js`, `engine/test/watchdog_rule1.test.js` (list to 5)

**Acceptance Criteria:**
- [ ] The stretch starts at either of two times:
  - `closed_at` (from `pt.getPane(ctx.db, pane)`);
  - the newest `jobs` row with `pane = <pane>` whose `ended_at` is set and whose `state` is not `running`; the stretch starts at `ended_at`.
  - In both cases the pane must still be in `snap.panes` and not `gone`.
- [ ] Rows:
  - closed 31 s ago and still present → one `close`; 29 s → none; gone → none and the timer is dropped;
  - a finished job's pane present 31 s after `ended_at` → `close`;
  - a teammate → `close`, plus a `tell_lead` of `[Engine] swap teammate <name> (rule 5)` only when `task_in_progress`; else the close only.
- [ ] Every role. Not held by `limit_hold`. One close per stretch (mutation: no stage guard → a close every tick).

**Verify:** `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_rule5.test.js && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_rule1.test.js` → `# fail 0` twice

**Steps:**

- [ ] **Step 1–4:** Row tests (pane rows through `pt.upsertPane`/`pt.markClosed`; job rows through `edb.put(db, "jobs", …)`), run → FAIL, implement and append, run the Verify command.
- [ ] **Step 5: Commit:** `git commit -m "feat(engine): watchdog rule 5, close what did not close" -- <the four paths>`.

```json:metadata
{"files": ["engine/lib/engine/watchdog/rule5.js", "engine/lib/engine/watchdog/rules.js", "engine/test/watchdog_rule5.test.js", "engine/test/watchdog_rule1.test.js"], "verifyCommand": "cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_rule5.test.js && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_rule1.test.js", "acceptanceCriteria": ["close r5_close_s after an ineffective close or a finished job", "none under the timer or when gone", "teammate close plus lead line only with task in progress", "one close per stretch, every role"], "modelTier": "standard"}
```

---

### Task 10: Rule 6, an agent with no transcript

**Goal:** (parent Task 19) `watchdog/rule6.js` handles a lead or worker with no transcript file `caps.r6_transcript_s` after its pane-table `started_at`. It is restarted once. If there is still no transcript `r6_transcript_s` after the restart, the rule asks (`restart|close|leave`). A teammate gets its lead line instead.

**Files:**
- Create: `engine/lib/engine/watchdog/rule6.js`, `engine/test/watchdog_rule6.test.js`
- Modify: `engine/lib/engine/watchdog/rules.js`, `engine/test/watchdog_rule1.test.js` (list to 6)

**Acceptance Criteria:**
- [ ] The stretch starts at the pane table's `started_at`. `snapshot.adopt` sets it at first sight, which covers an adopted lead from before the engine.
- [ ] Rows:
  - `transcript_exists: false` 61 s after `started_at` → one `restart`; 59 s → none;
  - the transcript appears → the timer is dropped;
  - after the restart, still none 61 s later → one `ask` (mutation: no stage → a second restart instead);
  - the restart's new pane id is a new subject (its own `started_at`);
  - role `job` → none;
  - teammate → `restart` with `reason: "rule 6"`, which `panes.restart` turns into `[Engine] swap teammate <name> (rule 6)` to its lead (assert the typed line).
- [ ] When `lastFiring(db, 6, pane)` shows the restart failed (`ok: false`), the next stage is the ask, not a retry.

**Verify:** `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_rule6.test.js && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_rule1.test.js` → `# fail 0` twice

**Steps:**

- [ ] **Step 1–4:** Row tests, run → FAIL, implement and append, run the Verify command.
- [ ] **Step 5: Commit:** `git commit -m "feat(engine): watchdog rule 6, no transcript" -- <the four paths>`.

```json:metadata
{"files": ["engine/lib/engine/watchdog/rule6.js", "engine/lib/engine/watchdog/rules.js", "engine/test/watchdog_rule6.test.js", "engine/test/watchdog_rule1.test.js"], "verifyCommand": "cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_rule6.test.js && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_rule1.test.js", "acceptanceCriteria": ["restart once at r6_transcript_s without transcript", "ask restart|close|leave after the restart fails or still none", "job skipped; teammate gets the lead line", "adopted pane timed from first sighting"], "modelTier": "standard"}
```

---

### Task 11: Rule 7, red CI on an engine PR

**Goal:** (parent Task 20) `watchdog/rule7.js` reads `integrated` events with `outcome = "ci_red"` (B4) after its cursor. It posts once per `(url, round)` with `CI red on <url>: <failed checks, comma-separated>`, beside the existing `ci_fix` job.

**Files:**
- Create: `engine/lib/engine/watchdog/rule7.js`, `engine/test/watchdog_rule7.test.js`
- Modify: `engine/lib/engine/watchdog/rules.js`, `engine/test/watchdog_rule1.test.js` (list to 7)

**Acceptance Criteria:**
- [ ] The cursor is timer `(7, "cursor", "seq")`, `data` = the last seq read. Events are read `ORDER BY seq` with `seq > cursor`. Its first run starts at the db's current max seq, so old history is not posted.
- [ ] The action is `{kind: "post", subject: "pr:<url>", cond: "round-<round>", spec: <event spec>, text}`. The checks come from the event's `checks` (strings).
- [ ] Delivery:
  - the same event read twice (cursor rolled back, or an engine restart) posts once (dedupe timer `(7, "pr:<url>", "round-<n>")`);
  - two `ci_red` events for the same url and round post once; a new round posts again;
  - events inserted out of time order are read in `seq` order.
- [ ] `engine_integrate.test.js` stays green: `ci_fix` creation is untouched.

**Verify:** `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_rule7.test.js && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/engine_integrate.test.js` → `# fail 0` twice

**Steps:**

- [ ] **Step 1–4:** Tests `posts once with failed check names`, `replay posts once`, `same round twice posts once`, `new round posts again` and `starts at the current max seq` (events through `edb.event(db, {kind: "integrated", spec, ts, outcome: "ci_red", url, round, checks, mode: "fix", logs: "x"})`). Run → FAIL, implement and append, run the Verify command.
- [ ] **Step 5: Commit:** `git commit -m "feat(engine): watchdog rule 7, post red CI once" -- <the four paths>`.

```json:metadata
{"files": ["engine/lib/engine/watchdog/rule7.js", "engine/lib/engine/watchdog/rules.js", "engine/test/watchdog_rule7.test.js", "engine/test/watchdog_rule1.test.js", "engine/test/engine_integrate.test.js"], "verifyCommand": "cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_rule7.test.js && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/engine_integrate.test.js", "acceptanceCriteria": ["post once per PR round with failed check names, from integrated ci_red events", "replay, duplicate and out-of-order events post once in seq order; first run skips history", "ci_fix still created"], "modelTier": "standard"}
```

---

### Task 12: Rule 8, a queued item with no progress

**Goal:** (parent Task 21) `watchdog/rule8.js` handles a running spec with no non-watchdog event for `caps.r8_progress_s`. It asks once (`status|drop|leave`) with subject `spec:<id>`.

**Files:**
- Create: `engine/lib/engine/watchdog/rule8.js`, `engine/test/watchdog_rule8.test.js`
- Modify: `engine/lib/engine/watchdog/rules.js`, `engine/test/watchdog_rule1.test.js` (list to 8)

**Acceptance Criteria:**
- [ ] Progress = the newest `events` row for the spec whose kind is not `watchdog`, `watch_ask` or `watch_answer`. The stretch starts at its `ts`.
- [ ] Rows:
  - spec `state='running'`, last progress 61 min ago → one `ask`, question `<spec> has had no progress for <n> min`; 59 min → none;
  - `awaiting_you`, `queued` or `done` → none;
  - `snap.limit_hold`, or a `usage_limit` event with `until > now` → none;
  - a watchdog row in the last hour does not count as progress (mutation: count every kind → no fire);
  - new progress → the wait is cleared.
- [ ] The three answers act through the existing executor (`status` posts `engine status`, `drop` uses `queue.drop`, `leave` does nothing). One test drives each answer through `signal(["pane:spec:<id>", option])` and a tick.

**Verify:** `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_rule8.test.js && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_rule1.test.js` → `# fail 0` twice

**Steps:**

- [ ] **Step 1–4:** Row tests plus the three answers, run → FAIL, implement and append, run the Verify command.
- [ ] **Step 5: Commit:** `git commit -m "feat(engine): watchdog rule 8, queued item with no progress" -- <the four paths>`.

```json:metadata
{"files": ["engine/lib/engine/watchdog/rule8.js", "engine/lib/engine/watchdog/rules.js", "engine/test/watchdog_rule8.test.js", "engine/test/watchdog_rule1.test.js"], "verifyCommand": "cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_rule8.test.js && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_rule1.test.js", "acceptanceCriteria": ["ask after r8_progress_s without a non-watchdog row", "awaiting_you, queued, done, limit hold never fire", "status/drop/leave answers act"], "modelTier": "standard"}
```

---

### Task 13: Rule 9, Discord MCP reconnect

**Goal:** (parent Task 22) `watchdog/rule9.js` handles a lead whose Discord MCP server is disconnected. At its idle prompt it gets one `mcp` reconnect. If it is still disconnected `caps.r9_mcp_s` later, it is restarted. A lead with no channel while the project has a token and nobody holds the bot is restarted (B3). This replaces `tools/discord_watch.py`'s duties; that file is deleted in part c.

**Files:**
- Create: `engine/lib/engine/watchdog/rule9.js`, `engine/test/watchdog_rule9.test.js`
- Modify: `engine/lib/engine/watchdog/rules.js`, `engine/test/watchdog_rule1.test.js` (list to 9)

**Acceptance Criteria:**
- [ ] The key sequence is `act.js`'s `mcp` kind: `MCP_LINE` (`/mcp reconnect plugin:discord:discord`, the `COMMAND` of `discord_watch.py:188`), a 0.3 s settle, then Enter. The test pins the typed keys.
- [ ] Rows (lead rows only; other roles → none):
  - `mcp_discord: "disconnected"` at prompt, pane `started_at` ≥ `r9_mcp_s` ago → one `mcp`;
  - started less than `r9_mcp_s` ago → none;
  - spinner → none until prompt;
  - still disconnected `r9_mcp_s` after the reconnect → one `restart`;
  - `connected` → none, and the timer is dropped;
  - `mcp_discord: "none"` with `snap.discord_token` true and `snap.discord_held === false`, at prompt on 2 consecutive ticks → one `restart`; 1 tick → none;
  - `discord_held` true or null → none; no token → none.
- [ ] One reconnect and one restart per stretch (mutation: no stage → a reconnect every tick).

**Verify:** `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_rule9.test.js && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_rule1.test.js` → `# fail 0` twice

**Steps:**

- [ ] **Step 1–4:** Row tests, run → FAIL, implement and append, run the Verify command.
- [ ] **Step 5: Commit:** `git commit -m "feat(engine): watchdog rule 9, Discord MCP reconnect" -- <the four paths>`.

```json:metadata
{"files": ["engine/lib/engine/watchdog/rule9.js", "engine/lib/engine/watchdog/rules.js", "engine/test/watchdog_rule9.test.js", "engine/test/watchdog_rule1.test.js"], "verifyCommand": "cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_rule9.test.js && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_rule1.test.js", "acceptanceCriteria": ["reconnect keys typed at idle prompt when disconnected, after the start grace", "restart after r9_mcp_s still disconnected", "no-channel restart only with token, unheld bot, idle 2 ticks", "connected and non-lead never fire; one action per stage per stretch"], "modelTier": "standard"}
```

---

### Task 14: Rule 10, the keep-awake hold in queue mode

**Goal:** (parent Task 23) `watchdog/rule10.js`: in queue mode (`queue.unfinished(ctx.db)` non-empty), a dropped keep-awake hold (`snap.awake_live === false`) is re-taken with one `awake` action. The executor runs `tmux-ctl awake on --queue --lid` and writes the outcome as the event's text.

**Files:**
- Create: `engine/lib/engine/watchdog/rule10.js`, `engine/test/watchdog_rule10.test.js`
- Modify: `engine/lib/engine/watchdog/rules.js`, `engine/test/watchdog_rule1.test.js` (list to `[1..10]`)

**Acceptance Criteria:**
- [ ] The subject is `awake`, and the stretch is a run of ticks with the hold dropped.
- [ ] Rows:
  - queue mode with the hold dropped → one `awake` on the second consecutive dropped tick (the first tick is grace, today's `awake_dropped` grace);
  - no queue → none; hold live → none, and the timer is dropped.
- [ ] The executor's `ctl` seam returns exit 0 → event text `awake hold re-taken: <first stdout line>`. It returns exit 1 → `awake hold re-take failed: <first stderr line>`, and one retry on the next tick (read with `lastFiring(db, 10, "awake")`). After that nothing more is sent until the hold changes (mutation: no stage → a re-take every tick).
- [ ] `limit_hold` does not hold rule 10.

**Verify:** `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_rule10.test.js && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_rule1.test.js` → `# fail 0` twice

**Steps:**

- [ ] **Step 1–4:** Row tests (an unfinished queue via `queue.enqueue` or a `specs` row in state `running`; the `ctl` seam on the helpers' engine), run → FAIL, implement and append, run the Verify command.
- [ ] **Step 5: Commit:** `git commit -m "feat(engine): watchdog rule 10, re-take the awake hold" -- <the four paths>`.

```json:metadata
{"files": ["engine/lib/engine/watchdog/rule10.js", "engine/lib/engine/watchdog/rules.js", "engine/test/watchdog_rule10.test.js", "engine/test/watchdog_rule1.test.js"], "verifyCommand": "cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_rule10.test.js && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap test/watchdog_rule1.test.js", "acceptanceCriteria": ["re-take in queue mode after one grace tick, outcome in the event text", "no queue or live hold never fires", "failed re-take retried once, then waits for the hold to change", "rules.js lists rules 1-10"], "modelTier": "standard"}
```
