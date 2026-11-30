# Engine: honest rerun, engine drop, no foreign-repo specs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A rerun that did not run is never reported as `still red alone`. `tmux-ctl engine drop <spec> --outcome <text>` closes a stuck spec without applying any pending answer. `enqueue` refuses a spec outside the project repo.

**Architecture:** Three small engine changes:
- The rerun result check in `integrate.js` gets an "it ran" test on the rerun log.
- A new inbox row kind `drop`, written by `cli.js`/`queue.js` and handled in `core.js` the way `done` is.
- A path check in `cmdEnqueue`.

**Tech Stack:** Node ≥ 22.13 (`engine/`, `node --test`), the engine's SQLite event store.

**Spec:** docs/superpowers/specs/2026-11-30-engine-honest-rerun-and-drop-design.md

```json:manifest
{"spec": "docs/superpowers/specs/2026-11-30-engine-honest-rerun-and-drop-design.md", "base": "746e882002d98889c6a3070b7c40e97d310cbb70",
 "depends_on": [],
 "writes": [
  {"path": "engine/lib/engine/integrate.js", "mode": "modify"},
  {"path": "engine/lib/engine/evidence.js", "mode": "modify"},
  {"path": "engine/test/engine_integrate.test.js", "mode": "modify"},
  {"path": "engine/lib/engine/cli.js", "mode": "modify"},
  {"path": "engine/lib/engine/queue.js", "mode": "modify"},
  {"path": "engine/lib/engine/core.js", "mode": "modify"},
  {"path": "engine/test/engine_drop.test.js", "mode": "create"},
  {"path": "engine/test/engine_cli.test.js", "mode": "modify"}
 ],
 "reads": ["tools/tests/all.zsh", "engine/lib/engine/inbox.js", "engine/lib/engine/rebuild.js", "engine/test/engine_helpers.js"],
 "produces": ["engine drop", "rerun none: did not run"], "consumes": [],
 "tests": ["engine/test/engine_integrate.test.js", "engine/test/engine_drop.test.js", "engine/test/engine_cli.test.js"]}
```

## Global Constraints

- Rerun evidence: when the rerun did not run, the evidence is `rerun: {state: "none", why: <why>}`, so the park question reads `rerun: no rerun: <why>`. The why is exactly `the branch's all.zsh does not take --job (usage, rc 2)` for a usage line with rc 2, and `its log names none of the failed jobs` otherwise. A rerun that ran and is red stays `still_red`. A green one stays a `flake`.
- `engine drop <spec> --outcome "<text>"`:
  - Allowed for `queued`, `awaiting_you` (open or held wait), and a lead-run spec in `running`.
  - Refused, with exit 1 and `engine: drop: <spec> is <state>: stop its job first`, for an engine-run spec with a running job or in `integrating`.
  - The outcome must start with `failed`, `kept`, `merged` or `dropped`; any other outcome, empty included, gives exit 2 with a usage line.
  - Every open or held wait gets answer `dropped` and its answer is not applied. The spec goes to `done` with the outcome, and one event `spec_dropped` `{outcome, by: "user"}` is written. The turn frees as for `done`.
- `enqueue`: the spec path (the `#fragment` removed, resolved against the cwd, realpath) must be inside the project repo's top level, which is the main checkout of `--worktree` or of the cwd (`git rev-parse --path-format=absolute --git-common-dir` minus `/.git`). Otherwise exit 2 with `engine: enqueue: <path> is outside <repo>: enqueue it in its own project`, and no row is written.
- A5-style isolation: every test uses scratch `TC_ENGINE_DIR` and `TC_STATE` (via `engine/test/engine_helpers.js`), unsets `TMUX`, `TMUX_PANE` and `TMUX_DASH_TMUX_ARGS`, and never touches the real engine dir or the live tmux server.
- No behaviour change for a real red or green rerun, for `engine done`, or for an in-repo enqueue.
- Commits: `feat(engine): …` / `fix(engine): …`, ending with the attribution trailer your harness specifies.

**User decisions (already made):**
- Scope: items 1 and 2 only; merge and revert abort safety stays parked (user, desk 2026-11-30, `1-2-only`).
- The design doc is approved (user, desk 2026-11-30, `approve`).

## Review Focus

1. A rerun whose log is cut short (the runner killed): it names no job, so it reads `no rerun`, not `still red`. Test in Task 1.
2. A drop applied twice (CLI run twice, or the inbox redelivers): the second is a no-op with a clear message, and it never emits a second `spec_dropped`. Test in Task 2.
3. A drop on a spec whose held answer would be applied in the same tick: drop wins, and no job is created. Test in Task 2.
4. An enqueue path given relative to a subfolder of the repo: it resolves against the cwd, so it is accepted. Test in Task 3.
5. `engine rebuild --check` returns 0 after a drop (the replay of `spec_dropped`). Test in Task 2.

---

### Task 1: Honest rerun

**Goal:** A rerun that did not run (usage with rc 2, or a log naming none of the failed jobs) is reported as `rerun: no rerun: <why>`.

**Files:**
- Modify: `engine/lib/engine/integrate.js` (`testsWithRerun`), `engine/lib/engine/evidence.js` (a helper `rerunRan(output, jobs) -> {ran: bool, why?: string}`)
- Modify: `engine/test/engine_integrate.test.js`

**Acceptance Criteria:**
- [ ] A stub rerun that prints `usage: all.zsh …` and exits 2: the result is `rerun: {state: "none", why: "the branch's all.zsh does not take --job (usage, rc 2)"}`, and the park question never contains `still red alone`. Mutation: drop the new check → the test fails with `still_red`.
- [ ] A stub rerun that exits 1 and prints nothing about the jobs (a killed run): `why: "its log names none of the failed jobs"`.
- [ ] A stub rerun that exits 1 and prints `FAIL <job> …` for a failed job: `still_red`, as today.
- [ ] A green rerun: `flake`, as today.
- [ ] One real probe, recorded in the report: run `zsh tools/tests/all.zsh --job zsh/test_agent_dir.zsh; echo rc=$?` once. The job-name lines it prints decide what `rerunRan` matches; quote them in the report.

**Verify:** `cd engine && node --test test/engine_integrate.test.js; echo rc=$?` → `# fail 0`, `rc=0`

```json:metadata
{"files": ["engine/lib/engine/integrate.js", "engine/lib/engine/evidence.js", "engine/test/engine_integrate.test.js"], "verifyCommand": "cd engine && node --test test/engine_integrate.test.js; echo rc=$?", "acceptanceCriteria": ["usage rc 2 -> none with exact why, never still red alone", "silent red -> none: names none of the failed jobs", "real red naming jobs -> still_red", "green -> flake", "real all.zsh --job probe recorded"], "modelTier": "standard"}
```

### Task 2: `engine drop`

**Goal:** `tmux-ctl engine drop <spec> --outcome "<text>"` closes a queued, parked or lead-run spec through the inbox, without applying a pending answer.

**Files:**
- Modify: `engine/lib/engine/cli.js` (`cmdDrop`, `drop` added to `SUBS` and the dispatch, and to the help/usage text where the `done` sub is listed)
- Modify: `engine/lib/engine/queue.js` (`drop(db, spec, outcome, now)`, the same shape as `done`: it checks the state, then writes one inbox row `{source: "user", source_id: "drop:<spec>", kind: "drop"}`)
- Modify: `engine/lib/engine/core.js` (`onDrop` in `handler`, next to `onDone`)
- Create: `engine/test/engine_drop.test.js`

**Acceptance Criteria:**
- [ ] A parked spec with a held approve (another spec holds the turn): after drop, the spec is `done` with the outcome, its wait is answered `dropped`, no job is created for it, and once the holder finishes, the next queued spec starts. Mutation: apply the held answer before the drop check → a job appears and the test fails.
- [ ] A `queued` spec, and a lead-run `running` spec → `done`, one `spec_dropped` event `{outcome, by: "user"}`.
- [ ] An engine-run spec with a running job, and an `integrating` spec → exit 1, the exact refusal message, the DB unchanged (the events count is the same).
- [ ] An outcome that is empty or starts with another word → exit 2, nothing written.
- [ ] A second drop of the same spec → exit 1 `engine: drop: <spec> is done`, and no second `spec_dropped`.
- [ ] `engine rebuild --check` returns 0 after a drop.

**Verify:** `cd engine && node --test test/engine_drop.test.js test/engine_queue.test.js test/engine_rebuild.test.js; echo rc=$?` → `# fail 0`, `rc=0`

```json:metadata
{"files": ["engine/lib/engine/cli.js", "engine/lib/engine/queue.js", "engine/lib/engine/core.js", "engine/test/engine_drop.test.js"], "verifyCommand": "cd engine && node --test test/engine_drop.test.js test/engine_queue.test.js test/engine_rebuild.test.js; echo rc=$?", "acceptanceCriteria": ["held approve not applied, done, turn frees", "queued and lead-run running dropped", "running engine job / integrating refused, DB unchanged", "outcome prefix enforced", "second drop refused, one event", "rebuild --check 0"], "modelTier": "standard"}
```

### Task 3: `enqueue` refuses specs outside the repo

**Goal:** `engine enqueue` refuses a spec path outside the project repo's main checkout, before any row is written.

**Files:**
- Modify: `engine/lib/engine/cli.js` (`cmdEnqueue`, before `db.open`)
- Modify: `engine/test/engine_cli.test.js`

**Acceptance Criteria:**
- [ ] `/tmp/x/plan.md` (outside) → exit 2, the exact message, no inbox row. Mutation: remove the check → a row is written and the test fails.
- [ ] A symlink inside the repo that points outside → refused (realpath).
- [ ] An in-repo relative path, the same path given from a subfolder (`cd docs && enqueue superpowers/specs/x.md`), and `docs/…/x.md#part-3` → accepted.
- [ ] `--worktree <linked worktree>`: a spec inside that worktree is accepted (its main checkout is the repo).

**Verify:** `cd engine && node --test test/engine_cli.test.js; echo rc=$?` → `# fail 0`, `rc=0`

```json:metadata
{"files": ["engine/lib/engine/cli.js", "engine/test/engine_cli.test.js"], "verifyCommand": "cd engine && node --test test/engine_cli.test.js; echo rc=$?", "acceptanceCriteria": ["outside path refused exit 2, no row", "symlink outside refused", "relative, subfolder, #fragment accepted", "linked worktree spec accepted"], "modelTier": "standard"}
```
