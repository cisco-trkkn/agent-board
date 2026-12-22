# Engine step table: design

Date: 2026-12-22. Status: approved by the user on Discord (2026-12-22T17:58Z, as relayed in the lead's planning brief).
Approach A, chosen by the user on Discord (2026-12-22T16:24Z). The user also said the cleaned fixture may go in the
public repo after the lead has read it (answer 14A, 2026-12-22T17:56Z; section 9).

In this doc `L123` means `engine/lib/engine/strategy/spec_driven.js` line 123, and `core:123` means
`engine/lib/engine/core.js` line 123, both at commit `c450b517`. Items marked **(my call)** are the designer's; **(lead's call)** are the lead's, made after the builder check.
The builder check compared all 96 rows of the first draft with the code by reading and found none that differ.

## 1. Intent and why

The engine decides every next step in `decide(state, event)` (L451-459). The rules are nested `if`s spread over 16
functions (L112-421). You cannot read where a spec is or what moves it on, and every new rule is one more `if`.

We replace those `if`s with one table of rows that the engine runs. What you read is what runs. Later rules (S3 b,
stop on no progress) become new rows. Behaviour stays exactly the same, and a replay check proves it.

## 2. Goals, non-goals, anti-goals

Goals
- One table holds every rule of today's `decide`. A small runner executes it.
- For every input, the new code returns the same commands as the old code, in the same order.
- The proof runs in CI: recorded inputs, generated histories, and a count of which rows fired.
- The table records a step name for each task and spec, ready for the board to show later.

Non-goals (each gets its own design)
- Showing the table on the board. The fixed set of about 6 specs. Stop on no progress. Honouring `blockedBy`.
  Lessons into planner briefs. S3 b's new rows.

Anti-goals
- No behaviour change, not even a bug fix. Bugs found are in section 12, kept as they are.
- No saved position. `decide` keeps working out the position from the history each time (L5-9).
- No new runtime dependency. No change to the core's side of the contract (`stateFor`, `expand`, `pump`).
- No recorded message text in the repo. The repo is public (`gh repo view --json visibility` answers `PUBLIC`).

## 3. Constraints

- `decide` is pure: no I/O, no clock, nothing kept between calls (L5). The new code keeps that.
- The core builds the input in `stateFor` (core:1213-1217): the spec row, the plan's tasks, the spec's job rows, the
  spec's earlier input events and the retry table. It calls `decide` in one place, `pump` (core:1563).
- The eight inputs are fixed by the core (core:77): `spec_started`, `stale_result`, `job_done`, `job_failed`,
  `check_result`, `architect_decision`, `integrated`, `signal`.
- `bounce.js` imports `BOUNCE_MAX_LINES` from the strategy file (bounce.js:4), and a test pins that file's `require`
  list (engine_strategy.test.js:790).
- S3 b lands after this and before the freeze, so this must stay small.

## 4. Approaches

- **A, a real table the engine runs (chosen by the user).** Rewrites the file that makes every decision. The replay
  check is the safety net.
- **B, keep the code and write the table beside it.** Low risk and quick. But two descriptions of one workflow, which
  can drift apart, and new rules still go into `if`s.
- **C, a state machine library.** Ready-made diagrams. But a new dependency at the engine's core, its saved state would
  compete with our event history, and the rewrite is larger than A.

## 5. How `decide` works today

1. `decide` builds an empty model (L58-82): one record per task, minus lead-only tasks (L62), plus spec-wide fields.
2. It replays every earlier event through `step` (L454-457), skipping a row with the new event's own `seq` (L455).
3. It runs `step` on the new event and returns its commands (L458). Commands from the replay are thrown away; only the
   model changes are kept.
4. `step` looks the event kind up in `HANDLERS` (L423-436). An unknown kind returns `[]` (L447-448).
5. An event is read in two forms, a database row or a flat object (L439-444).

A task has no step name today. Its position is spread over flags: `started`, `held`, `reviewed`, `passed`, `open`, and
the counters `reds` and `rounds` (L65-69). The model does not know which job is in flight.

The handlers share seven decision points: `advance` (L112), `fixRound` (L138), `afterGreen` (L146), `afterWorker`
(L176), `afterVerdict` (L184), and for architect rulings `proceed` (L315) and `retryHigher` (L349).

## 6. The table's shape

Three new files in `engine/lib/engine/strategy/`:
- `step_table.js`: the rows. Data only: strings and lists of strings.
- `step_rules.js`: the named conditions, model changes and command builders the rows refer to. Small pure functions.
- `table_driven.js`: the runner, `decide`, and `where`.

A row:

```js
{ id: "check.red_fix",         // unique name
  at: "check_result",          // the point it belongs to: an event kind or a shared point such as "advance"
  when: ["task_known", "!ok"], // conditions, all must hold; none means always
  out: ["fix_for_red"],        // command builders, in order
  set: [],                     // model changes, applied after out; a named change may also set labels
  to: "bouncing",              // the step label of the row's one task, or of the spec
  then: undefined }            // undefined = stop, "next" = go on to the next row, or the name of a point
```

The runner, in full:

```js
function run(point, m, a, out) {
  for (const row of TABLE[point]) {
    if (!holds(row.when, m, a)) continue;
    for (const o of row.out || []) out.push(...OUTS[o](m, a));
    for (const s of row.set || []) SETS[s](m, a);
    m.trace.push(row.id); label(m, a, row.to);
    if (row.then === "next") continue;
    return row.then ? run(row.then, m, a, out) : out;
  }
  return out;
}
```

`m` is today's model with the same fields. `a` is the scratch record of one decision: the event's fields and the
values worked out from them (job row, kind, task, findings). A row that goes to a shared point sets that point's
inputs by name (task, kind, status, diff); a shared point never reads the event's own fields. `decide` is the same fold as today: new model, `run` for
each earlier event, `run` for the new one, return its `out`.

## 7. How order, guards and fall-through keep today's behaviour

- **Order.** Rows of a point are tried top to bottom, and the first match wins. That is today's `if … return` order.
- **Guards are today's conditions**, on the same model fields. They do not read the step label. **(my call)** Today's
  code answers an event whatever state the task is in (a repeated or late event still gets an answer), so a table
  keyed on steps would change behaviour for such histories.
- **Note rows** (`then: "next"`) hold the changes today's code makes before it branches, such as counting a red check
  (L276-277). They never stop the walk.
- **`out` before `set`.** When a command needs the changed model, the change goes in a note row above it.
- **Fall-through is explicit.** Every point ends with a row that has no `when`. A table test fails otherwise. Today's
  bare `return []` lines become named rows that do nothing.
- **`out` and note rows: two traps.** A note row must not share a guard that its own change makes false (see
  `ci_red`). A value that the row's changes alter, such as the covered tasks, is worked out once in a note row above.
- **Step labels are written, never read.** Commands never depend on them. **(my call)** Section 9b says how they are
  set and tested.
- **Errors.** A missing retry row throws today (L92). The new code throws the same message, `spec_driven:` prefix included, at the same input.

## 8. The rows

Every branch of today's `decide`, by point. "↓" means `then: "next"`; "→ x" means `then: "x"`; no arrow means stop.

**`spec_started`** (L424-428)

| Row | When | Does |
|---|---|---|
| `start.check` | always | a `lead_task_skipped` ledger line per lead-only task, then `run_check stale` |

**`stale_result`** (L429)

| Row | When | Does |
|---|---|---|
| `stale.refresh` | `d.stale` | start `refresh`, frontier |
| `stale.fresh` | else | → `advance` |

**`advance`**: nothing is in flight, pick the next job (L112-136)

| Row | When | Does |
|---|---|---|
| `adv.fix_open` | a task has open findings (first in plan order, L114) | → `fix_round` for that task |
| `adv.review_held` | tasks are held, and the batch cannot grow (L118-124) | start `review`, standard: `task` for one held task, `tasks` for several |
| `adv.next_patch` | a task is not started, and it self-applies (L103-106, L129) | mark started and fresh; start `self_apply`, mechanical |
| `adv.next_task` | a task is not started (L126-130) | mark started and fresh; start `implement` at the task's tier |
| `adv.final_review` | every task passed (also true with no tasks) (L132-133) | `set_state final_review`; start `final_review`, frontier |
| `adv.wait` | else (L135) | nothing: a job is still in flight |

The batch can grow when all of these hold (L119): there is a next task; fewer than 5 are held (`BATCH_MAX`, L26); every
held task is batchable; the next task is batchable. Batchable means mechanical with no CI, security, migration or
shared-config file (L54-56, L27). When it can grow, `adv.review_held` does not match and `adv.next_*` starts the next task.

**`fix_round`** (L138-143)

| Row | When | Does |
|---|---|---|
| `fix.exhausted` | `rounds` > `fix_round.max_attempts` (L139) | escalate `fix_rounds_exhausted` with the last fix job |
| `fix.round_fresh` | `rounds` > 3, or no session known (L140-141) | mark fresh; start `fix` with `round` and the open findings |
| `fix.round_resume` | else | start `fix` with `round`, the open findings and `resume_of` the session |

**`check_result`** (L269-281)

| Row | When | Does |
|---|---|---|
| `check.no_task` | task not in the model (L271) | nothing |
| `check.green` | `d.ok` (L272-274) | `reds` = 0 → `after_green` |
| `check.red_count` | else (L276-277) | `reds` + 1, keep the red text ↓ |
| `check.red_architect` | `reds` ≥ `bounce.max_attempts` (L279) | escalate `verify_red` with the task's last job |
| `check.red_fix` | else (L280) | start `fix` with `resume_of`, the red text as findings, `bounce` = `reds` |

**`after_green`**: the task's check is green (L146-164)

| Row | When | Does |
|---|---|---|
| `green.re_review_small` | reviewed before; plan tier mechanical and the fix is small (L148, L96-100) | start `review` of the task, mechanical |
| `green.re_review` | reviewed before (L147-149) | start `review` of the task, standard |
| `green.skip_review` | `review: skip` and the diff is tests and docs only (L151-153) | ledger `review_skipped`; mark passed → `advance` |
| `green.forced_note` | `review: skip` but not allowed (L156-160) | log `review_forced` with the reason ↓ |
| `green.hold` | else (L162-163) | mark held → `advance` |

**`job_done`** (L218-250)

| Row | When | Does |
|---|---|---|
| `done.read` | always (L219-222) | work out kind, task and status from the event, else from the job row ↓ |
| `done.ci_fix_again` | kind `ci_fix`, job already seen (L224) | nothing |
| `done.ci_fix_seen` | kind `ci_fix` (L225) | remember the job ↓ |
| `done.clear_failures` | always (L227) | forget the failure count of this kind and task ↓ |
| `done.verdict` | kind is `review`, `re_review` or `final_review` (L228) | → `after_verdict` |
| `done.patch_no_task` | kind `self_apply`, task not in the model (L231) | nothing |
| `done.patch_applied` | kind `self_apply`, `applied === true` exactly; `1` does not count (L232) | → `after_green` with the event's `changed` |
| `done.patch_failed` | kind `self_apply` (L233-234) | mark fresh; start `implement` with `patch_failed` |
| `done.not_worker` | kind is not a worker kind (L236, L34) | nothing |
| `done.session` | task known, kind `implement` or `fix` (L238-242) | keep last job, last fix, and the session if fresh ↓ |
| `done.wave_job` | kind `fix_wave` (L243) | keep the wave job ↓ |
| `done.blocked` | status is `blocked` (L244-246) | keep the concerns; escalate `blocked` |
| `done.fix_stats` | task known, kind `fix` (L248) | keep the fix's size ↓ |
| `done.worker` | else (L249) | → `after_worker` |

**`after_worker`** (L176-181)

| Row | When | Does |
|---|---|---|
| `worker.refresh` | kind `refresh` | → `advance` |
| `worker.ci_fix` | kind `ci_fix` | `request_integrate` |
| `worker.fix_wave` | kind `fix_wave` | start `re_review`, frontier, with the wave's findings |
| `worker.task` | task in the model | `run_check` for the task |
| `worker.no_task` | else | nothing |

**`after_verdict`** (L184-214)

| Row | When | Does |
|---|---|---|
| `verdict.read` | always (L185-187) | split findings into blocking (`critical`, `important`) and minor ↓ |
| `review.read` | kind `review` (L189) | work out the covered tasks once, before any change ↓ |
| `review.nobody` | kind `review`, no task covered (L190) | nothing |
| `review.verdict` | kind `review` (L191-202) | a `deferred` log per minor; apply the verdict to each covered task → `advance` |
| `verdict.minors` | always (L204) | a `deferred` log per minor ↓ |
| `verdict.clean` | no blocking finding (L205) | `set_state integrating`, `request_integrate` |
| `final.findings` | kind `final_review` (L206-210) | keep the wave; start `fix_wave` at the highest tier of the tasks named, at least standard |
| `rereview.residual` | else (L212-213) | keep the residual findings; escalate `residual_findings` with the wave job |

Covered tasks (L167-173): a task reviewed before is covered alone; else every held task; a task that is not held is
covered alone. A finding belongs to the covered task it names, else to the first one (L191). Per covered task (L193-201):
not held, reviewed, fix size cleared; with findings `open` is set and `rounds` + 1; without, the task is passed.

**`job_failed`** (L252-267)

| Row | When | Does |
|---|---|---|
| `failed.read` | always (L253-257) | kind, task, and the kind's retry row (throws if missing, L92) ↓ |
| `failed.model_limit` | reason `model_limit` (L258) | nothing: the core retries |
| `failed.trust_dialog` | reason `trust_dialog` (L259) | nothing: the core parks |
| `failed.no_retry_blocked` | reason in `no_retry_on`, is `blocked`, policy sends to architect (L260-261) | escalate `blocked` |
| `failed.no_retry` | reason in `no_retry_on` (L260-261) | nothing |
| `failed.count` | always (L263-265) | failure count + 1, keep the reason ↓ |
| `failed.twice` | count ≥ `max_attempts`, policy sends to architect (L266) | escalate `failed_twice` |
| `failed.retry` | else | nothing: the core retries, parks or fails |

**`integrated`** (L304-312) and **`ci_red`** (L292-302)

| Row | When | Does |
|---|---|---|
| `merge.read` | always (L305) | keep the result ↓ |
| `merge.ci_red` | outcome `ci_red` | → `ci_red` |
| `merge.tests_red` | outcome `tests_red` (L307) | escalate `tests_red_after_merge` |
| `merge.tests_red_before` | outcome `tests_red_before` (L308-310) | park: step `integrate`, kind `stop_class`, the run's evidence |
| `merge.done` | else (L311) | `set_state done` with the outcome |
| `ci.stale` | the round is not the current one, or already asked (L293-294) | nothing |
| `ci.read` | always (L295) | keep the red result ↓ |
| `ci.ask` | 2 or more `ci_fix` jobs started (`CI_FIX_MAX`, L35, L296-301) | mark the round asked; park: step `ci_red:<round>`, options `approve\|fail` |
| `ci.count` | always (L286) | count + 1 ↓ |
| `ci.fix` | always (L284-288, L296) | start `ci_fix`, standard: `round` = the count after the increment, plus the red result's `mode`, `logs`, `url`, `checks` |

The ask is tested before the count on purpose. A count row guarded by "fewer than 2" would make its own guard false
for the start row, and the spec would park one round early. The order above equals L296-301.

**`architect_decision`** (L380-396)

| Row | When | Does |
|---|---|---|
| `arch.read` | always (L381-385) | job row and task; keep the ruling; forget the job's failure count ↓ |
| `arch.proceed` | decision `proceed` | `record_ruling` → `proceed` |
| `arch.retry` | decision `retry_higher_tier` | `record_ruling` → `retry_higher` |
| `arch.park` | decision `park` (L388-393) | `record_ruling`; park: step `architect:<case>:<task>:<job>`, kind `architect_park` |
| `arch.fail_spec` | decision `fail_spec` (L394) | `record_ruling`; `set_state done`, `failed — <ruling>` |
| `arch.unknown` | else (L395) | nothing, not even the ruling |

**`proceed`**: go on as if the failed step had passed (L315-345). Each row first logs the parked finding as `deferred`.

| Row | When | Does |
|---|---|---|
| `proceed.verify_red` | case `verify_red`, task known (L318-320) | `reds` = 0 → `after_green` with no diff, whatever `changed` the event carries (L320) |
| `proceed.fix_rounds` | case `fix_rounds_exhausted`, task known (L322-326) | a log per open finding; clear them; mark passed → `advance` |
| `proceed.blocked` | case `blocked`, the job is a worker (L328-329) | → `after_worker` |
| `proceed.failed_verdict` | case `failed_twice`, the job is a reviewer (L331-333) | → `after_verdict` with a clean pass |
| `proceed.failed_worker` | case `failed_twice`, the job is a worker (L334) | → `after_worker` |
| `proceed.failed_other` | case `failed_twice`, a job row exists (L334) | the log only |
| `proceed.residual` | case `residual_findings` (L336-339) | a log per residual finding; clear them; `set_state integrating`, `request_integrate` |
| `proceed.tests_red` | case `tests_red_after_merge` (L341-342) | `set_state done`, `tests_red — proceed: <ruling>` |
| `proceed.nothing` | else (L344) | nothing, no log |

**`retry_higher`**: run the job again one tier up, once per kind and task (L349-378). A refusal logs `refused` and
escalates the same case again (L350).

| Row | When | Does |
|---|---|---|
| `retry.no_job` | no job row (L351) | refuse |
| `retry.used` | already used for this kind and task (L353) | refuse |
| `retry.top` | no tier above the job's (L354-355) | refuse |
| `retry.mark` | always (L356) | mark used; start a command with kind, task, tier up ↓ |
| `retry.ci_fix` | kind `ci_fix` (L358-360) | start `ci_fix` at the higher tier with `round` = the count; the count does not change |
| `retry.task_note` | task known, kind `implement` or `fix` (L363-367) | a fix takes the red text if `reds` > 0, else the open findings; `reds` = 0; raise the task's tier; mark fresh ↓ |
| `retry.batch_note` | kind `review`, more than one task covered (L369-371) | the command names `tasks` ↓ |
| `retry.wave_note` | kind `fix_wave` (L373-375) | findings = residual if any, else the wave; keep as the wave ↓ |
| `retry.start` | always (L377) | start the command |

**`signal`**: the user's answer (L399-421)

| Row | When | Does |
|---|---|---|
| `signal.not_mine` | step is not `integrate`, `ci_red:…` or `architect:…` (L415) | nothing: the core's own parks |
| `signal.approve_integrate` | step `integrate`, answer `approve` (L405) | `request_integrate` |
| `signal.ci_count` | step `ci_red:…`, answer `approve` (L408, L286) | count + 1 ↓ |
| `signal.approve_ci` | step `ci_red:…`, answer `approve` (L408) | start `ci_fix`, standard, `round` = the count after the increment |
| `signal.approve_architect` | step `architect:…`, answer `approve` (L410-413) | → `proceed` with the case, task and job from the step |
| `signal.deny` | answer `deny` (L418) | `set_state done`, `denied: <question>` (the question per step, L404, L407, L412) |
| `signal.fail` | answer `fail` (L419) | `set_state done`, `failed — <note>` |
| `signal.other` | else (L420) | nothing |

Rules outside the rows, kept as code in `table_driven.js`: the fold and the skipped `seq` (L454-457), the two event
forms (L439-444), an unknown event kind returns `[]` (L447-448), lead-only tasks left out of the model (L62), a task
tier that is not one of three counts as standard (L51). `null` and `undefined` fields are dropped only from the four commands `clean` is applied
to: `start_job`, `escalate`, the `deferred` log and the `refused` log (L42-45, L350). Every other command keeps them:
`record_ruling` with `cost_if_wrong: null` returns that key.

## 9. The replay check

**Inputs.** A decision is one input event of an engine-run spec. Re-measured on a copy of the engine database taken
2026-12-22T16:26Z (highest event `seq` 16402): **1,012 decisions from 25 specs** (1,007 on 2026-12-21; one spec is
still running). The command, run on a copy:

```
sqlite3 <copy>.sqlite "SELECT count(*), count(DISTINCT spec) FROM events WHERE kind IN ('spec_started','stale_result','job_done','job_failed','check_result','architect_decision','integrated','signal')"
```

By kind: `job_done` 518, `check_result` 254, `signal` 98, `integrated` 40, `job_failed` 26, `architect_decision` 26,
`stale_result` 25, `spec_started` 25.

**Rebuilding the input.** The fixture script ports the prototype
(`/Users/francisco.ruiz/agent-board/.claude/reports/step-table-replay-prototype.js`, not in the branch). Per spec:
- Jobs: `SELECT * FROM jobs WHERE spec=? ORDER BY rowid`. Events: the eight input kinds in `seq` order, `detail`
  parsed; decision *i* gets events 1 to *i*, as `stateFor` does (core:1214-1216).
- Retry table: the `retry_policies` rows in the spec's `spec_started` event. (The prototype used the defaults.)
- Tasks, as `plan(spec)` builds them (core:378-392): `git show <ref>:<plan>.tasks.json` through `compile`, then per
  task `patch` (`planPatch.patchOf`) and `commit` (`planPatch.commitSubject`) from the plan text at the same ref,
  `description` from the raw task, and `gate` from the `"userGate": true` test on it. `<ref>` is `origin/main`,
  else the spec's branch, else `origin/<branch>`, else the newest commit on any ref that has the file.
- **A spec whose plan is found nowhere fails the script, which names the spec. It is never skipped.** (lead's call)
  In the prototype all 25 were found: 23 on `origin/main`, 2 elsewhere.

**What counts as a difference.** One difference fails the check. State and event are deep-frozen, as the strategy
test does today (engine_strategy.test.js:19, :53). If one side throws, both must throw the same message.
- **Old against new, while the old file exists:** `assert.deepStrictEqual` in memory, strict, so a key holding
  `undefined` differs from a missing key. (lead's call)
- **New against the stored commands:** both sides after a JSON round trip. Limit: this cannot tell a missing key from
  an `undefined` one (`record_ruling` without `cost_if_wrong`, `set_state` with no outcome). Only the first
  comparison sees that, so that gap opens when the old file is deleted. (lead's call)

**Who touches the database (lead's call).** Engine jobs never open it. They build and test the scripts on a small
synthetic database made by the test. Three steps are lead-run (`leadOnly` in the plan): the lead copies the database
and generates the fixture; runs the raw replay; and makes the switch commit after both are green.

**The cleaned fixture.** `engine/bin/replay_fixture.js` reads a copy, opened read-only, and writes
`engine/test/fixtures/decide_replay.json` with the old code's commands for each decision.
- Kept: structure, numbers, booleans, and an allowlist of fixed words (event kinds, job kinds, tiers, reasons, cases,
  decisions, answers, severities, `skip`, `still_red`, the three outcomes the code tests for, step prefixes). Empty
  strings stay empty. Every other string becomes a numbered token (`text#17`), the same token for the same text. A
  new field is tokenised by default.
- **Recorded times become 0** (`ts`, `*_at`, `needs_you_since`; null stays null), and the script refuses to write any
  other number of 1e9 or more: work times do not belong in a public repo and `decide` reads none. (lead's call)
- **Paths are recognised by field name, never by shape** (`files`, `changed`). A path is kept only when it names a
  file listed by `git ls-tree -r origin/main`, so an unpublished branch cannot make a name public. Any other path
  becomes a token that keeps what the code tests: its `BATCH_EXCLUDE` class (L27), test file or not (`TEST_FILE`),
  doc or not (`isDoc`, plan_patch.js:75), and its identity, since a changed path is matched against the task's `files`
  (plan_patch.js:77). Its extension is kept only from a fixed list (`js ts py go md json yml yaml sh zsh sql txt css
  html toml`), otherwise it is `.x`: a free extension would copy recorded text. (lead's call, found in review)
  Job ids and spec names are kept only when they belong to this repo. (lead's call)
- A test fails if a string in the fixture is not an allowed word, a kept path in a path field, a kept id or a token.
- **The lead reads the generated fixture before it is committed.** (lead's call)
- `decide` passes text through and never branches on it, so tokens keep the check exact, except for where long
  texts are clipped in park questions (evidence.js:11). The raw replay covers that.

**Whether the fixture may be in the public repo is the user's decision. Decided (answer 14A, 2026-12-22T17:56Z, as
relayed in the lead's planning brief): it may be committed, after the lead has read it.** The alternative stays
available and is not used: the file is written outside the repo
and `ENGINE_REPLAY_FIXTURE=<file>` points the same test at it; nothing else changes. CI then loses the recorded
replay and the recorded half of the row count. It keeps the generated histories, the table tests, the label tests
and the existing strategy tests against both versions; rows only recorded history reaches go on the short list.

**The raw replay** (lead-run): `ENGINE_REPLAY_DB=<copy> node --test engine/test/engine_replay.test.js`. Skipped when
the variable is unset.

**What it cannot cover.**
- It compares two versions of the code, not the code against the past. A prototype replay with today's code started
  the same jobs as the engine did then in 912 of 932 comparable decisions. The 20 that differ are all in two specs
  whose lead-only tasks ran as jobs at the time. They are still valid inputs. (The other 80: 79 answers to the core's
  own parks, and 1 whose job was held by a user gate or never applied.)
- The core: `expand`, `apply`, timers, the database. Untouched by this work.
- Branches that never happened. Recorded decisions reach 92.84% of the old file's lines and 74.83% of its branches
  (measured with `node --test --experimental-test-coverage`). Never recorded: `fix_rounds_exhausted` and
  `tests_red_after_merge` (0 escalations each), self-apply, review skip, the `ci_red` ask and its approval, an
  architect `fail_spec`, a higher-tier `ci_fix`, and the failure reasons `model_limit` and `trust_dialog`.

## 9b. Step labels and `where(state)` (lead's call)

- `where(state)` runs the fold over the whole history and returns
  `{ spec: "<step>", tasks: { "<n>": "<step>" }, row: "<id of the last row that fired>" }`. Lead-only tasks are absent.
- A row sets a label with `to` when it has one subject. A row that touches several tasks (`review.verdict`:
  some pass, some get findings) or a task and the spec (`adv.next_task`, `adv.final_review`) sets them through a
  named change in `set`.
- Tested with 10 to 12 written-out histories and their expected `where` result, which together use every label at
  least once. The replay does not test labels.

## 10. Generated histories

A seeded generator plays the core's part against the **old** code:

1. Draw a plan: 0 to 8 tasks with random tiers, file lists (some CI or config paths), `review: skip`, plan patches,
   lead-only tasks. Draw a retry table: the defaults, or small limits so that exhaustion comes quickly.
2. Send `spec_started`. For each command the old code returns, draw the answering event: a job ends done, blocked or
   failed (each reason); a reviewer returns findings of random severity and task; a check is green or red; the
   architect rules each of the four decisions or an unknown one; the user answers approve, deny, fail or something
   else; an integrate returns merged, `tests_red`, `tests_red_before` or `ci_red`.
3. Sometimes add noise: the same event again, an event for an unknown task or job, a core park's answer, an unknown
   event kind.
4. At every step compare old and new as in section 9. A failure prints the seed and the step.

A history ends when the spec is done or after 200 events. CI runs a fixed list of seeds. **(my call)** 2,000
histories; the builder may change the number to keep the test file under a minute.

**Coverage is measured in rows.** The runner's `trace` counts how often each row fired, per source. The test fails if
any row has no hit from recorded plus generated histories. A row that cannot fire needs an entry in a short list in
the test, with its reason. The rows for the two cases with no recorded decisions (`fix.exhausted`,
`proceed.fix_rounds`, `merge.tests_red`, `proceed.tests_red`) must have generated hits. As a second view the test
output shows the old file's line and branch coverage. For scale: the 74 existing strategy tests reach 98.48% of its
lines and 87.50% of its branches.

## 11. The switch, and undoing it

- The old file stays where it is, untouched. The new code imports what it exports (L461): `batchable`,
  `selfApplies` and six constants. Six more are not exported (`WORKERS`, `VERDICTS`, `CI_FIX_MAX`, `RETRY_ALIAS`,
  `BLOCKING`, `TESTS_RED_BEFORE`): they are copied into `step_rules.js`, and a test compares the copies with the
  old file's source text.
- **The switch is one line**, core:52: require `./strategy/table_driven` instead of `./strategy/spec_driven`. It is
  its own commit, made by the lead, only after the CI checks and the raw replay are green.
- It takes effect when the live checkout has the commit and the engine is restarted.
- **No migration.** Neither version saves a position; both read the same history. A spec in flight goes on under
  either version.
- **Undo:** revert that one commit and restart the engine. **(my call)** No environment switch and no config key: a
  key in `engine.json` would change the policy hash and make every running spec ask "engine rules changed".
- **The old file is deleted by S3 b's plan**, when S3 b first changes behaviour on purpose. From then on the recorded
  check compares against the commands stored in the fixture (after a JSON round trip, section 9), and S3 b's intended changes show up as a reviewed
  fixture diff. The constants move into the new files in that same step.

## 12. Found in today's code, kept as it is (follow-ups)

1. An architect decision that is none of the four known ones returns nothing, and its ruling is not recorded,
   but the model still keeps the ruling text (L383-384, L395).
2. The two limits compare differently: `reds >= max` (L279) sends the 3rd red check to the architect, `rounds > max`
   (L139) sends the 6th set of findings. Five fix rounds run, two bounce fixes run.
3. A fix retried one tier up loses `round`, `bounce` and `resume_of` (L362-364), so the core writes no `fix_round`
   ledger line for it (core:1291).
4. `proceed` on `verify_red` passes no diff, so a `review: skip` task logs "the diff is unknown" and is reviewed
   (L320, L158).
5. The plan's task list is not recorded, so a replay must rebuild it from git. Recording it in `spec_started` would
   make replays exact.

## 13. Left to the builder

- The bodies of the named conditions, changes and command builders, and their names beyond the row ids above.
- The `to` label of each row, from this list. Task: `waiting`, `applying`, `implementing`, `checking`, `bouncing`,
  `held`, `in_review`, `fixing`, `passed`, `architect`. Spec: `stale_check`, `refreshing`, `tasks`, `final_review`,
  `fix_wave`, `re_review`, `integrating`, `ci_fix`, `asking`, `architect`, `done`.
- Which named change sets which label, within section 9b.
- The generator's probabilities and seed count; the allowlist's exact words.

Not left to the builder: the row list and its order, the rule that guards do not read labels, what counts as a
difference, the path rule, the three lead-run steps, and that raw recorded text is never committed.

## 14. Tests to add

- `engine_step_table.test.js`: ids unique; every name in a row exists; every `then` names a point; every point ends
  with a row without `when`; the new file's `require` list is pinned as the old one's is.
- `engine_replay.test.js`: section 9, plus the fixture script on a synthetic database. `engine_generated.test.js`:
  section 10. `engine_where.test.js`: section 9b.
- The three existing strategy test files run against both versions.

## 15. Calls, in one place

Mine
1. Guards are today's conditions; step names are labels the rows write and nothing reads (section 7).
2. A cleaned, tokenised fixture, with the old code's commands stored in it (section 9).
3. Coverage is counted in rows, and a row with no hit fails the test (section 10).
4. 2,000 generated histories of at most 200 events (section 10).
5. The switch is a one-line commit; undo is a revert; no flag (section 11).
6. The old file stays until S3 b's plan deletes it (section 11).
7. No live cross-check of old against new inside the running engine: it would put logging into a pure module.

The lead's, after the builder check
1. Only the lead opens the database; fixture, raw replay and switch commit are lead-run; a spec with no plan fails
   the script (section 9).
2. Paths by field name, kept only when tracked in this repo; the lead reads the fixture before the commit (section 9).
3. Strict comparison in memory against the old code; JSON round trip against stored commands (section 9).
4. `where(state)`'s shape, labels through named changes, and 10 to 12 written-out label histories (section 9b).

The user's: the design is approved (2026-12-22T17:58Z), and the cleaned fixture may be committed to the public repo
after the lead has read it (answer 14A, 2026-12-22T17:56Z; section 9).
