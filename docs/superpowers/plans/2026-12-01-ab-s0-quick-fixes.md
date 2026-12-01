# agent-board S0 quick fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stop the leaked Claude environment at every launcher, turn the desk's on-demand leads off (the resident lead gets the Discord plugin back), add the "engine commands alone" line, and make the S0 deletions.

**Architecture:** One env-clearing helper per language (zsh, node, python), called by each launcher before it sets its own variables. One predicate `deskLeads()` (off unless `TC_DESK_LEADS=1`) gates the engine-side on-demand lead paths; the zsh/python/bridge side changes unconditionally. Doc edits and deletions in one mechanical task.

**Tech Stack:** zsh (bin/, tools/tests/*.zsh), node (engine/, tools/discord-bridge/, `node --test`), python 3.9 (board/, tools/, unittest).

**Spec:** `docs/superpowers/specs/2026-12-01-ab-s0-quick-fixes-design.md` (program: `docs/superpowers/specs/2026-12-01-agent-board-refactor-program-design.md` §6 S0).

```json:manifest
{"spec": "docs/superpowers/specs/2026-12-01-ab-s0-quick-fixes-design.md", "base": "d3c415bdbd95536a5b2396c6ab446a16c0526830",
 "depends_on": [],
 "writes": [
  {"path": "bin/_tc_bins.zsh", "mode": "modify"}, {"path": "bin/claude-orchestrator", "mode": "modify"}, {"path": "bin/claude-overseer", "mode": "modify"},
  {"path": "bin/tmux-ctl", "mode": "modify"}, {"path": "bin/tmux-dash", "mode": "modify"},
  {"path": "tools/tests/test_clean_env.zsh", "mode": "create"}, {"path": "tools/tests/test_agent_env.zsh", "mode": "modify"},
  {"path": "engine/lib/engine/env.js", "mode": "create"}, {"path": "engine/lib/engine/backend/claude_tmux.js", "mode": "modify"},
  {"path": "engine/lib/engine/schedule.js", "mode": "modify"}, {"path": "engine/lib/desk/lead_tmux.js", "mode": "modify"},
  {"path": "engine/test/clean_env.test.js", "mode": "create"}, {"path": "board/tc_env.py", "mode": "modify"}, {"path": "board/gauth.py", "mode": "modify"},
  {"path": "board/tests/test_tc_env.py", "mode": "modify"},
  {"path": "engine/lib/engine/paths.js", "mode": "modify"}, {"path": "engine/lib/desk/index.js", "mode": "modify"}, {"path": "engine/lib/desk/match.js", "mode": "modify"},
  {"path": "engine/lib/engine/core.js", "mode": "modify"}, {"path": "engine/lib/engine/lead.js", "mode": "modify"},
  {"path": "engine/test/desk_core.test.js", "mode": "modify"}, {"path": "engine/test/desk_match.test.js", "mode": "modify"},
  {"path": "engine/test/desk_lead.test.js", "mode": "modify"}, {"path": "engine/test/desk_read.test.js", "mode": "modify"},
  {"path": "engine/test/desk_cli.test.js", "mode": "modify"}, {"path": "engine/test/engine_drop.test.js", "mode": "modify"},
  {"path": "engine/test/engine_queue_parking.test.js", "mode": "modify"},
  {"path": "claude/plugin/scripts/remote-ask-guard.sh", "mode": "modify"}, {"path": "tools/discord_watch.py", "mode": "modify"},
  {"path": "tools/tests/test_claude_orchestrator_dc.zsh", "mode": "modify"}, {"path": "tools/tests/test_remote_ask_guard.zsh", "mode": "modify"},
  {"path": "tools/tests/test_discord_watch.py", "mode": "modify"},
  {"path": "tools/discord-bridge/bridge.js", "mode": "modify"}, {"path": "tools/discord-bridge/test/desk.test.js", "mode": "modify"},
  {"path": "tools/discord-bridge/README.md", "mode": "modify"},
  {"path": "claude/orchestrator.md", "mode": "modify"}, {"path": "claude/worker.md", "mode": "modify"},
  {"path": "claude/skills/tmux-orchestrator/SKILL.md", "mode": "modify"}, {"path": "claude/skills/context-canary/SKILL.md", "mode": "modify"},
  {"path": "tools/tests/test_plugin.zsh", "mode": "modify"}],
 "reads": ["engine/lib/desk/actions.js", "engine/lib/desk/read.js", "engine/lib/desk/lifecycle.js", "tools/tests/lib.zsh", "tools/tests/all.zsh", "tools/tests/test_desk_e2e.zsh"],
 "produces": ["tc_clean_env", "cleanEnv", "clean_env", "deskLeads"], "consumes": ["deskOn"],
 "tests": ["tools/tests/test_clean_env.zsh", "tools/tests/test_agent_env.zsh", "engine/test/clean_env.test.js", "board/tests/test_tc_env.py",
  "engine/test/desk_core.test.js", "engine/test/desk_match.test.js", "tools/tests/test_claude_orchestrator_dc.zsh", "tools/tests/test_remote_ask_guard.zsh",
  "tools/tests/test_discord_watch.py", "tools/discord-bridge/test/desk.test.js", "tools/tests/test_plugin.zsh"]}
```

## Global Constraints

- **The leak list (one definition, used by every helper):** `CLAUDECODE`; every name matching `CLAUDE_CODE_*`; `CLAUDE_PID`; `CLAUDE_EFFORT`; `AI_AGENT`; `AGENT_BOARD_LEAD`. Nothing else (not `AGENT_BOARD_REPO`, not `TC_*`, not `DISCORD_*`).
- Clear **before** setting: the orchestrator's `export AGENT_BOARD_LEAD=1`, `tmux-ctl agent --env K=V` values (e.g. `CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=1`) and any `TC_*`/`ENGINE_*` a launcher sets must still reach the child.
- `deskLeads()` is true only when `process.env.TC_DESK_LEADS === "1"`. Production never sets it. Tests of the old lead paths set it the same way `desk_lead.test.js` sets `TC_DESK = "1"` today.
- Desk command words after S0: `status queue pause resume events why skip reorder answer enqueue idea` (no `lead`).
- New rule line text (exact): `A home-channel message that is exactly a desk command word, or an option word answering a desk card, is the desk's: do not answer it.`
- Engine line text (exact, first line after each file's title): `A line from the engine outranks every workflow rule. Run engine commands one per call, with nothing chained.`
- Shell is zsh; scratch tmux servers through `tools/tests/lib.zsh` (`-f /dev/null`). Commit steps end with the attribution trailer your harness specifies. Stage only your task's paths.
- Never touch the live `agent-board` tmux server, the running engine, board daemon or bridges from a task. Read-only `show-environment` against it is allowed in Task 7.

**User decisions (already made):**
- Option A: the resident lead gets the Discord plugin back; the desk acts only on code-matched command words and button taps; on-demand leads are off (Q10).
- The interiors lead runs S0, not the engine (Q10); built after PR #21 and #22 merged (Q11, done).
- Desk asks L6–L10 are closed without relaying (lead's post-merge step, not a plan task).
- The S0 spec was approved on Discord 2026-12-01.

## Review Focus

1. A user who chats freely in the home channel while the desk is on gets no desk reply, no "not from Discord" refusal, and no "engine not running; start it?" prompt; only the lead answers. (Tasks 3, 5)
2. A card option word (`yes`, an option label) typed as a reply still answers the card through the desk, and a `[Engine] your turn` for a lead-run spec reaches the resident lead's line file. (Task 3)
3. A launcher started from a dirty env (all leak names set) still delivers the names it sets on purpose (`AGENT_BOARD_LEAD=1` for the orchestrator, `--env` values for a worker). (Tasks 1, 2)
4. Pre-existing `desk_reads` rows in state `pending` or `lead_asks` in `queued` (L6–L10 in the live DB) do not keep the engine "busy" forever once leads are off. (Task 3)
5. A dead resident lead is visible: free text in the home channel with no lead holding the bot gets the ⚠️ lead-down mark. (Task 5)

---

### Task 1: zsh launchers clear the leak list

**Goal:** `tc_clean_env` in `bin/_tc_bins.zsh`, used by every zsh launcher before it sets its own variables.

**Files:**
- Modify: `bin/_tc_bins.zsh` (add `tc_clean_env`; `tc_tmux new-session` calls it instead of `unset AGENT_BOARD_LEAD`)
- Modify: `bin/claude-orchestrator` (call `tc_clean_env` before `export AGENT_BOARD_LEAD=1` at `:9`)
- Modify: `bin/claude-overseer:7-8` (replace the two partial `unset` lines with the full list; it does not source `_tc_bins.zsh`, so inline the same two commands)
- Modify: `bin/tmux-ctl` (agent launch `line` at `:609`: prefix the clear; engine start `:843, :855`: clear the full list, not only `AGENT_BOARD_LEAD`)
- Modify: `bin/tmux-dash:47-48` (the board daemon starts from a cleaned subshell)
- Create: `tools/tests/test_clean_env.zsh`
- Modify: `tools/tests/test_agent_env.zsh`

**Acceptance Criteria:**
- [ ] `tc_clean_env` unsets exactly the leak list (Global Constraints) and nothing else.
- [ ] A scratch server started through `tc_tmux new-session` from a shell with every leak name set has none of them in `show-environment -g`, and keeps an unrelated `KEEP_ME=1`.
- [ ] A `tmux-ctl agent` worker launched in a pane whose env has every leak name set sees none of them, and still sees `TC_ROLE=worker` and an `--env CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=1` value.
- [ ] `claude-orchestrator` (with `claude` stubbed) execs with `AGENT_BOARD_LEAD=1` and no other leak name; `claude-overseer` execs with none.
- [ ] `tmux-dash` starts `server.py` with none of the leak names (test with a stub `python3` on PATH that records its env).

**Verify:** `zsh tools/tests/test_clean_env.zsh && zsh tools/tests/test_agent_env.zsh && zsh tools/tests/test_overseer.zsh && zsh tools/tests/test_engine_start.zsh` → each ends with its pass line, exit 0

**Steps:**

- [ ] **Step 1: Write the failing tests.** `tools/tests/test_clean_env.zsh` (same `lib.zsh`/`check` style as `test_agent_env.zsh`): export `CLAUDECODE=1 CLAUDE_CODE_SESSION_ID=x CLAUDE_CODE_MESSAGING_TOKEN=x CLAUDE_PID=1 CLAUDE_EFFORT=high AI_AGENT=x AGENT_BOARD_LEAD=1 KEEP_ME=1`, then: (a) `source bin/_tc_bins.zsh; tc_clean_env; env` has none of the 7 and has `KEEP_ME=1`; (b) a new scratch server via `tc_tmux new-session` (TC_TMUX_CMD pointed at the scratch socket with `-f /dev/null`) → `show-environment -g` lists none; (c) `claude-orchestrator` and `claude-overseer` with a stub `claude` first on PATH recording `env` → orchestrator has `AGENT_BOARD_LEAD=1` and no other leak name, overseer none; (d) `tmux-dash start` with a stub `python3` and `ttyd` first on PATH and `TMUX_DASH_STATE` (or the script's state var) in `$TT_DIR` → the recorded env has none. In `test_agent_env.zsh`: `tt set-environment -g` each leak name before launching `w1`/`w2`; the stub records `env | grep -E '^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_PID|CLAUDE_EFFORT|AI_AGENT|AGENT_BOARD_LEAD)'`; assert empty for `w1` and exactly `CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=1` for `w2`. Mutation: remove the `tc_clean_env` call from `tc_tmux` → (b) fails.
- [ ] **Step 2: Run; expect FAIL** on (a) "tc_clean_env: command not found", (b)–(d) leak names present.
- [ ] **Step 3: Implement.**

```zsh
# bin/_tc_bins.zsh — the leaked-session list (spec 2026-12-01-ab-s0 Decision 4): a Claude session's own variables, which
# a tmux server, a daemon or a pane must not inherit from whoever started it
tc_clean_env() { unset -m 'CLAUDE_CODE_*'; unset CLAUDECODE CLAUDE_PID CLAUDE_EFFORT AI_AGENT AGENT_BOARD_LEAD }
```

`tc_tmux new-session`: replace `unset AGENT_BOARD_LEAD;` with `tc_clean_env;` (update the comment above it). `tmux-ctl agent`: the launch `line` starts with `unset -m 'CLAUDE_CODE_*'; unset CLAUDECODE CLAUDE_PID CLAUDE_EFFORT AI_AGENT AGENT_BOARD_LEAD; ` before `cd --` (the line is sourced by the pane's zsh; the `--env` values come later in the same line, so they survive). `engine start`: run the two `env -u AGENT_BOARD_LEAD …` commands in `( tc_clean_env; … )` subshells, or keep `env` with `-u` per name; either keeps `TC_PROJECT`/`TC_SESSION`. `tmux-dash`: `( tc_clean_env; TMUX_DASH_TOKEN=… nohup python3 … ) &` with the pid still written to `server.pid` (use `print $!` inside the subshell after starting the child with `&`).
- [ ] **Step 4: Run Verify; expect PASS.**
- [ ] **Step 5: Commit** the listed paths: `fix(env): launchers clear a Claude session's leaked variables`.

```json:metadata
{"files": ["bin/_tc_bins.zsh", "bin/claude-orchestrator", "bin/claude-overseer", "bin/tmux-ctl", "bin/tmux-dash", "tools/tests/test_clean_env.zsh", "tools/tests/test_agent_env.zsh"], "verifyCommand": "zsh tools/tests/test_clean_env.zsh && zsh tools/tests/test_agent_env.zsh && zsh tools/tests/test_overseer.zsh && zsh tools/tests/test_engine_start.zsh", "acceptanceCriteria": ["tc_clean_env unsets exactly the leak list", "a tc_tmux-started scratch server has no leak name in show-environment -g and keeps KEEP_ME", "a tmux-ctl agent worker from a dirty pane sees no leak name but keeps TC_ROLE and --env values", "orchestrator execs with AGENT_BOARD_LEAD=1 only; overseer with none", "tmux-dash starts server.py with no leak name"], "modelTier": "standard"}
```

### Task 2: node and python launchers clear the leak list

**Goal:** `cleanEnv()` (node) and `clean_env()` (python), used where the engine and board start tmux servers or panes.

**Files:**
- Create: `engine/lib/engine/env.js` — `cleanEnv(env: object = process.env) -> object` (a copy without the leak list)
- Modify: `engine/lib/engine/backend/claude_tmux.js:6` (`baseEnv` = `{ ...cleanEnv(), ...(opts.env || {}) }`)
- Modify: `engine/lib/engine/schedule.js:80` (`env: { ...cleanEnv(), TMUX: "" }`)
- Modify: `engine/lib/desk/lead_tmux.js:35` (`const env = cleanEnv();`)
- Modify: `board/tc_env.py` — `clean_env(env: Mapping[str,str] | None = None) -> dict[str,str]`
- Modify: `board/gauth.py:114` (the `new-session` runs with `env=tc_env.clean_env()`)
- Create: `engine/test/clean_env.test.js`; Modify: `board/tests/test_tc_env.py`

**Acceptance Criteria:**
- [ ] `cleanEnv({CLAUDECODE:"1", CLAUDE_CODE_X:"1", CLAUDE_PID:"1", CLAUDE_EFFORT:"1", AI_AGENT:"1", AGENT_BOARD_LEAD:"1", AGENT_BOARD_REPO:"r", PATH:"p"})` deep-equals `{AGENT_BOARD_REPO:"r", PATH:"p"}` and does not mutate its input; `clean_env` the same in python.
- [ ] The `claude_tmux` backend's spawn of `tmux-ctl agent` gets no leak name even when `process.env` has them, and still gets `ENGINE_JOB` and `opts.env` values (`opts.env` is applied after cleaning).
- [ ] `gauth`'s `new-session` call receives an env without the leak names (unittest with the tmux call patched).

**Verify:** `cd engine && node --test test/clean_env.test.js test/engine_backend*.test.js && cd .. && python3 -m unittest board.tests.test_tc_env board.tests.test_gauth` → node `# fail 0`, python `OK`

**Steps:**

- [ ] **Step 1: Write the failing tests** for each criterion. In `clean_env.test.js` also assert the backend: build the `claude_tmux` backend with a stub `tmuxCtl` script path that dumps its env to a file (follow the existing backend test's seam), with `process.env.CLAUDECODE="1"` set for the test. Mutation: drop `cleanEnv()` from `baseEnv` → the backend assertion fails.
- [ ] **Step 2: Run; expect FAIL** (`Cannot find module '../lib/engine/env'`, `AttributeError: clean_env`).
- [ ] **Step 3: Implement** both helpers from the Global Constraints list (prefix test `k.startsWith("CLAUDE_CODE_")` / `k.startswith("CLAUDE_CODE_")`) and wire the four call sites. If `board/tests/test_gauth.py` does not exist, put the gauth assertion in `test_tc_env.py` and drop it from Verify's module list.
- [ ] **Step 4: Run Verify; expect PASS.**
- [ ] **Step 5: Commit** the listed paths: `fix(env): engine and board pane starts clear the leaked variables`.

```json:metadata
{"files": ["engine/lib/engine/env.js", "engine/lib/engine/backend/claude_tmux.js", "engine/lib/engine/schedule.js", "engine/lib/desk/lead_tmux.js", "board/tc_env.py", "board/gauth.py", "engine/test/clean_env.test.js", "board/tests/test_tc_env.py"], "verifyCommand": "cd engine && node --test test/clean_env.test.js test/engine_backend*.test.js && cd .. && python3 -m unittest board.tests.test_tc_env board.tests.test_gauth", "acceptanceCriteria": ["cleanEnv/clean_env drop exactly the leak list without mutating input", "claude_tmux spawn env has no leak name but keeps ENGINE_JOB and opts.env", "gauth new-session env has no leak name"], "modelTier": "standard"}
```

### Task 3: engine desk — on-demand leads off behind `deskLeads()`

**Goal:** With `TC_DESK_LEADS` unset, the desk acts only on command words, card option words and taps; free text is recorded and left for the resident lead; lead-run specs' turns go to the resident lead.

**Files:**
- Modify: `engine/lib/engine/paths.js` — `deskLeads() -> boolean` (exported beside `deskOn`)
- Modify: `engine/lib/desk/match.js:72` — remove `case "lead"` (unconditional)
- Modify: `engine/lib/desk/index.js` — `onMessage` (`:44-79`), `busy` (`:164-170`), `context` (`:178-183`)
- Modify: `engine/lib/engine/core.js:1556` — `if (deskOn && paths.deskLeads()) desk.leadForSpec(…)`
- Modify: `engine/lib/engine/lead.js:~95` — `const skipped = desk && paths.deskLeads() ? … : []`
- Modify tests: `engine/test/desk_core.test.js`, `desk_match.test.js`; set `process.env.TC_DESK_LEADS = "1"` at the top of `desk_lead.test.js`, `desk_read.test.js`, and in the lead-path tests of `desk_cli.test.js`, `engine_drop.test.js`, `engine_queue_parking.test.js` (only where they exercise a desk lead).

**Acceptance Criteria:**
- [ ] `deskLeads()` false unless `TC_DESK_LEADS === "1"`.
- [ ] Leads off: free text emits the `message` desk event and nothing else — no `desk_reads` row, no `lead_asks` row, no desk reply (not even the never-list reply).
- [ ] Leads off: a never-list text that is not a command word gets no reply; a command word still acts (`status` replies); a card option word still answers its card.
- [ ] `lead fix the thing` is no longer a command (match returns null) with leads on or off.
- [ ] Leads off: `busy()` ignores `lead_asks` and `desk_reads` rows (a queued `lead_asks` row and a pending `desk_reads` row alone → `busy` false); `context()` wires neither `read` nor `lifecycle` (`dctx.readPending` and `dctx.leadStep` undefined).
- [ ] Leads off: a lead-run spec's turn creates no `lead_asks` row, and `lead.publish` writes its `lead_turn` line to the resident lead's file with the desk on.
- [ ] With `TC_DESK_LEADS=1` every existing desk test passes unchanged.

**Verify:** `cd engine && env -u TC_DESK_LEADS node --test test/*.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1: Write the failing tests** in `desk_core.test.js` (leads off; reuse its harness): `free text makes no reading, no lead ask and no reply` (mutation: keep the `reading_queued` emit → fails); `never-list free text gets no reply with leads off` (mutation: leave the never check first → fails); `busy ignores a queued lead ask and a pending reading with leads off`; `a lead-run spec's turn starts no desk lead with leads off`. In `desk_match.test.js`: `lead is not a command word` (`match("lead do x", {specs:[]})` → `null`). In `desk_lead.test.js` (which sets `TC_DESK_LEADS=1` for the file): one test with it deleted around the call (same `withDesk`-style helper) — `with leads off the your-turn line is published with the desk on`. Change `desk_core`'s existing tests that expect `lead <ask>` or unmatched→reading to set `TC_DESK_LEADS=1` locally.
- [ ] **Step 2: Run; expect FAIL** on the new tests for the stated reason.
- [ ] **Step 3: Implement.** `paths.js`: `function deskLeads() { return process.env.TC_DESK_LEADS === "1"; }`. `onMessage`: compute `m` first; when `!deskLeads()` and there is no match (and no `m.error`), return `undefined` after the `message` event; the never-list check runs only when `deskLeads()` (today's order) or when `m` matched. The lead-question reply branch and the `reading_queued` emit run only when `deskLeads()`. `busy`: the `lead_asks` and `desk_reads` clauses only when `deskLeads()`. `context`: wire `read` and `lifecycle` only when `deskLeads()`. `core.js` and `lead.js` as in Files.
- [ ] **Step 4: Run Verify; expect PASS.** Also run `TC_DESK_LEADS=1 node --test test/desk_*.test.js` → `# fail 0`.
- [ ] **Step 5: Commit** the listed paths: `feat(desk): on-demand leads off unless TC_DESK_LEADS=1; free text is the resident lead's`.

```json:metadata
{"files": ["engine/lib/engine/paths.js", "engine/lib/desk/match.js", "engine/lib/desk/index.js", "engine/lib/engine/core.js", "engine/lib/engine/lead.js", "engine/test/desk_core.test.js", "engine/test/desk_match.test.js", "engine/test/desk_lead.test.js", "engine/test/desk_read.test.js", "engine/test/desk_cli.test.js", "engine/test/engine_drop.test.js", "engine/test/engine_queue_parking.test.js"], "verifyCommand": "cd engine && env -u TC_DESK_LEADS node --test test/*.test.js", "acceptanceCriteria": ["deskLeads false unless TC_DESK_LEADS=1", "leads off: free text -> only the message event", "leads off: never-list free text gets no reply; commands and card option words still act", "lead is not a command word", "leads off: busy ignores lead_asks and desk_reads; read/lifecycle not wired", "leads off: lead-run spec turn makes no lead ask and its lead_turn line is published", "TC_DESK_LEADS=1: existing desk tests pass"], "modelTier": "standard"}
```

### Task 4: the resident lead takes the Discord plugin again

**Goal:** Remove the desk gates that kept the plugin, the reply-tool text and the plugin repair away from a resident lead.

**Files:**
- Modify: `bin/claude-orchestrator:41-45, 90-91` (drop `DESK` and its gate; keep the `TC_DISCORD` check)
- Modify: `claude/plugin/scripts/remote-ask-guard.sh:~234` (drop the `if desk_on(): LEAD, RESIDENT = PEER, True` branch, so a resident lead gets the reply-tool deny text; leave the `TC_DESK_LEAD` branch at `:212`)
- Modify: `tools/discord_watch.py:438-440` (no `desk_on` filter) and its module docstring `:9-10`
- Modify tests: `tools/tests/test_claude_orchestrator_dc.zsh:44-92`, `tools/tests/test_remote_ask_guard.zsh:116-186`, `tools/tests/test_discord_watch.py:509-560`

**Acceptance Criteria:**
- [ ] With the desk on for the project (bridge.json with a channel, `TC_DESK` unset), `claude-orchestrator` passes `--channels plugin:discord@claude-plugins-official` (or the existing channel flag) exactly as with the desk off.
- [ ] A resident lead (`AGENT_BOARD_LEAD=1`) that is remote gets the "ask in Discord … with the reply tool" deny text with the desk on.
- [ ] `discord_watch` restarts an idle channel-less lead for a desk-on project under the same conditions as a desk-off one.
- [ ] No remaining reference to `desk_on`/`desk-on` in the three files except the `TC_DESK_LEAD` branch.

**Verify:** `zsh tools/tests/test_claude_orchestrator_dc.zsh && zsh tools/tests/test_remote_ask_guard.zsh && python3 -m unittest tools.tests.test_discord_watch` → pass lines, `OK`

**Steps:**

- [ ] **Step 1: Change the tests first:** the desk-on cases now expect the desk-off behaviour (plugin present, reply text, restart). Run; expect FAIL on exactly those cases.
- [ ] **Step 2: Implement** the three removals. `remote-ask-guard.sh` is zsh wrapping python: keep `desk_on()` only if still used elsewhere in the file, else delete it.
- [ ] **Step 3: Run Verify; expect PASS.** `grep -n 'desk' bin/claude-orchestrator tools/discord_watch.py claude/plugin/scripts/remote-ask-guard.sh` shows only `TC_DESK_LEAD` lines.
- [ ] **Step 4: Commit** the listed paths: `fix(discord): a resident lead takes the plugin again with the desk on`.

```json:metadata
{"files": ["bin/claude-orchestrator", "claude/plugin/scripts/remote-ask-guard.sh", "tools/discord_watch.py", "tools/tests/test_claude_orchestrator_dc.zsh", "tools/tests/test_remote_ask_guard.zsh", "tools/tests/test_discord_watch.py"], "verifyCommand": "zsh tools/tests/test_claude_orchestrator_dc.zsh && zsh tools/tests/test_remote_ask_guard.zsh && python3 -m unittest tools.tests.test_discord_watch", "acceptanceCriteria": ["desk on: orchestrator passes the Discord channel flag", "desk on: remote resident lead gets the reply-tool deny text", "desk on: discord_watch restarts a channel-less idle lead", "only TC_DESK_LEAD references remain"], "modelTier": "standard"}
```

### Task 5: bridge — lead-down mark and start prompt follow command words

**Goal:** Free text in the home channel is the lead's: the bridge marks it ⚠️ when no lead holds the bot, and asks "engine not running; start it?" only for messages that match a desk command word.

**Files:**
- Modify: `tools/discord-bridge/bridge.js:500-510` (the `L.target.desk` suppression), `:860-920` (`engineDown`, the `L.target.desk` set at `:916`)
- Modify: `tools/discord-bridge/test/desk.test.js` (`:638` lead-down mark and the start-prompt tests)
- Modify: `tools/discord-bridge/README.md:48-73`

**Acceptance Criteria:**
- [ ] A home message that is a command word (`status`) with the engine stopped gets the start prompt (as today, at most once a minute); free text (`can you look at the plan`) with the engine stopped gets no start prompt.
- [ ] Free text with no lead holding the bot gets the ⚠️ lead-down mark; a command word does not (the desk answers it).
- [ ] The bridge decides "command word" with `engine/lib/desk/match.js`'s `match(text, { specs: [], replyCard: null })` (non-null and no `error`, or a reply to a desk card), required by relative path from the bridge; no second word list.
- [ ] README's desk section says free text goes to the resident lead and lists the command words.

**Verify:** `cd tools/discord-bridge && node --test test/*.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1: Write the failing tests** in `desk.test.js` with its existing harness: `free text with the engine stopped gets no start prompt` (mutation: call `engineDown` for every message → fails); `free text with no lead gets the lead-down mark with the desk on` (mutation: keep `L.target.desk = true` for all messages → fails); keep/adjust the command-word cases.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement:** compute `isCmd` once per home message; set `L.target.desk` and call `engineDown()` only when `isCmd`. A reply to a desk card (`reply_card` set) counts as `isCmd`.
- [ ] **Step 4: Run Verify; expect PASS.** Update README.
- [ ] **Step 5: Commit** the listed paths: `fix(bridge): free text is the lead's: lead-down mark, no engine start prompt`.

```json:metadata
{"files": ["tools/discord-bridge/bridge.js", "tools/discord-bridge/test/desk.test.js", "tools/discord-bridge/README.md"], "verifyCommand": "cd tools/discord-bridge && node --test test/*.test.js", "acceptanceCriteria": ["start prompt only for command words when the engine is stopped", "free text with no lead gets the lead-down mark; command words do not", "command word decided by match.js, no second list", "README desk section updated"], "modelTier": "standard"}
```

### Task 6: rule lines and S0 deletions

**Goal:** Add the engine line and the desk-words line, rewrite the desk paragraph, delete the stale rules and the dead skill copy.

**Files:**
- Modify: `claude/orchestrator.md` (`:1-3`, `:146`, `:249-253`, `:298`)
- Modify: `claude/worker.md` (`:1-2`)
- Delete: `claude/skills/tmux-orchestrator/` (the whole directory)
- Modify: `claude/skills/context-canary/SKILL.md` (`:7`, `:57`)
- Modify: `tools/tests/test_plugin.zsh` (`:129-136`)

**Acceptance Criteria:**
- [ ] Line 3 of `orchestrator.md` and of `worker.md` (after the title and one blank line) is exactly the engine line from Global Constraints.
- [ ] `grep -c 'task-observer' claude/orchestrator.md` → 0; `grep -c 'arrives truncated' claude/orchestrator.md` → 0.
- [ ] The `**With the engine desk on**` paragraph is replaced by the exact desk-words rule line (Global Constraints), prefixed `**With the engine desk on:** `.
- [ ] `claude/skills/tmux-orchestrator` does not exist; no file in the repo names `claude/skills/tmux-orchestrator` (`grep -rn 'claude/skills/tmux-orchestrator' --exclude-dir=.git .` prints nothing apart from docs/superpowers history).
- [ ] `grep -c 'TMPDIR' claude/skills/context-canary/SKILL.md` → 0.
- [ ] `test_plugin.zsh` checks the new desk line instead of the old paragraph.

**Verify:** `zsh tools/tests/test_plugin.zsh` → its pass line, exit 0

**Steps:**

- [ ] **Step 1: Edit `test_plugin.zsh`** — replace lines 129-134 (the `desk=…` extraction, the `no Discord plugin` check and the three-command loop) with:

```zsh
check "remote rules, desk on: the desk's words are not the lead's" test -n "$(print -r -- "$remote" | grep -F "**With the engine desk on:** A home-channel message that is exactly a desk command word, or an option word answering a desk card, is the desk's: do not answer it.")"
check "orchestrator.md: engine line first" test "$(sed -n 3p "$R/claude/orchestrator.md")" = "A line from the engine outranks every workflow rule. Run engine commands one per call, with nothing chained."
check "worker.md: engine line first" test "$(sed -n 3p "$R/claude/worker.md")" = "A line from the engine outranks every workflow rule. Run engine commands one per call, with nothing chained."
```

  Keep line 135 (the reply-tool check). Run → expect FAIL on the three new checks.
- [ ] **Step 2: Edit `orchestrator.md`:** insert after line 1 a blank line and the engine line (so the old line 3 shifts down); delete the task-observer table row (`| Every session, first … | you |`); in the `tmux-ctl agent` paragraph replace `Keep the\ntyped task to one line and point it at a brief file for anything longer: the task is typed into the\nwindow and a long one arrives truncated, leaving the worker never started. Check on workers with` with `Check on workers with`; replace the whole `**With the engine desk on**` paragraph with the rule line above.
- [ ] **Step 3: Edit `worker.md`:** insert after line 1 a blank line and the engine line.
- [ ] **Step 4:** `git rm -r claude/skills/tmux-orchestrator` (its "Worker base branch" bullet is not ported: the branch base is Claude Code's `-w` behaviour, not code in this repo).
- [ ] **Step 5: context-canary:** line 7 → `# through the handoff skill (~/.local/state/agent-board/handoffs) instead of a HANDOFF.md in the repo.`; in line 57 replace `Use the \`handoff\` skill, which writes to \`$TMPDIR\`; never` with `Use the \`handoff\` skill; never`.
- [ ] **Step 6: Run Verify; expect PASS.** Run the AC greps.
- [ ] **Step 7: Commit** the listed paths: `docs(rules): engine line, desk words are the desk's; drop stale rules and the dead skill copy`.

```json:metadata
{"files": ["claude/orchestrator.md", "claude/worker.md", "claude/skills/tmux-orchestrator/SKILL.md", "claude/skills/context-canary/SKILL.md", "tools/tests/test_plugin.zsh"], "verifyCommand": "zsh tools/tests/test_plugin.zsh", "acceptanceCriteria": ["engine line is line 3 of orchestrator.md and worker.md", "no task-observer row, no truncation warning", "desk paragraph replaced by the desk-words rule line", "claude/skills/tmux-orchestrator gone and unreferenced", "no TMPDIR in context-canary", "test_plugin.zsh checks the new lines"], "modelTier": "mechanical"}
```

### Task 7: whole-branch suites and real-state checks

**Goal:** Every suite green on the branch, plus two checks against real state.

**Files:**
- Test only: `tools/tests/all.zsh`, `engine/test`, `tools/discord-bridge/test`, `board/tests`, `tools/tests/test_desk_e2e.zsh`

**Acceptance Criteria:**
- [ ] `tools/tests/all.zsh` exit 0 (its own summary line), `tools/discord-bridge/test` `# fail 0` (not in all.zsh).
- [ ] Real state, read-only: for each leak name, `tmux -L agent-board show-environment -g <name>` on the **live** server is recorded (expected: set — that is the leak), then a scratch server (`-f /dev/null`) started through `tc_tmux` from a shell exporting exactly those recorded names and values (token value replaced by `x`) shows none of them. Output saved to the task report.
- [ ] Real state, read-only: `engine/agent-board.sqlite` opened `mode=ro` — count of `lead_asks` in `queued/starting/running/wrapping` and of `desk_reads` `pending`; with the branch's `busy()` (leads off) evaluated against a **copy** of that DB, those rows alone do not make it true. Report the counts.

**Verify:** `zsh tools/tests/all.zsh; echo rc=$?; (cd tools/discord-bridge && node --test test/*.test.js | grep -E '^# (pass|fail)')` → `rc=0`, `# fail 0`

**Steps:**

- [ ] Run each command in the `tests` window (`tmux-ctl run -C <worktree> tests "<cmd>"`), output redirected to a file; read the runner's summary line, not a `tail`.
- [ ] Write the two real-state checks as throwaway scripts in your scratchpad (never in the repo), run once, paste outputs.
- [ ] No commit (nothing changes); report.

```json:metadata
{"files": [], "verifyCommand": "zsh tools/tests/all.zsh; echo rc=$?; (cd tools/discord-bridge && node --test test/*.test.js | grep -E '^# (pass|fail)')", "acceptanceCriteria": ["all.zsh rc=0", "discord-bridge tests fail 0", "live leak names recorded; scratch server from those values is clean", "live DB lead_asks/desk_reads counted; busy false on a copy with leads off"], "modelTier": "standard"}
```
