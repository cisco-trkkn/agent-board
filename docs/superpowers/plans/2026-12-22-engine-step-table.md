# Engine Step Table Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the nested `if`s of the engine's `decide(state, event)` with one table of 99 rows that a small runner executes, with the same commands for every input, proved by a recorded replay, generated histories and a count of which rows fired.

**Architecture:** Three new files beside the old strategy (`step_table.js` data, `step_rules.js` named conditions, changes and command builders, `table_driven.js` runner, `decide`, `fired`, `where`). The old file `spec_driven.js` stays untouched and is the reference: every check runs old and new on the same deep-frozen input and compares strictly. The safety net is built first and against the old code alone (generator, replay inputs, cleaner, fixture script), so the table has it from its first run. The core switches with a one-line commit at the end.

**Tech Stack:** Node >= 22.13 (`node:test`, `node:sqlite`, `node:assert/strict`), git, no new dependency.

**Spec:** `docs/superpowers/specs/2026-12-22-engine-step-table-design.md` (sections are cited as §N; `L123` is `engine/lib/engine/strategy/spec_driven.js` line 123 at `c450b517`)

## Global Constraints

- Runner: the lead, with `subagent-driven-development` in its own session, not the engine. Reason: the engine skips `leadOnly` tasks and ignores `blockedBy`, and here a lead-only task (Task 6) sits in the middle. Integration: a pull request to `main`. Nothing in this plan restarts the live engine, pulls the live checkout or touches the K2 worktree; that happens after the merge, on the user's word.
- Work in the worktree `/Users/francisco.ruiz/agent-board/.claude/worktrees/engine-step-table` (branch `engine-step-table`). Start every Bash command with `cd` to it. Commit only the task's files, path-scoped (`git add <paths>`, then `git commit -m … -- <paths>`); end the message with the attribution trailer your harness specifies.
- **No behaviour change, not even a bug fix** (§2, §12). When old and new differ, the new code is wrong: fix the new code. Never edit `spec_driven.js`, never change an expectation of the three existing strategy test files, never add a seed or a row to an exception list to make a difference go away.
- Files no task edits: `engine/lib/engine/strategy/spec_driven.js`, `engine/lib/engine/bounce.js`, any path in `docs/superpowers/improve/protected.txt`. `engine/lib/engine/core.js` is edited only by Task 12, one line.
- **Only the lead opens the engine database or a copy of it** (Tasks 6, 11). Every other task builds and tests on a synthetic database that its test makes in a temp dir. No task writes under `~/.local/state/agent-board`.
- **No recorded text in the repo** (the repo is public). The only recorded data that is committed is `engine/test/fixtures/decide_replay.json`, written by the script in Task 6 and read by the lead before the commit.
- What counts as a difference (§9), used by every comparison: state and event are deep-frozen; if one side throws, both must throw the same message; old against new is `assert.deepStrictEqual` in memory (a key holding `undefined` differs from a missing key); anything against stored commands is compared after a JSON round trip of both sides. One difference fails the check.
- Guards never read a step label; labels are written and nothing reads them (§7).
- Test helpers live flat in `engine/test/` next to the existing `helpers.js` and `engine_helpers.js`; a helper's name does not end in `.test.js`.
- Test speed: each new test file finishes in about a minute or less. Independent test files run in one tool call (`node --test a.test.js b.test.js`, always with `--test`). If 2,000 histories do not fit in a minute, lower the count, never a coverage rule. macOS has no `timeout` command.
- The lead's database copy lives at `$HOME/.cache/agent-board/step-table/engine-copy.sqlite` (outside the repo and outside the engine's state dir, whose leak check fails on new files).
- Metric definitions, cited by Tasks 2, 5, 6, 9, 10 and 11:
  - **decision**: one input event (one of the eight kinds of core:77) of an engine-run spec, decided with the events up to and including it.
  - **row hit**: a row id returned by `fired(state, event)` for a decision's own event. Rows that fire while the earlier events are replayed do not count.
  - **recorded**: decisions read from the committed fixture. **generated**: decisions of the fixed seed list `SEEDS` in `engine/test/strategy_histories.js`.
  - **command shape**: the string `shape(cmd)` of Task 2.

**User decisions (already made):**
- Approach A, a real table the engine runs: chosen by the user on Discord (2026-12-22T16:24Z; spec header).
- The design is approved: the user, on Discord (2026-12-22T17:58Z), as relayed in the lead's planning brief. I do not have the user's words; the brief says "The user approved the design on Discord".
- The cleaned fixture may go in the public repo after the lead has read it: the user's answer 14A (2026-12-22T17:56Z), as relayed in the same brief: "said the cleaned fixture may go in the public repo after the lead has read it".

## Planner's calls

1. **The table, its rules and its runner are one `frontier` task (Task 7), not several `standard` ones.** The spec leaves the bodies and names of every condition, change and builder to the builder (§13), and all 16 points share one scratch record `a` whose field names are a single design decision (§6). A table with only some points has no behavioural test that passes: `proceed` reaches `after_green`, which reaches `advance`. A split by point would make three agents in turn re-read the same 461 lines and inherit each other's naming, with nothing green in between. What is split off: the test parametrisation (Task 1, mechanical), the comparison net (Task 2), and the labels with `where` (Task 8), which change no command.
2. Task 7 waits for Task 2, so the table's builder has the generated comparison as an inner loop from the first row. It does not wait for the fixture.
3. The fixture's string check covers the **input side** (tasks, jobs, events, retry rows, spec row). The stored commands hold composed strings (`parked (verify_red): text#17`), which no allowlist can describe; they are proved derived instead: the test recomputes them from the cleaned inputs with the old code and compares. §9 says "a string in the fixture"; this is the reading that can be met.
4. The synthetic-database tests are in their own files (`engine_replay_inputs.test.js`, `engine_replay_clean.test.js`) and not in `engine_replay.test.js` as §14 puts it, so Tasks 3 and 4 can run side by side.
5. A spec whose `spec_started` event carries no `retry_policies` rows replays with the default retry table, and the script's summary line counts such specs. It is not silent and does not stop the lead mid-task. A spec with no plan still fails the script by name (§9).
6. Object keys are cleaned as well as values, and a whitespace-only string is kept as it is (the code tests `verifyCommand.trim() !== ""`, L105). §9 does not mention either.
7. `fired(state, event)` is exported by `table_driven.js` so tests can count rows; `where(state)` with no event returns `spec: null`, `row: null`. Neither is in §6 or §9b.
8. "The test output shows the old file's line and branch coverage" (§10) is met by running the generated test once with `--experimental-test-coverage` in Task 10 and recording the two numbers; the test does not start a nested coverage run.
9. The manifest's `base` is `origin/main` (`c450b517`), the commit the branch starts from, not `git rev-parse main`: local `main` (`865286f0`) is 156 commits behind `origin/main` and lacks two of the files Task 1 modifies, so `registry validate` fails with it.
10. The bypass attempts of Task 4 are written as tests for the implementer; the planner could not try them, because no cleaner exists yet.
11. `engine_step_table.test.js` and `engine_where.test.js` carry `// tier: fast`, so the fast tier (the engine's own gate for later plans such as S3 b) catches a broken table.

## Requirements map (spec §6 to §14)

| Spec | Requirement | Task |
|---|---|---|
| §6 | three files, row shape, runner, scratch record, same fold | 7 |
| §7 | order, guards on model fields, note rows, `out` before `set`, explicit fall-through, same error | 7 |
| §7, §9b | labels written and never read; `where(state)`; 10 to 12 label histories | 8 |
| §8 | the 99 rows in order; rules outside the rows; `clean` on four commands only | 7 |
| §9 | rebuilding the input from a database and git; no plan fails by name | 3 |
| §9 | the cleaned fixture: allowlist, tokens, paths by field name, string check | 4 |
| §9 | `engine/bin/replay_fixture.js`; stored commands of the old code | 5 |
| §9 | the lead copies the database, generates and reads the fixture | 6 |
| §9 | recorded replay: old against new strict, new against stored; `ENGINE_REPLAY_FIXTURE` | 9 |
| §9 | the raw replay, `ENGINE_REPLAY_DB` | 9 (code), 11 (lead run) |
| §10 | seeded generator, noise, comparison at every step, seed and step on failure | 2, 7 |
| §10 | coverage counted in rows; short list; four rows need generated hits; coverage view | 10 |
| §11 | old file untouched; six constants copied and compared with the old source | 7 |
| §11 | the one-line switch, its own commit, by the lead, after CI and the raw replay | 12 |
| §12 | found bugs kept | 7 (acceptance), all (Global Constraints) |
| §13 | bodies, names, labels, probabilities, allowlist words left to the builder | 7, 8, 2, 4 |
| §14 | `engine_step_table.test.js` | 7 |
| §14 | `engine_replay.test.js` | 5, 9 |
| §14 | `engine_generated.test.js` | 2, 7, 10 |
| §14 | `engine_where.test.js` | 8 |
| §14 | the three existing strategy test files run against both versions | 1, 7 |

## Order and what runs side by side

| Wave | Tasks | Why they can share a wave |
|---|---|---|
| 1 | 1, 2, 3, 4 | four disjoint file sets; none needs the table or the fixture |
| 2 | 5 (after 3, 4) and 7 (after 1, 2) | fixture script and table touch disjoint files |
| 3 | 6, lead (after 5) | can run while 7 is still going |
| 4 | 8 (after 7); 9 and 10 (after 6, 7) | disjoint files. 9 and 10 run tests against the table files 8 edits: start 8 first or rerun a red 9/10 once 8 has committed before reading it as a difference |
| 5 | 11, lead (after 9), then 12, lead (after 8, 9, 10, 11) | |

## Interfaces

Each is created by the task named and used as written by later tasks.

- `engine/test/strategy_compare.js` (Task 2): `deepFreeze(v)`, `clone(v)`; `run(decide, state, event)` returns `{cmds}` or `{threw: "<message>"}` after deep-freezing clones of both arguments; `same(oldDecide, newDecide, state, event)` runs both, fails with `assert.deepStrictEqual` unless results are equal (a throw on one side only, or two different messages, fails), and returns the old side's result; `sameStored(decide, state, event, stored)` compares `JSON.parse(JSON.stringify(run(...)))` with `stored`, where `stored` is a command array or `{threw}`.
- `engine/test/strategy_histories.js` (Task 2): `SEEDS` (the fixed list), `history(seed, step, opts)` where `step(state, event)` returns `{cmds}` or `{threw}` and `opts.max` defaults to 200, returning `{seed, tasks, retry, decisions, ended}` with `ended` one of `done`, `cap`, `quiet`, `threw`; `shape(cmd)`; `REACH`.
- `engine/lib/replay/inputs.js` (Task 3): `INPUT_KINDS`; `inputs(dbFile, {repo})` returns `{specs: [{spec, ref, tasks, jobs, events, retry, retrySource}], maxSeq}`.
- `engine/lib/replay/clean.js` (Task 4): `WORDS`, `KEYS`; `cleaner({tracked})` returns `{input(specInput), kept()}`; `check(specInputs, {kept})` returns `[{at, value}]`; `skeleton(result)`.
- `engine/test/replay_helpers.js` (Task 3 creates it with `syntheticDb`; Task 5 adds the rest): `syntheticDb(dir)` returns `{db, repo}`; `FIXTURE` (the path: `process.env.ENGINE_REPLAY_FIXTURE`, else `engine/test/fixtures/decide_replay.json`); `decisions(specInputs)` yields `{spec, seq, state, event, stored}`.
- `engine/bin/replay_fixture.js` (Task 5): `node engine/bin/replay_fixture.js <db copy> [--out <file>] [--repo <dir>] [--kept]`.
- `engine/lib/engine/strategy/step_table.js` (Task 7): `module.exports = { TABLE }`, `TABLE` an object from point name to its rows in order.
- `engine/lib/engine/strategy/table_driven.js` (Task 7): `decide(state, event)`, `fired(state, event)` (the ids of the rows that fired for `event`, in order), and the old file's ten other exports under the same names. Task 8 adds `where(state)`.

## Review Focus

- An event delivered twice, or already present in `state.events` under its own `seq`: the table answers as the old code does (Task 2 draws both as noise; Task 7's comparison runs on them).
- Database events carry JSON `null` where the code expects a missing field (`cost_if_wrong: null`, `task: null`, `note: null`): the key is kept or dropped exactly as the old code does it (Task 2 draws nulls; Task 7 criterion on `clean`).
- A spec in flight when the engine switches versions: the table keeps nothing between calls, so a history decided by the old code up to any event continues the same (Task 7, `decide keeps nothing between calls`).
- Recorded text that looks like a path in a field that is not a path field, or that sits in an object key: it becomes a token (Task 4, bypass list).
- `where` on an empty history, and on a history with events for a task the plan no longer has: an answer, not a throw (Task 8, histories 1 and 12).

```json:manifest
{
 "spec": "docs/superpowers/specs/2026-12-22-engine-step-table-design.md",
 "base": "c450b517a484cf962d36cbf4e458d089e83c0a0d",
 "depends_on": [],
 "writes": [
  {"path": "engine/test/engine_strategy.test.js", "mode": "modify"},
  {"path": "engine/test/engine_strategy_review_skip.test.js", "mode": "modify"},
  {"path": "engine/test/engine_strategy_self_apply.test.js", "mode": "modify"},
  {"path": "engine/test/strategy_compare.js", "mode": "create"},
  {"path": "engine/test/strategy_histories.js", "mode": "create"},
  {"path": "engine/test/engine_generated.test.js", "mode": "create"},
  {"path": "engine/lib/replay/inputs.js", "mode": "create"},
  {"path": "engine/test/replay_helpers.js", "mode": "create"},
  {"path": "engine/test/engine_replay_inputs.test.js", "mode": "create"},
  {"path": "engine/lib/replay/clean.js", "mode": "create"},
  {"path": "engine/test/engine_replay_clean.test.js", "mode": "create"},
  {"path": "engine/bin/replay_fixture.js", "mode": "create"},
  {"path": "engine/test/engine_replay.test.js", "mode": "create"},
  {"path": "engine/test/fixtures/decide_replay.json", "mode": "create"},
  {"path": "engine/lib/engine/strategy/step_table.js", "mode": "create"},
  {"path": "engine/lib/engine/strategy/step_rules.js", "mode": "create"},
  {"path": "engine/lib/engine/strategy/table_driven.js", "mode": "create"},
  {"path": "engine/test/engine_step_table.test.js", "mode": "create"},
  {"path": "engine/test/engine_strategy_table.test.js", "mode": "create"},
  {"path": "engine/test/engine_strategy_review_skip_table.test.js", "mode": "create"},
  {"path": "engine/test/engine_strategy_self_apply_table.test.js", "mode": "create"},
  {"path": "engine/test/engine_where.test.js", "mode": "create"},
  {"path": "engine/lib/engine/core.js", "mode": "modify"}
 ],
 "reads": [
  "engine/lib/engine/strategy/spec_driven.js",
  "engine/lib/engine/evidence.js",
  "engine/lib/engine/policy.js",
  "engine/lib/engine/compile.js",
  "engine/lib/engine/db.js",
  "engine/lib/engine/paths.js",
  "engine/lib/engine/bounce.js",
  "engine/lib/plan_patch.js"
 ],
 "produces": ["step-table", "decide-replay-fixture", "strategy-where"],
 "consumes": [],
 "tests": [
  "engine/test/engine_strategy.test.js",
  "engine/test/engine_strategy_review_skip.test.js",
  "engine/test/engine_strategy_self_apply.test.js",
  "engine/test/engine_strategy_table.test.js",
  "engine/test/engine_strategy_review_skip_table.test.js",
  "engine/test/engine_strategy_self_apply_table.test.js",
  "engine/test/engine_generated.test.js",
  "engine/test/engine_replay_inputs.test.js",
  "engine/test/engine_replay_clean.test.js",
  "engine/test/engine_replay.test.js",
  "engine/test/engine_step_table.test.js",
  "engine/test/engine_where.test.js"
 ]
}
```

## Tasks

### Task 1: strategy tests take ENGINE_STRATEGY

**Goal:** The three existing strategy test files load the strategy named by `ENGINE_STRATEGY` (default `spec_driven`), so the same 74 tests can run against the table.

**Files:**
- Modify: `engine/test/engine_strategy.test.js:9`
- Modify: `engine/test/engine_strategy_review_skip.test.js:6`
- Modify: `engine/test/engine_strategy_self_apply.test.js:6`

**Acceptance Criteria:**
- [ ] with `ENGINE_STRATEGY` unset the three files pass as before: 74 tests, 0 failures
- [ ] with `ENGINE_STRATEGY=no_such_strategy` each file fails with `Cannot find module '../lib/engine/strategy/no_such_strategy'`, which proves the variable is read
- [ ] nothing else in the three files changes (`git diff --stat` shows 3 files, 3 insertions, 3 deletions)

**Verify:** `(cd engine && node --test test/engine_strategy.test.js test/engine_strategy_review_skip.test.js test/engine_strategy_self_apply.test.js >/dev/null 2>&1 && ! ENGINE_STRATEGY=no_such_strategy node --test test/engine_strategy.test.js test/engine_strategy_review_skip.test.js test/engine_strategy_self_apply.test.js >/dev/null 2>&1)` → exit 0 (today exit 1: the variable is ignored, so the second run passes)

**Steps:**

- [ ] **Step 1: See the check fail.** Run the Verify command and `echo rc=$?` on its own line. Expected: `rc=1`.

- [ ] **Step 2: Edit `engine/test/engine_strategy.test.js` line 9.** Replace

```js
const strategy = require("../lib/engine/strategy/spec_driven");
```

with

```js
const strategy = require(`../lib/engine/strategy/${process.env.ENGINE_STRATEGY || "spec_driven"}`);
```

- [ ] **Step 3: Edit `engine/test/engine_strategy_review_skip.test.js` line 6.** Replace

```js
const { decide } = require("../lib/engine/strategy/spec_driven");
```

with

```js
const { decide } = require(`../lib/engine/strategy/${process.env.ENGINE_STRATEGY || "spec_driven"}`);
```

- [ ] **Step 4: Edit `engine/test/engine_strategy_self_apply.test.js` line 6.** Replace

```js
const { decide, selfApplies } = require("../lib/engine/strategy/spec_driven");
```

with

```js
const { decide, selfApplies } = require(`../lib/engine/strategy/${process.env.ENGINE_STRATEGY || "spec_driven"}`);
```

- [ ] **Step 5: Run the Verify command** and `echo rc=$?`. Expected: `rc=0`. Then run `(cd engine && node --test test/engine_strategy.test.js test/engine_strategy_review_skip.test.js test/engine_strategy_self_apply.test.js 2>&1 | grep -E '^# (tests|pass|fail)')`. Expected: `# tests 74`, `# pass 74`, `# fail 0`.

- [ ] **Step 6: Commit**

```bash
git add engine/test/engine_strategy.test.js engine/test/engine_strategy_review_skip.test.js engine/test/engine_strategy_self_apply.test.js
git commit -m "test(engine): strategy tests take ENGINE_STRATEGY" -- engine/test/engine_strategy.test.js engine/test/engine_strategy_review_skip.test.js engine/test/engine_strategy_self_apply.test.js
```

The planner ran these three edits on a scratch copy: the Verify command exited 0 and the 74 tests passed.

```json:metadata
{"files": ["engine/test/engine_strategy.test.js", "engine/test/engine_strategy_review_skip.test.js", "engine/test/engine_strategy_self_apply.test.js"], "verifyCommand": "(cd engine && node --test test/engine_strategy.test.js test/engine_strategy_review_skip.test.js test/engine_strategy_self_apply.test.js >/dev/null 2>&1 && ! ENGINE_STRATEGY=no_such_strategy node --test test/engine_strategy.test.js test/engine_strategy_review_skip.test.js test/engine_strategy_self_apply.test.js >/dev/null 2>&1)", "acceptanceCriteria": ["with ENGINE_STRATEGY unset the three files pass as before: 74 tests, 0 failures", "with ENGINE_STRATEGY=no_such_strategy each file fails with Cannot find module '../lib/engine/strategy/no_such_strategy'", "nothing else in the three files changes: 3 files, 3 insertions, 3 deletions"], "modelTier": "mechanical"}
```

### Task 2: generated histories and the comparison helpers

**Goal:** A seeded generator that plays the core's part against any `decide`, and the helpers that compare two strategies on one input, tested against the old code alone.

**Files:**
- Create: `engine/test/strategy_compare.js`
- Create: `engine/test/strategy_histories.js`
- Create: `engine/test/engine_generated.test.js`

**Acceptance Criteria:**
- [ ] `strategy_compare.js` and `strategy_histories.js` export what the Interfaces section lists, and require no file under `engine/lib` except `engine/lib/engine/policy` (for `DEFAULT_RETRY`, `retryFor`); the strategy is always passed in
- [ ] `history(seed, step)` follows §10: a plan of 0 to 8 tasks (random tiers including a missing one and one that is not a tier, file lists with some CI or config paths, `review: skip`, a `patch` with a `verifyCommand`, `gate: true`, lead-only tasks); a retry table that is the defaults or small limits (`max_attempts` 1 or 2 for `bounce`, `fix_round` and job kinds), and in about 1 plan in 50 one retry row is missing; then `spec_started`, and for each command the answering event of §10 step 2
- [ ] it plays the core as the existing harness does (engine_strategy.test.js:45-60): each `start_job` adds a job row `{id, spec, kind, task, tier, state}` whose id contains colons (`s:<kind><task>:<n>`); events are rows `{seq, ts, spec, job, kind, detail}`
- [ ] noise (§10 step 3, the builder check's inputs and the Review Focus), each drawn with a small probability: the same event again; an event for an unknown task or job; an answer to a core park (`step: "core:gate:1"`); an unknown event kind; the flat event form `{type, ...fields}`; `state.events` already holding the event's own row; JSON `null` in `task`, `note`, `cost_if_wrong`, `text`; `applied: 1` for a `self_apply`; a `changed` list on an architect `proceed` for `verify_red`; an unknown architect decision
- [ ] a history ends when a command is `set_state` with `state: "done"`, after `opts.max` events, when nothing is left to answer, or when `step` returns `{threw}`
- [ ] the same seed gives the same history (no `Math.random`, no clock)
- [ ] over `SEEDS`, driven by the old `decide`, every command shape in `REACH` is seen at least once, and at least one decision returns `[]` and one ends in `{threw}` whose message starts with `spec_driven: state.retry.`
- [ ] `same` passes the old code against itself over every seed, and catches each of three wrapped strategies at least once over `SEEDS`: one that deletes a key whose value is `undefined`, one that swaps the first two commands, one that returns `[]` where the old code throws
- [ ] `sameStored` does not catch the first of those three (the documented limit of §9), and does catch the other two
- [ ] a comparison failure's message contains `seed <n> step <k>`
- [ ] the file prints `# generated: <histories> histories, <decisions> decisions` as a test diagnostic and finishes in about a minute or less; `SEEDS` has 2,000 entries unless that takes longer, and the report says the number chosen and the time measured

**Verify:** `(cd engine && node --test --test-timeout=120000 test/engine_generated.test.js)` → exit 0, `# fail 0` (today: `Could not find 'test/engine_generated.test.js'`)

**Steps:**

- [ ] **Step 1: Write `engine/test/strategy_compare.js`** with the signatures of the Interfaces section. `deepFreeze` and `clone` are the ones at engine_strategy.test.js:18-25. `same` compares with `assert.deepStrictEqual(newResult, oldResult)`, results being `{cmds}` or `{threw}`.

- [ ] **Step 2: Write the tests of the comparison helpers** in `engine/test/engine_generated.test.js`, old strategy loaded with `require("../lib/engine/strategy/spec_driven")`. Names and what each asserts:
  - `same passes the old code against itself` (one hand-written state and event).
  - `same tells a missing key from an undefined one`: old side `decide`, new side a wrapper that deletes keys holding `undefined`, on an `architect_decision` with `decision: "fail_spec"`, `ruling: "r"` and no `cost_if_wrong` → throws. Mutation: use `assert.deepEqual` in `same` → this test fails.
  - `sameStored cannot tell them apart`: the same wrapper against the old code's stored commands → no throw.
  - `same fails when only one side throws`: a state whose `retry` lacks `bounce`, a red `check_result`, new side returns `[]` → throws. Mutation: catch both sides and compare only when neither threw → this test fails.

- [ ] **Step 3: Run** the Verify command. Expected: the four tests pass.

- [ ] **Step 4: Write `shape(cmd)` and `REACH`** in `engine/test/strategy_histories.js`.
  `shape`: `start_job` → `start_job:<kind>`, plus `:round` when `round` is defined, `:bounce` when `bounce` is defined, `:plain` for a `fix` with neither, `:tasks` for a `review` with `tasks`, `:patch_failed` for an `implement` with `patch_failed`; `escalate` → `escalate:<case>`; `park` → `park:<step up to its first colon>`; `log` and `ledger` → `<type>:<kind>`; `set_state` → `set_state:<state>`; `run_check` → `run_check:stale` or `run_check:task`; any other type → the type.
  `REACH`, exactly: `start_job:refresh`, `start_job:implement`, `start_job:implement:patch_failed`, `start_job:self_apply`, `start_job:fix:round`, `start_job:fix:bounce`, `start_job:fix:plain`, `start_job:review`, `start_job:review:tasks`, `start_job:final_review`, `start_job:fix_wave`, `start_job:re_review`, `start_job:ci_fix`, `escalate:fix_rounds_exhausted`, `escalate:blocked`, `escalate:verify_red`, `escalate:residual_findings`, `escalate:tests_red_after_merge`, `escalate:failed_twice`, `park:integrate`, `park:ci_red`, `park:architect`, `log:deferred`, `log:refused`, `log:review_forced`, `ledger:review_skipped`, `ledger:lead_task_skipped`, `set_state:final_review`, `set_state:integrating`, `set_state:done`, `run_check:stale`, `run_check:task`, `request_integrate`, `record_ruling`.

- [ ] **Step 5: Write the generator tests**, then `history`. Names:
  - `the same seed gives the same history` (two runs of 20 seeds, `deepStrictEqual` of the collected states and events).
  - `the fixed seeds reach every command shape`: collects `shape` of every command over `SEEDS`; asserts each `REACH` entry, one `[]` and one `{threw}`. Mutation: always draw the default retry table → `escalate:fix_rounds_exhausted` is missing and the test fails.
  - `the old code equals itself over every seed` (`step = (s, e) => same(old.decide, old.decide, s, e)`).
  - `each wrapped strategy is caught` (the three wrappers of the criteria; each must throw for at least one seed) and `a failure names its seed and step`.
  The generator uses a small seeded PRNG (mulberry32 is enough). An answering event is drawn per command type: `start_job` → `job_done` (worker kinds: `status.status` `done` or `blocked` with `concerns`; `fix`: sometimes `fix_stats`; reviewer kinds: `status.findings` of random severity (`critical`, `important`, `minor`) and task; `self_apply`: `applied`, `changed`, or `stage`, `reason`, `log`) or `job_failed` with a `reason` (`model_limit`, `trust_dialog`, `blocked`, `timeout`, `gone`, a word in the kind's `no_retry_on`); `run_check` → `stale_result` or `check_result` (`ok`, `changed`, or `text`); `escalate` → `architect_decision` with one of the four decisions or an unknown one, `case`, `ruling`, sometimes `cost_if_wrong` and `recommend`; `park` → `signal` with `approve`, `deny`, `fail` or another word, and the park's `step`; `request_integrate` → `integrated` with `merged`, `tests_red`, `tests_red_before` or `ci_red` (with `round`, `url`, `checks`, `mode`, `logs`).

- [ ] **Step 6: Size the seed list.** Run the file once with 2,000 seeds and read the time of the slowest test from the output. If the file takes more than about a minute, lower the count until it does not; keep every `REACH` entry reached. Record the count and the time in the report.

- [ ] **Step 7: Run** the Verify command; expected `# fail 0`. **Commit**

```bash
git add engine/test/strategy_compare.js engine/test/strategy_histories.js engine/test/engine_generated.test.js
git commit -m "test(engine): seeded strategy histories and the old-against-new comparison" -- engine/test/strategy_compare.js engine/test/strategy_histories.js engine/test/engine_generated.test.js
```

```json:metadata
{"files": ["engine/test/strategy_compare.js", "engine/test/strategy_histories.js", "engine/test/engine_generated.test.js"], "verifyCommand": "(cd engine && node --test --test-timeout=120000 test/engine_generated.test.js)", "acceptanceCriteria": ["strategy_compare.js and strategy_histories.js export what the Interfaces section lists and require nothing under engine/lib but engine/lib/engine/policy", "history(seed, step) follows spec section 10: plan of 0 to 8 tasks, retry table default or small limits, one retry row missing in about 1 plan in 50, the answering event per command", "it plays the core as the existing harness does: job rows with colon ids, event rows {seq, ts, spec, job, kind, detail}", "noise: repeated event, unknown task or job, core park answer, unknown kind, flat event form, own-seq row in state.events, JSON null fields, applied: 1, changed on an architect proceed for verify_red, unknown architect decision", "a history ends on set_state done, after opts.max events, when nothing is left to answer, or on {threw}", "the same seed gives the same history", "over SEEDS every REACH shape is seen, one decision returns [] and one ends in {threw} starting with spec_driven: state.retry.", "same passes old against itself and catches the three wrapped strategies; sameStored misses only the undefined-key one", "a comparison failure's message contains seed <n> step <k>", "prints # generated: <histories> histories, <decisions> decisions and finishes in about a minute or less; the report states the seed count and time"], "modelTier": "standard"}
```

### Task 3: replay inputs from a database

**Goal:** `inputs(dbFile, {repo})` rebuilds, for every engine-run spec in an engine database, exactly what `stateFor` gave `decide`: tasks, job rows, input events and retry table.

**Files:**
- Create: `engine/lib/replay/inputs.js`
- Create: `engine/test/replay_helpers.js`
- Create: `engine/test/engine_replay_inputs.test.js`

**Acceptance Criteria:**
- [ ] the database is opened with `new DatabaseSync(dbFile, { readOnly: true })`; the test asserts the file's SHA-256 is the same before and after
- [ ] a spec is included when it has at least one event of the eight `INPUT_KINDS` (core:77) and its `specs` row has `COALESCE(runner,'engine') != 'lead'`; specs come in `created_at` order
- [ ] `jobs` is `SELECT * FROM jobs WHERE spec=? ORDER BY rowid`; `events` is the spec's rows of the eight kinds in `seq` order with `detail` parsed (`{}` when it does not parse), as core:1214-1216 does
- [ ] `tasks` equals what `plan(spec)` builds (core:378-392): `compile` of `<plan>.tasks.json`, then per task `patch` (`planPatch.patchOf`, `null` when the plan text is missing), `commit` (`planPatch.commitSubject`), `description` (the raw task's, as a string) and `gate` (the `"userGate"\s*:\s*true` test on it)
- [ ] the plan files are read with `git -C <repo> show <ref>:<path>`, trying in order `origin/main`, the spec's `branch`, `origin/<branch>`, then the newest commit on any ref that has the file (`git log --all -1 --format=%H -- <path>`); `ref` in the result is `origin/main` or what was used
- [ ] a spec whose `.tasks.json` is found nowhere, or does not compile, makes `inputs` throw `replay: no plan for spec <id> (<plan path>)`; it is never skipped
- [ ] `retry` comes from the `["retry_policies", {...}]` entries of `detail.rows` of the spec's `spec_started` event, keyed by `kind`, with `backoff_s` and `no_retry_on` parsed from their JSON strings (core:1995-1997); with no such entry it is the default table (`policy.retryFor({}, k)` for each key of `policy.DEFAULT_RETRY`) and `retrySource` is `"default"`, else `"recorded"`
- [ ] `maxSeq` is the highest `seq` among the included events
- [ ] `syntheticDb(dir)` in `engine/test/replay_helpers.js` makes, under `dir`, a git repo and a database with the engine's schema (`db.SCHEMA`), and returns `{db, repo}`; it holds three specs: one whose plan is on `origin/main`, one whose plan exists only on its branch, one lead-run; between them the events use all eight input kinds and two other kinds, and the plans have a `**Patch:**` block, a `"userGate": true` task, a `leadOnly` task and a `review: skip` task. All of its text is invented for the test

**Verify:** `(cd engine && node --test test/engine_replay_inputs.test.js)` → exit 0, `# fail 0` (today: `Could not find 'test/engine_replay_inputs.test.js'`)

**Steps:**

- [ ] **Step 1: Write `syntheticDb(dir)`.** The repo: `git init`, a commit with the first plan and its `.tasks.json` under `docs/superpowers/plans/`, `git update-ref refs/remotes/origin/main HEAD`, then a branch with a second plan committed only there. Pass `-c user.name=t -c user.email=t@example.invalid` to each `git commit`. The database: `new DatabaseSync(file)`, `exec(db.SCHEMA)`, rows inserted with plain SQL; `spec_started` carries `rows` with a `specs` entry and two `retry_policies` entries (`no_retry_on` as a JSON string) for the first spec and none for the second.

- [ ] **Step 2: Write the tests.** Names:
  - `events are the eight input kinds in seq order, detail parsed`.
  - `tasks carry patch, commit, description and gate as plan(spec) builds them` (expected task objects written out by hand).
  - `the plan is taken from origin/main, then the branch, then origin/<branch>, then any ref` (four small cases; the last deletes the branch after tagging its commit).
  - `a spec with no plan fails by name`: remove the second plan from every ref → `assert.throws(..., /replay: no plan for spec .*second/)`. Mutation: `continue` past a spec with no plan → this test fails.
  - `the retry table is the recorded rows, or the defaults and says so`.
  - `a lead-run spec is left out`.
  - `the database is not written`: SHA-256 before and after. Mutation: open without `readOnly` and run `PRAGMA user_version=1` → this test fails.

- [ ] **Step 3: Run** `(cd engine && node --test test/engine_replay_inputs.test.js)`; expected: FAIL, `Cannot find module '../lib/replay/inputs'`.

- [ ] **Step 4: Implement `engine/lib/replay/inputs.js`.** The prototype at `/Users/francisco.ruiz/agent-board/.claude/reports/step-table-replay-prototype.js` (lines 16-39, 42-56) is the starting point. Differences from it that change the result: add `commit` and `description`; read the retry table from `spec_started` and not from the defaults; throw on a missing plan where the prototype counts and continues; select specs by their events; no test, counters or console output in the library.

- [ ] **Step 5: Run** the Verify command; expected `# fail 0`. **Commit**

```bash
git add engine/lib/replay/inputs.js engine/test/replay_helpers.js engine/test/engine_replay_inputs.test.js
git commit -m "feat(engine): rebuild decide inputs from an engine database" -- engine/lib/replay/inputs.js engine/test/replay_helpers.js engine/test/engine_replay_inputs.test.js
```

```json:metadata
{"files": ["engine/lib/replay/inputs.js", "engine/test/replay_helpers.js", "engine/test/engine_replay_inputs.test.js"], "verifyCommand": "(cd engine && node --test test/engine_replay_inputs.test.js)", "acceptanceCriteria": ["the database is opened read-only; the test asserts the file's SHA-256 is unchanged", "a spec is included when it has an input event and is not lead-run; specs in created_at order", "jobs by rowid; events of the eight kinds in seq order with detail parsed", "tasks equal what plan(spec) builds: compile plus patch, commit, description, gate", "plan files via git show, trying origin/main, the branch, origin/<branch>, then the newest commit on any ref", "a spec with no plan or a plan that does not compile throws replay: no plan for spec <id> (<plan path>)", "retry from the spec_started retry_policies rows with JSON strings parsed, else the defaults with retrySource default", "maxSeq is the highest included seq", "syntheticDb(dir) makes a git repo and a schema-true database with three specs, all eight input kinds, a Patch block, a userGate task, a leadOnly task and a review: skip task, all invented text"], "modelTier": "standard"}
```

### Task 4: the fixture cleaner and its string check

**Goal:** `cleaner` turns one spec's replay input into a form with no recorded text that `decide` still answers the same way, and `check` fails any input that holds a string outside the accepted shapes.

**Files:**
- Create: `engine/lib/replay/clean.js`
- Create: `engine/test/engine_replay_clean.test.js`

**Acceptance Criteria:**
- [ ] the gate is stated as the shapes it accepts, default deny. After cleaning, every string **value** is one of:
  - the empty string, or a string of whitespace only (kept as it is);
  - a member of `WORDS`;
  - a text token `text#<n>`;
  - in a path field (the elements of an array under a key named `files` or `changed`, and nowhere else): a path for which `tracked(path)` is true, or a path token matching `^(docs/|claude/)?(config/)?p[0-9]+(\.test)?(\.[a-z0-9]{1,8})?$`;
  - in an id field (a value under a key named `id`, `job`, `spec`, `architect_job`, or the `plan` and `id` of the spec row): a kept id, or a text token. A spec id or plan path is kept when `tracked(<plan path>)` is true; a job id is kept when it is `<slug>:<kind><digits or nothing>:<digits>` with `<slug>` equal to `paths.specSlug` of a kept spec id and `<kind>` in `WORDS`;
  - under a key named `step`: `integrate`, `ci_red:<digits>`, `core:` followed by words of `WORDS`, digits, kept ids and colons, `architect:<case in WORDS>:<digits or nothing>:<kept job id or text token or nothing>`, or a text token;
  and every object **key** is a member of `KEYS` or a key token `key#<n>`
- [ ] numbers, booleans and `null` are kept; arrays and objects keep their structure; a field the cleaner has never seen is cleaned by the same rules (its strings become tokens)
- [ ] the same text gets the same token everywhere in one `cleaner`, across specs, and two different texts never share a token; the same path gets the same path token
- [ ] a path token keeps what the code tests about the path: for every path `p`, `BATCH_EXCLUDE.test`, `planPatch.TEST_FILE.test`, `planPatch.isDoc`, `startsWith("claude/")` and the extension (when it matches `[a-z0-9]{1,8}`) give the same answers for `p` and for its token
- [ ] `WORDS` contains every double-quoted literal matching `^[a-z_]+$` in the source text of `spec_driven.js`, plus `skip`, `still_red`, `none`, `high`, `medium`, `low`, `specs`, `retry_policies`, the eight event kinds, the job kinds, the three tiers, the failure reasons of `policy.DEFAULT_RETRY`'s `no_retry_on` lists, and `park` and `fail_spec`; a test reads the old file's source and asserts the first part
- [ ] `KEYS` is the engine's own field names: the columns of `specs`, `jobs` and `events` in `db.SCHEMA`, the columns of `retry_policies`, and the field names `spec_driven.js`, `evidence.question` and `plan(spec)` read or write; job ids and task numbers used as keys are not in it
- [ ] `check(specInputs, {kept})` returns one `{at, value}` per string or key outside those shapes, with `at` a path such as `specs[3].events[12].detail.status.concerns[0]`, and `[]` for anything `cleaner` produced. It does not call git: a real path, id or step is accepted only when it is in `kept` (the list `kept()` returned, which Task 5 stores in the fixture); one that is not in the list is an offence
- [ ] `kept()` returns the sorted distinct strings that were kept as they are and are not in `WORDS` (tracked paths, kept ids, kept steps), for the lead to read
- [ ] `skeleton(result)` maps `{cmds}` to the list of `[type, kind, case, task, tasks, tier, state, step up to its first colon]` per command, and `{threw}` to `["threw"]`; it holds no free text
- [ ] bypass attempts, each one a test that passes: recorded text shaped like a path (`src/secret/customer-list.txt`) in `detail.status.concerns` → text token; the same string in `files` with `tracked` false → path token; a tracked path in a field named `log` → text token; text in an object key → key token; a string inside a nested array of a field never seen before → text token; a `WORDS` member with a trailing space → text token; a job id of another project (`other-repo:implement1:1`) → text token, and the `step` `architect:blocked:1:other-repo:implement1:1` keeps its prefix, case and task and has the same token in the job position; a number as a string (`"42"`) → text token; a string that already looks like a token (`text#3`, `p7.js`) in the raw input → a fresh token, never kept
- [ ] cleaning does not change a decision's shape: for the synthetic inputs of `syntheticDb`, `skeleton(run(old.decide, state, event))` is equal before and after cleaning for every decision. (If Task 3 has not landed, build the inputs by hand in the test; do not edit `replay_helpers.js`.)

**Verify:** `(cd engine && node --test test/engine_replay_clean.test.js)` → exit 0, `# fail 0` (today: `Could not find 'test/engine_replay_clean.test.js'`)

**Steps:**

- [ ] **Step 1: Write the tests** in `engine/test/engine_replay_clean.test.js`. One test per accepted shape, one per bypass attempt of the criteria, and:
  - `WORDS holds every literal the old code compares with`: reads `engine/lib/engine/strategy/spec_driven.js`, collects `/"([a-z_]+)"/g`, asserts each is in `WORDS`. Mutation: remove `"blocked"` from `WORDS` → this test fails.
  - `a path token keeps its class`: a list of at least 20 awkward paths (`.github/workflows/test.yml`, `config/a.json`, `docs/a.md`, `claude/worker.md`, `README.md`, `a/tests/b.py`, `test_x.py`, `x_test.go`, `a.test.js`, `.env`, `settings.local.json`, `src/auth/x.js`, `migrations/1.sql`, a path with no extension, an extension of 12 characters, an upper-case `CI/x`), each compared with its token on the five properties. Mutation: drop the `config/` part of the token → `.github/workflows/test.yml` fails on `BATCH_EXCLUDE`.
  - `check finds a planted string`: take cleaned input, set one `detail.text` to `leaked words` → `check` returns exactly that place. Mutation: make `check` skip strings under keys it does not know → the nested-array bypass test fails.
  - `check finds a planted key`.
  - `whitespace-only and empty strings are kept`.
  - `the same text is the same token across two specs`.
- [ ] **Step 2: Run** the file; expected FAIL, `Cannot find module '../lib/replay/clean'`.
- [ ] **Step 3: Implement `engine/lib/replay/clean.js`**: `cleaner({tracked})` holds the token maps; `input(specInput)` returns a new object and never changes its argument (the test passes a deep-frozen one). Import `BATCH_EXCLUDE` from the old strategy file and `TEST_FILE`, `isDoc` from `engine/lib/plan_patch.js`; `specSlug` from `engine/lib/engine/paths.js`.
- [ ] **Step 4: Run** the Verify command; expected `# fail 0`. **Commit**

```bash
git add engine/lib/replay/clean.js engine/test/engine_replay_clean.test.js
git commit -m "feat(engine): clean replay inputs to tokens and check every string" -- engine/lib/replay/clean.js engine/test/engine_replay_clean.test.js
```

```json:metadata
{"files": ["engine/lib/replay/clean.js", "engine/test/engine_replay_clean.test.js"], "verifyCommand": "(cd engine && node --test test/engine_replay_clean.test.js)", "acceptanceCriteria": ["after cleaning every string value is empty or whitespace, a WORDS member, text#<n>, in a files or changed array a tracked path or a path token, in an id field a kept id or a token, or under step one of the step shapes; every key is in KEYS or key#<n>", "numbers, booleans, null and structure are kept; an unseen field is cleaned by the same rules", "same text same token across specs; different texts never share one", "a path token keeps BATCH_EXCLUDE, TEST_FILE, isDoc, the claude/ prefix and the extension", "WORDS contains every double-quoted ^[a-z_]+$ literal of spec_driven.js plus the listed words; a test reads the old source", "KEYS is the engine's own field names", "check(specInputs, {kept}) returns {at, value} per string or key outside the shapes and [] for cleaner output; a real path, id or step must be in kept", "kept() returns the sorted distinct kept strings that are not in WORDS", "skeleton(result) holds no free text", "each listed bypass attempt is a passing test", "skeleton of the old code's answer is equal before and after cleaning for every synthetic decision"], "modelTier": "standard", "oneDeliverable": "the cleaner and its check are one gate: check accepts exactly what the cleaner may produce"}
```

### Task 5: the fixture script and the recorded replay test

**Goal:** `engine/bin/replay_fixture.js` writes the cleaned fixture with the old code's commands from a database copy, and `engine_replay.test.js` replays a fixture against the old code.

**Files:**
- Create: `engine/bin/replay_fixture.js`
- Create: `engine/test/engine_replay.test.js`
- Modify: `engine/test/replay_helpers.js`

**Acceptance Criteria:**
- [ ] `node engine/bin/replay_fixture.js <db> [--out <file>] [--repo <dir>] [--kept]`: `--out` defaults to `engine/test/fixtures/decide_replay.json`, `--repo` to the repo the script is in
- [ ] it refuses a database inside the engine's state dir: when `path.resolve(<db>)` is under `paths.engineDir()` it prints `replay_fixture: give a copy, not the live database` and exits 2 without opening the file
- [ ] `tracked(path)` is true when `git -C <repo> ls-tree -r --name-only <ref>` of the spec's plan ref lists the path (§9: tracked in this repo at the plan's revision)
- [ ] the fixture is `{version: 1, made: {decisions, specs, max_seq, refs: {"origin/main": n, other: n}, retry: {recorded: n, default: n}}, kept: [...], specs: [{spec, ref, tasks, jobs, retry, events, commands}]}`: cleaned inputs as Task 4 produces them, `kept` the cleaner's `kept()`, and `commands[i]` the old code's answer to decision `i` **on the cleaned input**, as a command array or `{threw: "<message>"}`, after a JSON round trip
- [ ] before writing, for every decision the script compares `skeleton` of the old code's answer on the raw input with `skeleton` of its answer on the cleaned input; one difference exits 1 naming the spec's position and the `seq`, and writes nothing
- [ ] `check` of the cleaned inputs must return `[]` before the file is written; otherwise exit 1 listing each `at` (never the value)
- [ ] no date or host is in the file; two runs on the same database give byte-identical files; the file has one line per task, job, event and command list, so a later diff is per decision
- [ ] on success it prints one line: `replay_fixture: <decisions> decisions, <specs> specs, <n> plans from origin/main, <n> elsewhere; retry rows recorded for <n> specs, defaults for <n>; wrote <file> (<bytes> bytes)`; with `--kept` it also prints each kept string on its own line
- [ ] a spec with no plan makes it exit 1 with `replay: no plan for spec …` and write nothing
- [ ] `replay_helpers.js` gains `FIXTURE` and `decisions(specInputs)` (Interfaces); `decisions` gives decision `i` the events `0..i`, as `stateFor` does
- [ ] `engine_replay.test.js`, on a fixture the test makes from `syntheticDb` by running the script as a child process: `check` is `[]`; every stored command list equals the old code's answer (`sameStored`); the three failure exits above
- [ ] `engine_replay.test.js`, on the committed fixture at `FIXTURE`: the same two checks. While the file does not exist the test is skipped with the message `no fixture yet: Task 6 commits it` (Task 9 turns that into a failure)
- [ ] the string-check tests print how many strings and keys they looked at (`# string check: <n> strings, <n> keys, 0 outside the shapes`) and fail when that count is 0, so an empty fixture cannot pass
- [ ] the script and the tests print no recorded text: an error names positions and `seq` numbers only

**Verify:** `(cd engine && node --test test/engine_replay.test.js)` → exit 0, `# fail 0` (today: `Could not find 'test/engine_replay.test.js'`)

**Steps:**

- [ ] **Step 1: Add `FIXTURE` and `decisions` to `engine/test/replay_helpers.js`** (Task 3 created the file; keep `syntheticDb` as it is).
- [ ] **Step 2: Write the tests.** Names:
  - `the script writes a fixture from a synthetic database` (summary line matched with a regular expression; `made.decisions` equals the number of input events).
  - `the fixture passes the string check` and `the old code returns the stored commands`.
  - `two runs give the same bytes`.
  - `a cleaning that changes a decision stops the script`: run with the env var `REPLAY_FIXTURE_TEST_BREAK=severity` set, which makes the script tokenise the `severity` field (a test-only switch in the script, named so) → exit 1, stderr names a `seq`, no file. Mutation: delete the skeleton comparison → this test fails.
  - `a database in the engine dir is refused`: the child runs with `TC_ENGINE_DIR` set to the temp dir that holds the database (`paths.engineDir()` returns that variable when set, engine/lib/engine/paths.js:7-9). Mutation: remove the guard → this test fails.
  - `a spec with no plan stops the script`.
  - `--kept lists the kept strings`.
  - `the committed fixture: string check and stored commands` (skipped while the file is absent).
- [ ] **Step 3: Run**; expected FAIL: the script does not exist.
- [ ] **Step 4: Implement `engine/bin/replay_fixture.js`** on `inputs` (Task 3), `cleaner`, `check`, `skeleton` (Task 4) and `require("../lib/engine/strategy/spec_driven").decide`. Start the file with `#!/usr/bin/env node` and `"use strict";` as `engine/bin/registry.js` does.
- [ ] **Step 5: Run** the Verify command, then `(cd engine && node --test test/engine_replay.test.js test/engine_replay_inputs.test.js test/engine_replay_clean.test.js)`; expected `# fail 0` in both. **Commit**

```bash
git add engine/bin/replay_fixture.js engine/test/engine_replay.test.js engine/test/replay_helpers.js
git commit -m "feat(engine): replay fixture script and the recorded replay test" -- engine/bin/replay_fixture.js engine/test/engine_replay.test.js engine/test/replay_helpers.js
```

```json:metadata
{"files": ["engine/bin/replay_fixture.js", "engine/test/engine_replay.test.js", "engine/test/replay_helpers.js"], "verifyCommand": "(cd engine && node --test test/engine_replay.test.js)", "acceptanceCriteria": ["CLI: <db> [--out <file>] [--repo <dir>] [--kept] with the stated defaults", "a database under paths.engineDir() is refused with exit 2 and is not opened", "tracked(path) means listed by git ls-tree at the spec's plan ref", "fixture shape {version, made, kept, specs:[{spec, ref, tasks, jobs, retry, events, commands}]} with commands the old code's answers on the cleaned input", "skeleton of the old code's answer on raw and cleaned input is compared per decision; a difference exits 1 naming position and seq and writes nothing", "check must be [] before writing; otherwise exit 1 listing each at, never the value", "no date or host; two runs byte-identical; one line per task, job, event and command list", "the one summary line; --kept prints each kept string", "a spec with no plan exits 1 and writes nothing", "replay_helpers.js gains FIXTURE and decisions", "on a synthetic fixture: check [], stored commands equal the old code's, the three failure exits", "on the committed fixture: the same two checks, skipped with a message while it is absent", "the string-check tests print how many strings and keys they looked at and fail on 0", "no recorded text in any output"], "modelTier": "standard", "oneDeliverable": "the test is the script's own test; the fixture replay it adds is the script's output read back"}
```

### Task 6: LEAD-RUN: generate and read the fixture

**Goal:** The cleaned fixture `engine/test/fixtures/decide_replay.json` is generated from a copy of the engine database, read by the lead, and committed.

**Files:**
- Create: `engine/test/fixtures/decide_replay.json`

**Acceptance Criteria:**
- [ ] the copy at `$HOME/.cache/agent-board/step-table/engine-copy.sqlite` passes `PRAGMA integrity_check` (`ok`); the live database is copied with `cp` and never opened
- [ ] the script's summary line shows at least 1,012 decisions from at least 25 specs (the count of 2026-12-22T16:26Z, §9); the lead records the line in the ledger
- [ ] the lead has read every line of `--kept` output and the fixture's `tasks` and a sample of its events, and found no recorded text; what was read is noted in the ledger
- [ ] `engine_replay.test.js` runs the committed-fixture test (not skipped) and passes
- [ ] the copy stays where it is for Task 11; it is not added to git (`git status --short` shows only the fixture)

**Verify:** `(test -s engine/test/fixtures/decide_replay.json && cd engine && node --test test/engine_replay.test.js test/engine_replay_clean.test.js)` → exit 0, `# fail 0`, `# skipped 0` (today exit 1: the fixture does not exist)

**Steps:**

- [ ] **Step 1: Copy.** The planner did not run this step on the real database (teammates may not); the same lines ran in zsh with `HOME` set to a scratch dir holding a WAL database, copied its three files and gave `ok`. No glob qualifier is used: the agents' zsh has `nobareglobqual`, so `*(N)` matches nothing.

```zsh
mkdir -p "$HOME/.cache/agent-board/step-table"
for f in "$HOME"/.local/state/agent-board/engine/agent-board.sqlite*; do cp "$f" "$HOME/.cache/agent-board/step-table/engine-copy${f#$HOME/.local/state/agent-board/engine/agent-board}"; done
sqlite3 "$HOME/.cache/agent-board/step-table/engine-copy.sqlite" "PRAGMA integrity_check"
```

Expected: `ok`. If it is not, copy again (the engine wrote during the copy).

- [ ] **Step 2: Count** (the command of §9).

```zsh
sqlite3 "$HOME/.cache/agent-board/step-table/engine-copy.sqlite" "SELECT count(*), count(DISTINCT spec), max(seq) FROM events WHERE kind IN ('spec_started','stale_result','job_done','job_failed','check_result','architect_decision','integrated','signal')"
```

Expected: at least `1012|25|16402`.

- [ ] **Step 3: Generate.** `git fetch origin` first, so `origin/main` has every merged plan.

```zsh
node engine/bin/replay_fixture.js "$HOME/.cache/agent-board/step-table/engine-copy.sqlite" --kept
```

Expected: the summary line, then the kept strings. A `replay: no plan for spec …` exit means that spec's plan is on no ref: fetch its branch or stop and decide; never skip the spec.

- [ ] **Step 4: Read.** Every kept string is a repo path, a spec id or job id of this repo, or a step. Then read the fixture: `tasks` of every spec, and events of at least three specs end to end. Anything that is recorded prose stops the task: fix the cleaner (a Task 4 follow-up with a new bypass test), regenerate.

- [ ] **Step 5: Run** the Verify command. **Commit**

```bash
git add engine/test/fixtures/decide_replay.json
git commit -m "test(engine): recorded decide replay fixture (cleaned)" -- engine/test/fixtures/decide_replay.json
```

```json:metadata
{"files": ["engine/test/fixtures/decide_replay.json"], "verifyCommand": "(test -s engine/test/fixtures/decide_replay.json && cd engine && node --test test/engine_replay.test.js test/engine_replay_clean.test.js)", "acceptanceCriteria": ["the copy passes PRAGMA integrity_check; the live database is copied with cp and never opened", "the summary line shows at least 1,012 decisions from at least 25 specs and is recorded in the ledger", "the lead has read every --kept line, the fixture's tasks and a sample of events, and found no recorded text", "engine_replay.test.js runs the committed-fixture test, not skipped, and passes", "the copy stays for Task 11 and is not added to git"], "modelTier": "standard", "leadOnly": true}
```

### Task 7: the step table, its rules and its runner

**Goal:** `table_driven.js` returns, for every input, the commands `spec_driven.js` returns, in the same order, by running the 99 rows of spec §8 through the runner of spec §6.

**Constraints:**
- Three new files in `engine/lib/engine/strategy/`, as §6: `step_table.js` is data only (strings, lists of strings, `undefined`; no `require`, no function); `step_rules.js` holds the named conditions, changes and command builders; `table_driven.js` holds the runner, `decide` and `fired`.
- The rows are the 99 of §8: the same ids, the same order inside each of the 16 points (`spec_started` 1, `stale_result` 2, `advance` 6, `fix_round` 3, `check_result` 5, `after_green` 5, `job_done` 14, `after_worker` 5, `after_verdict` 8, `job_failed` 8, `integrated` 5, `ci_red` 5, `architect_decision` 6, `proceed` 9, `retry_higher` 9, `signal` 8). Not left to you: the row list and its order, and that guards read model fields and never a label (§13). Left to you: every body and every name other than the row ids.
- The runner is §6's, with `then` meaning stop (`undefined`), `"next"`, or a point name; `out` before `set`. A shared point never reads the event's own fields: the row that goes to it sets its inputs by name.
- `decide` is the same fold as L451-459: a new model, every earlier event (skipping a row with the new event's own `seq`), then the new event; only the new event's commands are returned. Kept as code outside the rows (§8, last paragraph): the two event forms (L439-444), an unknown event kind returns `[]`, lead-only tasks are not in the model, a tier that is not one of three counts as standard.
- `clean` (dropping `null` and `undefined`) applies only to `start_job`, `escalate`, the `deferred` log and the `refused` log. `record_ruling` with `cost_if_wrong: null` keeps the key; `set_state done` keeps `outcome: undefined`.
- The four traps the builder check found, each with the input that shows it:
  - `ci.fix`: `round` is the count after the increment, and the ask is tested before the count (§8). No tasks, no earlier events, `integrated` `{outcome: "ci_red", url: "u", checks: ["a"]}` → `round: 1`. With one `ci_fix` already started the same event starts a second (`round: 2`); only the third red result parks.
  - `review.read` works out the covered tasks once, before `review.verdict` changes `held` and `reviewed`.
  - `done.patch_applied` is `applied === true`: `applied: 1` starts `implement` with `patch_failed`.
  - `proceed.verify_red` goes to `after_green` with no diff, whatever `changed` the event carries.
- A missing retry row throws the old message, `spec_driven:` prefix included, at the same input (L92).
- The old file is not edited. Import what it exports (L461); copy the six it does not export (`WORKERS`, `VERDICTS`, `CI_FIX_MAX`, `RETRY_ALIAS`, `BLOCKING`, `TESTS_RED_BEFORE`) into `step_rules.js`.
- `table_driven.js` exports `decide`, `fired(state, event)` and the old file's other exports under the same names (`batchable`, `selfApplies`, `BOUNCE_MAX_LINES`, `BATCH_MAX`, `BATCH_EXCLUDE`, `RESUME_FIX_ROUNDS`, `SMALL_FIX`, `TIERS`, `CASES`), so the three existing test files run on it unchanged.
- Pure: no I/O, no clock, nothing kept between calls. `plan_patch` is loaded on first use, as the old file does (L20-22).
- Labels are Task 8's. Keep §6's `label(m, a, row.to)` call in the runner and leave every row without `to`; do not write `where`.
- The bugs of §12 are kept. A difference from the old code is fixed in the new files only (Global Constraints).
- The three wrapper files are two lines each: `process.env.ENGINE_STRATEGY = "table_driven";` then `require("./engine_strategy.test.js");` (and the same for `engine_strategy_review_skip.test.js` and `engine_strategy_self_apply.test.js`). The planner ran such a wrapper from a scratch dir: the 7 self-apply tests registered and ran.
- `engine_step_table.test.js` starts with the line `// tier: fast` and runs in under 2 seconds.
- Commit: `feat(engine): step table strategy (table, rules, runner)`, path-scoped to the files below.

**Files:**
- Create: `engine/lib/engine/strategy/step_table.js`
- Create: `engine/lib/engine/strategy/step_rules.js`
- Create: `engine/lib/engine/strategy/table_driven.js`
- Create: `engine/test/engine_step_table.test.js`
- Create: `engine/test/engine_strategy_table.test.js`
- Create: `engine/test/engine_strategy_review_skip_table.test.js`
- Create: `engine/test/engine_strategy_self_apply_table.test.js`
- Modify: `engine/test/engine_generated.test.js`

**Acceptance Criteria:**
- [ ] `engine_step_table.test.js` holds the 99 row ids by point, in §8's order, and asserts `TABLE` has exactly those points and ids in that order; ids are unique. Mutation: swap `ci.ask` and `ci.count` in the table → this test fails
- [ ] every name in a row's `when` (with or without a leading `!`), `out` and `set` exists in `step_rules.js`, and every exported condition, change and builder is used by at least one row. Mutation: misspell one `out` name in a row → fails
- [ ] every `then` is `undefined`, `"next"` or a point of `TABLE`; every point ends with a row that has no `when` and whose `then` is not `"next"`. Mutation: give `adv.wait` a `when` → fails
- [ ] `step_table.js` has no `require` and its rows hold only strings, arrays of strings and `undefined`; the `require` lists are pinned: `step_table.js` `[]`, `step_rules.js` `["../evidence", "../policy", "./spec_driven"]`, `table_driven.js` `["./spec_driven", "./step_rules", "./step_table"]` (adjust the last two only with a stated reason; `plan_patch` stays out of the list by being loaded on first use). Mutation: add `require("node:fs")` to `step_rules.js` → fails
- [ ] the six copied constants equal the old file's: the test reads `spec_driven.js` as text, takes each `const NAME = …;` line and compares its evaluated value with `step_rules.js`'s export. Mutation: change `CI_FIX_MAX` to 3 in `step_rules.js` → fails
- [ ] the four traps each have a test with the input given under Constraints, asserting the old code's commands
- [ ] `decide keeps nothing between calls`: the same frozen input twice gives deep-equal results, and deciding another spec's history in between does not change the second result. Mutation: keep the model in a module variable → fails
- [ ] `fired(state, event)` returns the ids of the rows that fired for `event` only, in order: for `spec_started` on a one-task plan it is `["start.check"]`, and for the `stale_result` that follows (`stale: false`) it is `["stale.fresh", "adv.next_task"]`
- [ ] the three wrapper files pass: the 74 existing tests, unchanged, against `table_driven`
- [ ] `engine_generated.test.js` gains `the table returns what the old code returns over every seed` (`step = (s, e) => same(old.decide, table.decide, s, e)` over `SEEDS`): 0 differences. No seed is removed and `SEEDS` is not shortened to pass
- [ ] `git diff --stat` for `engine/lib/engine/strategy/spec_driven.js`, `engine/lib/engine/core.js` and `engine/lib/engine/bounce.js` is empty
- [ ] the report lists every place where the row words of §8 and the code disagreed and which one the table follows (the code), for the lead

**Verify:** `(cd engine && node --test --test-timeout=120000 test/engine_step_table.test.js test/engine_strategy_table.test.js test/engine_strategy_review_skip_table.test.js test/engine_strategy_self_apply_table.test.js test/engine_generated.test.js)` → exit 0, `# fail 0` (today: `Could not find` the four new files)

```json:metadata
{"files": ["engine/lib/engine/strategy/step_table.js", "engine/lib/engine/strategy/step_rules.js", "engine/lib/engine/strategy/table_driven.js", "engine/test/engine_step_table.test.js", "engine/test/engine_strategy_table.test.js", "engine/test/engine_strategy_review_skip_table.test.js", "engine/test/engine_strategy_self_apply_table.test.js", "engine/test/engine_generated.test.js"], "verifyCommand": "(cd engine && node --test --test-timeout=120000 test/engine_step_table.test.js test/engine_strategy_table.test.js test/engine_strategy_review_skip_table.test.js test/engine_strategy_self_apply_table.test.js test/engine_generated.test.js)", "acceptanceCriteria": ["engine_step_table.test.js holds the 99 row ids by point in spec order and TABLE matches; ids unique", "every name in when, out and set exists in step_rules.js and every exported rule is used", "every then is undefined, next or a point; every point ends with a row without when that stops", "step_table.js is data only; the three require lists are pinned", "the six copied constants equal the old file's source values", "the four traps each have a test: ci.fix round, review.read, applied === true, proceed.verify_red with no diff", "decide keeps nothing between calls", "fired(state, event) returns the row ids of the event only, in order", "the three wrapper files pass: 74 existing tests against table_driven", "engine_generated.test.js: the table returns what the old code returns over every seed, 0 differences, no seed removed", "spec_driven.js, core.js and bounce.js are unchanged", "the report lists every disagreement between section 8's words and the code"], "modelTier": "frontier"}
```

### Task 8: step labels and where(state)

**Goal:** Every row that moves a task or the spec writes a step label, and `where(state)` returns the labels and the last row that fired, tested on 12 written-out histories.

**Files:**
- Modify: `engine/lib/engine/strategy/step_table.js`
- Modify: `engine/lib/engine/strategy/step_rules.js`
- Modify: `engine/lib/engine/strategy/table_driven.js`
- Modify: `engine/test/engine_step_table.test.js`
- Create: `engine/test/engine_where.test.js`

**Acceptance Criteria:**
- [ ] `where(state)` folds the whole of `state.events` and returns `{spec, tasks, row}`: `spec` a spec label or `null` when no row has set one, `tasks` an object from each task's number as a string to its label, lead-only tasks absent, `row` the id of the last row that fired or `null`. It is exported by `table_driven.js`, is pure, and never throws on an event for a task the plan does not have
- [ ] task labels are exactly `waiting`, `applying`, `implementing`, `checking`, `bouncing`, `held`, `in_review`, `fixing`, `passed`, `architect`; spec labels exactly `stale_check`, `refreshing`, `tasks`, `final_review`, `fix_wave`, `re_review`, `integrating`, `ci_fix`, `asking`, `architect`, `done` (§13). Every task starts as `waiting`
- [ ] meaning of each label, which decides the `to` of every row: `applying` a `self_apply` job was started; `implementing` an `implement` job was started; `checking` its check was asked for; `bouncing` a fix for a red check was started; `held` green and waiting for a review to start; `in_review` a review job that covers it was started; `fixing` a fix round was started; `passed`; `architect` the task's case was escalated. Spec: `stale_check` the stale check was asked for; `refreshing`; `tasks` a task-level job or check is the newest thing started; `final_review`, `fix_wave`, `re_review` that job was started; `integrating` an integrate was requested; `ci_fix` a `ci_fix` job was started; `asking` the strategy parked; `architect` a case was escalated; `done`
- [ ] a row with one subject sets it with `to` (a bare label, as §6 shows); a row that touches several tasks, or a task and the spec, sets them through a change in `set` whose name starts with `label_` (§9b)
- [ ] guards do not read labels: no function used in a `when` reads the labels record. The test checks it by running the comparison of Task 7 again (labels on, 0 differences) and by a source check that the conditions' object in `step_rules.js` never mentions the labels field's name. Mutation: make one condition read a label → the source check fails
- [ ] `engine_step_table.test.js` gains: every label a row writes is in the two lists and every label of the two lists is written by at least one row; every row whose `out` is not empty has a `to` or a `label_` change, except rows in a short `NO_LABEL` list with a reason each (rows that only log). Mutation: remove `to` from `check.red_fix` → fails
- [ ] `engine_where.test.js` starts with `// tier: fast`, runs in under 2 seconds, and holds the 12 histories of Step 1 with their expected results; together they use every one of the 21 labels at least once, and the test asserts that count
- [ ] no command changes: the Verify of Task 7 still passes

**Verify:** `(cd engine && node --test test/engine_where.test.js test/engine_step_table.test.js)` → exit 0, `# fail 0` (today: `Could not find` both files)

**Steps:**

- [ ] **Step 1: Write `engine/test/engine_where.test.js`.** Build histories with a small harness like engine_strategy.test.js:45-60 on `table_driven` (default retry table: `bounce.max_attempts` is 3 and `fix_round.max_attempts` is 5, engine/lib/engine/policy.js:87-88). `S` is a standard task, `M` a mechanical one, `P` a mechanical one with `patch` and `verifyCommand`. Expected `where` after the last event:

| # | History | spec | tasks | row |
|---|---|---|---|---|
| 1 | plan `S`; no events | `null` | 1 `waiting` | `null` |
| 2 | plan `S`; `spec_started` | `stale_check` | 1 `waiting` | `start.check` |
| 3 | 2, then `stale_result` stale | `refreshing` | 1 `waiting` | `stale.refresh` |
| 4 | plan `S`,`S`; started, `stale_result` fresh | `tasks` | 1 `implementing`, 2 `waiting` | `adv.next_task` |
| 5 | 4, then `job_done` of implement 1 | `tasks` | 1 `checking`, 2 `waiting` | `worker.task` |
| 6 | 5, then a red `check_result` for 1 | `tasks` | 1 `bouncing` | `check.red_fix` |
| 7 | 6, then the fix's `job_done` and a red check, twice more (the third red check escalates) | `architect` | 1 `architect` | `check.red_architect` |
| 8 | plan `M`,`M`; 1 implemented and green | `tasks` | 1 `held`, 2 `implementing` | `adv.next_task` |
| 9 | 8, then 2 implemented and green; then the review's `job_done` with one `important` finding on task 1 | `tasks` | 1 `fixing`, 2 `passed` | `fix.round_resume` (after the green check alone: both `in_review`, row `adv.review_held`; assert that too) |
| 10 | plan `P`; started fresh (assert 1 `applying`, row `adv.next_patch`); `job_done` `applied: true`, `changed: ["src/f1.js"]`; review passes | `final_review` | 1 `passed` | `adv.final_review` |
| 11 | 10, then `final_review` done with an `important` finding (assert spec `fix_wave`, row `final.findings`); `fix_wave` done (spec `re_review`, row `worker.fix_wave`); `re_review` passes (spec `integrating`, row `verdict.clean`); `integrated` `ci_red` (spec `ci_fix`, row `ci.fix`); `ci_fix` done; `ci_red` again; `ci_fix` done; `ci_red` a third time | `asking` | 1 `passed` | `ci.ask` |
| 12 | plan `S` plus a lead-only task 2; through its review and a passing final review to integrate; `integrated` `merged`; then a `check_result` for task 9, which the plan does not have | `done` | 1 `passed` (no key `2`) | `check.no_task` |

  These values are read from §8 by the planner and were not run. If one disagrees with the table as built, print `fired` for that event and compare with §8: when the table follows §8, the expectation here is wrong; say so in the report and correct the expectation. Never change a row, its order or a guard to fit this table.

- [ ] **Step 2: Run** `(cd engine && node --test test/engine_where.test.js)`; expected FAIL: `where is not a function`.
- [ ] **Step 3: Add `to` and the `label_` changes to the rows, and `where(state)` to `table_driven.js`.** The labels live in their own record on the model (for example `m.steps = { spec: null, tasks: new Map() }`); `label(m, a, to)` writes a task label when the row has a task subject and `to` is a task label, else the spec label. `architect` is in both lists: the rows that escalate with a task set both through a `label_` change.
- [ ] **Step 4: Add the label tests to `engine/test/engine_step_table.test.js`** (criteria above).
- [ ] **Step 5: Run** the Verify command, then Task 7's Verify command; expected `# fail 0` in both. **Commit**

```bash
git add engine/lib/engine/strategy/step_table.js engine/lib/engine/strategy/step_rules.js engine/lib/engine/strategy/table_driven.js engine/test/engine_step_table.test.js engine/test/engine_where.test.js
git commit -m "feat(engine): step labels and where(state) for the step table" -- engine/lib/engine/strategy/step_table.js engine/lib/engine/strategy/step_rules.js engine/lib/engine/strategy/table_driven.js engine/test/engine_step_table.test.js engine/test/engine_where.test.js
```

```json:metadata
{"files": ["engine/lib/engine/strategy/step_table.js", "engine/lib/engine/strategy/step_rules.js", "engine/lib/engine/strategy/table_driven.js", "engine/test/engine_step_table.test.js", "engine/test/engine_where.test.js"], "verifyCommand": "(cd engine && node --test test/engine_where.test.js test/engine_step_table.test.js)", "acceptanceCriteria": ["where(state) folds the whole history and returns {spec, tasks, row}; lead-only tasks absent; never throws on an unknown task", "task and spec labels are exactly the two lists of spec section 13; every task starts as waiting", "each label has the stated meaning, which decides each row's to", "one subject: to; several tasks or a task and the spec: a label_ change in set", "guards do not read labels: comparison of Task 7 still 0 differences, and a source check", "engine_step_table.test.js: labels written are in the lists, every listed label is written, every row with out has a label unless in NO_LABEL with a reason", "engine_where.test.js is tier fast, under 2 seconds, holds the 12 histories and asserts all 21 labels are used", "no command changes: Task 7's Verify still passes"], "modelTier": "standard", "oneDeliverable": "where(state) is the only reader of the labels; the labels have no test without it"}
```

### Task 9: recorded and raw replay against the table

**Goal:** `engine_replay.test.js` compares the table with the old code on every recorded decision, strictly in memory and against the stored commands, and can do the same on a raw database copy named by `ENGINE_REPLAY_DB`.

**Files:**
- Modify: `engine/test/engine_replay.test.js`
- Modify: `engine/test/replay_helpers.js`

**Acceptance Criteria:**
- [ ] on the fixture at `FIXTURE`, for every decision: `same(old.decide, table.decide, state, event)` (strict, in memory), `sameStored(table.decide, …, stored)` and `sameStored(old.decide, …, stored)`. One difference fails, naming the spec's position in the fixture and the `seq`, never recorded text
- [ ] the fixture must exist: with `ENGINE_REPLAY_FIXTURE` unset and no file at the default path the test fails with `no fixture at <path>`; the skip of Task 5 is gone. With `ENGINE_REPLAY_FIXTURE=<file>` the same tests read that file (§9). Mutation: point `ENGINE_REPLAY_FIXTURE` at a path that does not exist → the run fails, not skips
- [ ] the test prints `# recorded replay: <decisions> decisions, <specs> specs, 0 differences` as a diagnostic, and asserts `decisions` equals the fixture's `made.decisions`, so an empty or cut fixture cannot pass
- [ ] the raw replay is one function used twice: on `syntheticDb` in every run, and on `process.env.ENGINE_REPLAY_DB` when it is set (`inputs(db, {repo})`, then `same(old.decide, table.decide, …)` per decision on the raw, uncleaned input). When the variable is unset that one test is skipped with `ENGINE_REPLAY_DB is not set`. When set it prints `# raw replay: <decisions> decisions, <specs> specs, 0 differences`; a failure names the spec's position and `seq` only
- [ ] the raw path refuses a database under `paths.engineDir()` with the message of Task 5
- [ ] mutation for the comparison itself, run by the implementer and reverted: in `step_table.js` make `done.worker` go to `advance` instead of `after_worker` → the recorded replay fails at a `job_done` of an `implement` job and names its `seq`
- [ ] the file finishes in about a minute or less

**Verify:** `(cd engine && node --test test/engine_replay.test.js)` → exit 0, `# fail 0`, the line `# recorded replay: … 0 differences` (today: `Could not find 'test/engine_replay.test.js'`; after Task 5 it passes without that line)

**Steps:**

- [ ] **Step 1: Write the tests** (names): `the table equals the old code on every recorded decision`, `the table returns the stored commands`, `the fixture is required`, `raw replay on a synthetic database`, `raw replay on ENGINE_REPLAY_DB`, `the raw replay refuses the live database`.
- [ ] **Step 2: Run**; expected FAIL on the new tests only if the table differs; the `fixture is required` test fails until the skip is removed.
- [ ] **Step 3: Implement**: a `rawReplay(dbFile, repo, oldDecide, newDecide)` in `engine/test/replay_helpers.js` returning `{decisions, specs}`; remove the skip.
- [ ] **Step 4: Run the mutation** of the criteria, see the failure, revert it (`git diff --stat engine/lib` must be empty afterwards).
- [ ] **Step 5: Run** the Verify command; expected `# fail 0` and the diagnostic line. A difference here is a table bug: report it to the lead with the `seq`; do not edit the fixture or the old code. **Commit**

```bash
git add engine/test/engine_replay.test.js engine/test/replay_helpers.js
git commit -m "test(engine): recorded and raw replay of the step table against the old strategy" -- engine/test/engine_replay.test.js engine/test/replay_helpers.js
```

```json:metadata
{"files": ["engine/test/engine_replay.test.js", "engine/test/replay_helpers.js"], "verifyCommand": "(cd engine && node --test test/engine_replay.test.js)", "acceptanceCriteria": ["per recorded decision: same(old, table) strict in memory, sameStored(table) and sameStored(old); a difference names position and seq only", "the fixture is required: a missing file fails, ENGINE_REPLAY_FIXTURE points the same tests elsewhere", "prints # recorded replay: <decisions> decisions, <specs> specs, 0 differences and asserts the count equals made.decisions", "raw replay is one function: on syntheticDb always, on ENGINE_REPLAY_DB when set, skipped with a message when unset; prints # raw replay: … 0 differences", "the raw path refuses a database under paths.engineDir()", "mutation run and reverted: done.worker to advance makes the recorded replay fail naming a seq", "the file finishes in about a minute or less"], "modelTier": "standard", "oneDeliverable": "recorded and raw replay are the same comparison over two sources of the same inputs"}
```

### Task 10: every row fires: the row count

**Goal:** `engine_generated.test.js` fails when any of the 99 rows has no row hit from recorded plus generated decisions.

**Files:**
- Modify: `engine/test/engine_generated.test.js`
- Modify: `engine/test/strategy_histories.js`

**Acceptance Criteria:**
- [ ] the test counts row hits (Global Constraints, Metric definitions) per row id and per source: `generated` over `SEEDS`, `recorded` over the fixture at `FIXTURE`, using `fired(state, event)` of `table_driven`
- [ ] every row id of `TABLE` has at least one hit from the two sources together, or is in `NO_HIT`, an object from row id to the reason it cannot fire. The test fails when a row in `NO_HIT` has a hit, so the list cannot go stale. Aim for an empty list; a row is added only with a reason that cites the code line that makes it unreachable
- [ ] `fix.exhausted`, `proceed.fix_rounds`, `merge.tests_red` and `proceed.tests_red` each have at least one generated hit (§10: their cases have no recorded decision)
- [ ] the test prints, as diagnostics, `# rows: 99, with generated hits <n>, with recorded hits <n>, with neither <n>` and one line per row that only one source reaches; the verdict states its scope: it is about the fixed seeds and the committed fixture, not about every possible history
- [ ] when a row has no hit, the generator is extended in `strategy_histories.js` (a new draw, a new noise case) until it has; `SEEDS` and the `REACH` test keep passing, and the comparison test still shows 0 differences
- [ ] the file still finishes in about a minute or less
- [ ] the coverage view of §10 is run once and its two numbers are in the report: `(cd engine && node --test --experimental-test-coverage --test-reporter=spec --test-timeout=300000 test/engine_generated.test.js)`, the line and branch percentages of `spec_driven.js` in its table

**Verify:** `(cd engine && node --test --test-timeout=120000 test/engine_generated.test.js)` → exit 0, `# fail 0`, the line `# rows: 99, …, with neither 0` (or the count of `NO_HIT`) (today: `Could not find 'test/engine_generated.test.js'`; after Task 7 it passes without the `# rows:` line)

**Steps:**

- [ ] **Step 1: Write the test** `every row fires in a recorded or a generated decision` and `the four rows with no recorded case have generated hits`. Mutation: remove the small-limit retry draw from the generator → `fix.exhausted` has no hit and both tests fail.
- [ ] **Step 2: Run** the Verify command and read the rows with no hit.
- [ ] **Step 3: Extend the generator** for each such row, or add it to `NO_HIT` with its reason. Typical gaps: `retry.top` (a job already on `frontier`), `signal.ci_count` (approve after the `ci_red` ask), `done.ci_fix_again` (the same `ci_fix` `job_done` twice), `proceed.failed_other` (a `failed_twice` case for a job that is neither worker nor reviewer, such as `self_apply`), `failed.no_retry_blocked`.
- [ ] **Step 4: Run** the Verify command, then the coverage command of the criteria; note the two percentages. **Commit**

```bash
git add engine/test/engine_generated.test.js engine/test/strategy_histories.js
git commit -m "test(engine): every step table row fires in a recorded or generated decision" -- engine/test/engine_generated.test.js engine/test/strategy_histories.js
```

```json:metadata
{"files": ["engine/test/engine_generated.test.js", "engine/test/strategy_histories.js"], "verifyCommand": "(cd engine && node --test --test-timeout=120000 test/engine_generated.test.js)", "acceptanceCriteria": ["row hits are counted per row id and per source with fired(state, event), as the Metric definitions say", "every row of TABLE has a hit or is in NO_HIT with a reason; a NO_HIT row that fires fails the test", "fix.exhausted, proceed.fix_rounds, merge.tests_red and proceed.tests_red each have a generated hit", "prints # rows: 99, with generated hits <n>, with recorded hits <n>, with neither <n>, and states the verdict's scope", "a row with no hit is reached by extending the generator; REACH and the comparison still pass", "the file finishes in about a minute or less", "the coverage view is run once and its line and branch percentages for spec_driven.js are in the report"], "modelTier": "standard"}
```

### Task 11: LEAD-RUN: the raw replay

**Goal:** The table and the old code return the same commands for every decision of the raw database copy, with no cleaning in between.

**Files:**
- Test: `engine/test/engine_replay.test.js`

**Acceptance Criteria:**
- [ ] the run uses the copy of Task 6, or a newer copy made the same way; the diagnostic line reads `# raw replay: <decisions> decisions, <specs> specs, 0 differences` with at least 1,012 decisions and 25 specs
- [ ] the line is recorded in the ledger with the copy's highest `seq`; nothing is committed
- [ ] a difference stops the plan before Task 12: it goes back to Task 7's files as a fix, with the `seq`, and Tasks 9, 10 and 11 are run again

**Verify:** `(cd engine && ENGINE_REPLAY_DB="$HOME/.cache/agent-board/step-table/engine-copy.sqlite" node --test --test-reporter=tap test/engine_replay.test.js 2>&1 | grep -E '^# raw replay: [0-9]+ decisions, [0-9]+ specs, 0 differences')` → exit 0 and the line (today exit 1: no test file, no copy)

**Steps:**

- [ ] **Step 1: Run** the Verify command. The planner checked on a scratch test that a `t.diagnostic` line appears as `# …` under the tap reporter and that the `grep` exits 0 on it.
- [ ] **Step 2: Run the whole file once more without the `grep`** and read `# fail 0` and `# skipped 0`.

```json:metadata
{"files": ["engine/test/engine_replay.test.js"], "verifyCommand": "(cd engine && ENGINE_REPLAY_DB=\"$HOME/.cache/agent-board/step-table/engine-copy.sqlite\" node --test --test-reporter=tap test/engine_replay.test.js 2>&1 | grep -E '^# raw replay: [0-9]+ decisions, [0-9]+ specs, 0 differences')", "acceptanceCriteria": ["the run uses the copy of Task 6 or a newer one; the line shows at least 1,012 decisions, 25 specs and 0 differences", "the line and the copy's highest seq are recorded in the ledger; nothing is committed", "a difference stops the plan before Task 12 and goes back to Task 7's files"], "modelTier": "standard", "leadOnly": true}
```

### Task 12: LEAD-RUN: the switch commit

**Goal:** The core requires `./strategy/table_driven` in place of `./strategy/spec_driven`, in a commit of its own that changes one line.

**Files:**
- Modify: `engine/lib/engine/core.js:52`

**Acceptance Criteria:**
- [ ] before the commit: Tasks 1 to 11 are complete; the branch is pushed and its pull request's checks are green (`gh pr checks`); Task 11's line shows 0 differences
- [ ] the commit changes exactly one line of one file: `const specDriven = require("./strategy/spec_driven");` becomes `const specDriven = require("./strategy/table_driven");` (`git show --stat HEAD` says `1 file changed, 1 insertion(+), 1 deletion(-)`)
- [ ] after the commit: the engine suite passes in the worktree, run as `tmux-ctl run -t 900 tests "(cd /Users/francisco.ruiz/agent-board/.claude/worktrees/engine-step-table && zsh tools/tests/all.zsh --suite engine); echo rc=$?"`, verdict read from the runner's summary line; then the push, and the pull request's checks are green again
- [ ] nothing restarts the live engine, pulls the live checkout or touches the K2 worktree. The switch takes effect only when the live checkout has the commit and the engine is restarted, on the user's word. Undo is a revert of this one commit and a restart (§11)
- [ ] the old file stays; S3 b's plan deletes it (§11)

**Verify:** `grep -c 'const specDriven = require("./strategy/table_driven");' engine/lib/engine/core.js` → `1` (today `0`, exit 1)

**Steps:**

- [ ] **Step 1: Check the gates** of the first criterion.
- [ ] **Step 2: Edit line 52** of `engine/lib/engine/core.js` as the second criterion says.
- [ ] **Step 3: Run** the Verify command, then the engine suite of the third criterion.
- [ ] **Step 4: Commit**, then push.

```bash
git add engine/lib/engine/core.js
git commit -m "feat(engine): the core runs the step table strategy" -- engine/lib/engine/core.js
```

```json:metadata
{"files": ["engine/lib/engine/core.js"], "verifyCommand": "grep -c 'const specDriven = require(\"./strategy/table_driven\");' engine/lib/engine/core.js", "acceptanceCriteria": ["before the commit: Tasks 1 to 11 complete, the pull request's checks green, the raw replay at 0 differences", "the commit changes exactly one line of core.js", "after the commit the engine suite passes in the worktree and the pull request's checks are green again", "nothing restarts the live engine, pulls the live checkout or touches the K2 worktree", "the old file stays; S3 b's plan deletes it"], "modelTier": "mechanical", "leadOnly": true}
```
