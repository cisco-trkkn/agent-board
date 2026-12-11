# agent-board testing model Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Flip agent-board's gate: a fast local test tier (under 30 s) is all an agent or the engine waits on; every engine-run spec lands by a PR whose CI checks are green, and a red check gets an engine-started CI-fix job.

**Architecture:** `tools/tests/all.zsh --tier fast` selects files by a `tier: fast` header and runs quarantined files non-gating. `engine.json` points the engine's before-merge run at the fast tier and lists the project's allowed integrations (`mr`, `keep`), enforced at `run`/`enqueue`/`runIntegrate`. A red PR makes integrate return `ci_red`; the strategy starts a `ci_fix` job and integrates again (watch keys `pr_watch:<spec>:<n>`). CI runs every suite on macOS in parallel jobs behind one aggregate `test` job, which branch protection requires.

**Tech Stack:** zsh (`tools/tests/all.zsh`, `tools/tests/*.zsh`), node ≥ 22.13 (`engine/`, `node --test`), Python 3.9 unittest (`board/`, `tools/`), GitHub Actions, `gh`.

**Spec:** `docs/superpowers/specs/2026-12-01-ab-testing-model-design.md` (replaces track T of `docs/superpowers/specs/2026-12-01-agent-board-refactor-program-design.md`).

```json:manifest
{"spec": "docs/superpowers/specs/2026-12-01-ab-testing-model-design.md", "base": "6895442a39a1092fffe4935ee62e0ea62d5b8e41",
 "depends_on": [],
 "writes": [
  {"path": "tools/tests/all.zsh", "mode": "modify"}, {"path": "tools/tests/test_all_runner.zsh", "mode": "modify"},
  {"path": "docs/superpowers/engine.json", "mode": "modify"}, {"path": "engine/lib/engine/policy.js", "mode": "modify"},
  {"path": "engine/lib/engine/cli.js", "mode": "modify"}, {"path": "engine/lib/engine/integrate.js", "mode": "modify"},
  {"path": "engine/lib/engine/strategy/spec_driven.js", "mode": "modify"}, {"path": "engine/lib/engine/compile.js", "mode": "modify"},
  {"path": "engine/test/engine_cli.test.js", "mode": "modify"}, {"path": "engine/test/engine_integrate.test.js", "mode": "modify"},
  {"path": "engine/test/engine_pr_watch.test.js", "mode": "modify"}, {"path": "engine/test/engine_strategy.test.js", "mode": "modify"},
  {"path": ".github/workflows/test.yml", "mode": "modify"},
  {"path": "docs/superpowers/notes/2026-12-04-wording-tests-removed.md", "mode": "create"},
  {"path": "claude/worker.md", "mode": "modify"}, {"path": "claude/orchestrator.md", "mode": "modify"},
  {"path": "claude/skills/test-driven-development-extras/SKILL.md", "mode": "modify"},
  {"path": "docs/superpowers/specs/2026-12-01-agent-board-refactor-program-design.md", "mode": "modify"},
  {"path": "tools/tests/test_plugin.zsh", "mode": "modify"},
  {"path": "board/tests", "mode": "modify"}, {"path": "tools/tests", "mode": "modify"}, {"path": "engine/test", "mode": "modify"}],
 "reads": ["docs/superpowers/notes/2026-12-01-test-triage.md", "engine/lib/engine/steps.js", "engine/lib/engine/core.js",
  "engine/test/engine_helpers.js", "tools/tests/lib.zsh", "install.sh"],
 "produces": ["all.zsh --tier fast", "TC_FAST_STRICT", "quarantine header", "engine.json integrations", "ci_red", "ci_fix job"],
 "consumes": [],
 "tests": ["tools/tests/test_all_runner.zsh", "engine/test/engine_cli.test.js", "engine/test/engine_integrate.test.js",
  "engine/test/engine_pr_watch.test.js", "engine/test/engine_strategy.test.js"]}
```

## Global Constraints

- All work happens in the worktree `/Users/francisco.ruiz/agent-board/.claude/worktrees/ab-testing-model` (branch `ab-testing-model`). The live checkout `~/agent-board` is the live install: never edit or move HEAD there.
- Headers: `# tier: fast` (zsh, Python, shell) or `// tier: fast` (JS) within a file's first 5 lines makes it fast tier. `# quarantine: <YYYY-MM-DD> <why>` / `// quarantine: …` within the first 5 lines makes it non-gating. Every other test file is CI tier.
- Fast-tier limits: 2 s per file, 30 s for the tier. Locally a breach prints `SLOW:` and exits 0; with `TC_FAST_STRICT=1` (CI) it exits 1.
- `engine.json` after this plan: `{"test": "zsh tools/tests/all.zsh --tier fast", "test_ok": [0], "test_rerun": null, "integrations": ["mr", "keep"]}`.
- CI-fix attempts: at most 2 `ci_fix` jobs per spec; the third red parks as today. One `gh run rerun <id> --failed` per watch round, not counted as an attempt.
- Run agent-board tests from agent shells with `env -u TMUX -u TMUX_PANE`. Put node on PATH: `export PATH=$HOME/.local/node-v22.13.1-darwin-arm64/bin:$PATH`.
- Per task, run only the task's own tests (targeted modules). One full `zsh tools/tests/all.zsh` run happens before the final review, not per task.
- No test checks prose, wording, log lines or help text, and no test reruns other suites (spec §6).
- Commits: stage only the task's paths; end each message with the attribution trailer your harness specifies.

**User decisions (already made):**
- Approach A: every engine-run agent-board spec lands by PR; `merge` is no longer offered for agent-board; `keep` stays (spec, approved 2026-12-01).
- "leave interiors alone": nothing in `~/interiors` changes.
- Branch protection on `main`: required check `test`, "require up to date" off, admin bypass kept (spec, approved).
- This plan itself lands by PR (handoff 2026-12-01: "The plan lands by PR").
- No Linux leg in CI (program Decision 11).

**Lead's calls (correctable):**
- The `ci_fix` job commits only; the engine pushes its commits (step key `push:<spec>:<branch>:<n>`), so the push guard (`mrGuard`) stays in one place. The spec's "it commits and pushes" is met by the engine doing the push.
- `test_rerun` is `null`: the fast tier is deterministic, a rerun buys nothing.
- In a full `all.zsh` run, a quarantined engine file is taken out of the `engine` job and runs as its own non-gating job `engine/<file>`.
- The fast engine files run as one job `engine-fast`; its limit is 2 s × its file count.

## Review Focus

1. A quarantined file that hangs: `all.zsh` still finishes (the job's rc is ignored, not its run), and the verdict says `QUARANTINED`, never `ALL PASS` silently hiding it. Task 1 tests a quarantined stub that fails.
2. An empty fast tier (true until Task 7): `all.zsh --tier fast` exits 0 with `ALL PASS 0 jobs`, so the engine is not blocked. Task 1 tests it.
3. An engine restarted mid-CI-watch after one `ci_fix`: it resumes the watch of round 1 (`pr_watch:<spec>:1`), not a new round and not round 0's decided row. Task 3 tests it.
4. A repeated `job_done` for the same `ci_fix` job (event redelivered after a restart): integrate is requested once, the attempt count stays 1. Task 3 tests it.
5. A spec enqueued with `--integration merge` in agent-board: refused at once with the reason, not parked hours later in the queue. Task 2 tests it.

---

### Task 1: `all.zsh --tier fast` and quarantine

**Goal:** `all.zsh` gains `--tier fast` (fast-tier files only, time limits as warnings or strict) and runs `quarantine:` files as non-gating jobs in every mode.

**Files:**
- Modify: `tools/tests/all.zsh` (option parsing ~line 18; job list `add` ~line 40; summary ~line 175 onward; usage line)
- Test: `tools/tests/test_all_runner.zsh`

**Acceptance Criteria:**
- [ ] `--tier fast` adds only files whose first 5 lines match `^(#|//) tier: fast` (board, zsh, tools, hooks), plus one job `engine-fast` = `cd engine && node --test <fast engine files>` when any engine file is fast; skills and statusline dirs are never fast.
- [ ] `--tier fast` with no fast file prints `ALL PASS 0 jobs in 0m0s` and exits 0.
- [ ] In `--tier fast`, a job over 2 s (engine-fast: 2 s × file count) prints `SLOW: <job> <n>s over <limit>s`; a tier over 30 s prints `SLOW: tier <n>s over 30s`; exit 0, or 1 when `TC_FAST_STRICT=1`; never exit 4. The `TC_TEST_BUDGET` exit 4 applies only without `--tier`.
- [ ] A file with `quarantine:` in its first 5 lines runs, its failure prints `QUARANTINED <job> rc=<rc>` and does not count in the FAIL verdict; a pass prints nothing extra. Holds with and without `--tier`.
- [ ] In a full run, quarantined engine files are excluded from the `engine` job and each runs as job `engine/<file>`.
- [ ] `--tier` with any value other than `fast` exits 2 with a one-line error; `--list` honours `--tier`.

**Verify:** `env -u TMUX -u TMUX_PANE zsh tools/tests/test_all_runner.zsh; echo rc=$?` → `rc=0`, no `FAIL` line

**Steps:**

- [ ] **Step 1: Write the failing checks** in `test_all_runner.zsh`, in its `stub`/`run`/`check` style, on a second root `ROOT2` (so the existing 12-job checks are untouched):
  - `ROOT2` has `board/tests/test_f1.py` (sleep 0.1, rc 0, header `tier: fast`), `tools/tests/test_f2.zsh` (0.1, 0, `tier: fast`), `tools/tests/test_heavy.zsh` (0.1, 0, no header), `tools/tests/test_q.zsh` (0.1, rc 1, header `quarantine: 2026-12-04 flaky`).
  - `run zsh $ALL --tier fast` on ROOT2: `slog` contains `test_f1.py` and `test_f2.zsh`, not `test_heavy.zsh`, not `test_q.zsh`; last line matches `^ALL PASS 2 jobs`; rc 0. (mutation: ignore `--tier` → `test_heavy.zsh` starts → fails)
  - Full run on ROOT2: output has `QUARANTINED zsh/test_q.zsh rc=1`; last line `ALL PASS 4 jobs …`; rc 0. (mutation: count quarantined rc in `failed` → rc 1 → fails)
  - Empty tier: a root with only `test_heavy.zsh`: `--tier fast` → `ALL PASS 0 jobs in 0m0s`, rc 0. (mutation: keep the `no jobs` exit 2 → fails)
  - Slow: a fast stub sleeping 2.5 s → `--tier fast` prints `SLOW: zsh/test_slow_f.zsh` and rc 0; same with `TC_FAST_STRICT=1` → rc 1. (mutation: drop the strict branch → second check fails)
  - `--tier bogus` → rc 2.
  - `--list --tier fast` lists exactly the 2 fast jobs.
  The `stub` helper writes `# $hdr` as line 1, so pass headers as `tier: fast` / `quarantine: …`.

- [ ] **Step 2: Run to verify RED:** `env -u TMUX -u TMUX_PANE zsh tools/tests/test_all_runner.zsh` → the new checks FAIL (`--tier` is an unknown option, exit 2).

- [ ] **Step 3: Implement in `all.zsh`:**
  - `--tier <v>` / `--tier=<v>` sets `tier`; only `fast` is valid.
  - `hdr() { head -5 "$1" 2>/dev/null | grep -Eq "^(#|//) $2:" }`; in `add`, skip a file when `tier=fast` and `hdr $f 'tier: fast'` fails; record a per-job quarantine flag `J_q` from `hdr $f quarantine`.
  - Engine: list `engine/test/*.test.js`; fast mode → one `engine-fast` job over the fast ones (quarantined fast files excluded and added as their own `engine/<file>` jobs with `J_q=1`); full mode → `engine` job over the non-quarantined files, plus one quarantined job each.
  - Summary: a job with `J_q=1` and rc≠0 prints `QUARANTINED <job> rc=<rc>` and is not added to `failed`.
  - Fast mode: after the summary, per-job and tier limit checks print `SLOW:` lines; exit `1` if any and `TC_FAST_STRICT=1`, else `0`; skip the budget/exit-4 block.
  - `(( n )) || …`: in fast mode, print `ALL PASS 0 jobs in 0m0s` and exit 0.
  - Update the header comment and usage line to name `--tier fast`, `TC_FAST_STRICT` and the two headers.

- [ ] **Step 4: Run to verify GREEN:** the Verify command → `rc=0`.

- [ ] **Step 5: Real run, read-only on the repo:** `env -u TMUX -u TMUX_PANE zsh tools/tests/all.zsh --tier fast; echo rc=$?` in the worktree → `ALL PASS 0 jobs in 0m0s`, `rc=0` (no file is tagged yet).

- [ ] **Step 6: Commit** `tools/tests/all.zsh tools/tests/test_all_runner.zsh`: `feat(tests): all.zsh --tier fast and quarantine headers`.

```json:metadata
{"files": ["tools/tests/all.zsh", "tools/tests/test_all_runner.zsh"], "verifyCommand": "env -u TMUX -u TMUX_PANE zsh tools/tests/test_all_runner.zsh; echo rc=$?", "acceptanceCriteria": ["--tier fast selects tier: fast headers plus an engine-fast job", "empty fast tier: ALL PASS 0 jobs, exit 0", "SLOW lines; exit 0, or 1 with TC_FAST_STRICT=1; never 4 in fast mode", "quarantine: failure prints QUARANTINED and does not gate", "quarantined engine files run as their own jobs in a full run", "--tier other than fast exits 2; --list honours --tier"], "modelTier": "standard"}
```

### Task 2: engine.json fast tier and the `integrations` setting

**Goal:** The engine's test run is the fast tier, and a project's `engine.json` `integrations` list is enforced at `run`, `enqueue` and `runIntegrate`; `mr` implies push consent.

**Files:**
- Modify: `docs/superpowers/engine.json`
- Modify: `engine/lib/engine/policy.js` (`loadConfig`)
- Modify: `engine/lib/engine/cli.js` (`cmdRun` ~191, `cmdEnqueue` ~432, usage strings)
- Modify: `engine/lib/engine/integrate.js` (`runIntegrate` ~624)
- Test: `engine/test/engine_cli.test.js`, `engine/test/engine_integrate.test.js`

**Acceptance Criteria:**
- [ ] `loadConfig` returns `integrations`: the file's list, or `["merge", "mr", "keep"]` when the key or the file is absent; a list with any other value, or not a list, throws `engine.json integrations must be a list of merge|mr|keep`.
- [ ] `engine run` and `engine enqueue` with an integration not in the list exit 2 with `engine: <cmd>: integration <x> is not allowed in this project (engine.json integrations: mr, keep)` and insert nothing.
- [ ] `--integration mr` stores `push=1` with or without `--push`.
- [ ] `runIntegrate` on a spec whose integration is not allowed returns a park with `integration <x> is not allowed by engine.json` and runs no test, merge or push.
- [ ] `docs/superpowers/engine.json` is exactly the value in Global Constraints.

**Verify:** `cd engine && env -u TMUX -u TMUX_PANE node --test test/engine_cli.test.js test/engine_integrate.test.js; echo rc=$?` → `rc=0`, `# fail 0`

**Steps:**

- [ ] **Step 1: Failing tests** (in each file's existing fixture style; temp repos write their own `docs/superpowers/engine.json`):
  - `engine_cli.test.js`: `enqueue refuses an integration engine.json does not list` — repo with `{"integrations": ["mr","keep"]}`, `enqueue <spec> --runner engine --integration merge --batch b` → rc 2, stderr contains `integration merge is not allowed in this project`, `SELECT COUNT(*) FROM specs` = 0. Same for `run`. (mutation: drop the check in `cmdEnqueue` → rc 0 → fails)
  - `engine_cli.test.js`: `mr implies push` — enqueue `--integration mr` without `--push` → stored row `push` = 1.
  - `engine_cli.test.js`: `no integrations key allows all three` — no key, `--integration merge` → rc 0.
  - `engine_integrate.test.js`: `runIntegrate parks a disallowed integration` — engine.json `{"integrations": ["mr","keep"]}`, spec `integration: "merge"` → result `outcome === "parked"`, question includes `not allowed by engine.json`, and the fake test command's marker file was not written. (mutation: drop the check → the test command runs → fails)
  - A `policy` unit check (in `engine_integrate.test.js` or wherever `loadConfig` is tested now): `{"integrations": ["merge","push"]}` → throws.
- [ ] **Step 2: RED:** the Verify command → the new tests fail.
- [ ] **Step 3: Implement:** `loadConfig` validates and returns `integrations` (also in the ENOENT branch). A helper `integrationAllowed(config, x) -> boolean` exported from `policy.js`. `cmdRun`: after the spec-file check, `loadConfig(mainRoot(worktree))`. `cmdEnqueue`: when `worktree` is known, `loadConfig(mainRoot(worktree))`; with no checkout there is no engine.json to read, skip. `push: (f.push || f.integration === "mr") ? 1 : 0` in both. `runIntegrate`: first line checks and returns `parked(...)`. Usage strings: `--push` is described as implied by `mr`.
- [ ] **Step 4: GREEN:** the Verify command → `rc=0`.
- [ ] **Step 5: engine.json:** write the Global Constraints value. Real-state check (read-only, the worktree's real file): `cd engine && node -e 'const p=require("./lib/engine/policy");const c=p.loadConfig("..");console.log(c.test, JSON.stringify(c.test_ok), c.test_rerun, c.integrations.join(","))'` → `zsh tools/tests/all.zsh --tier fast [0] null mr,keep`.
- [ ] **Step 6: Commit** the five paths: `feat(engine): fast-tier test run and an engine.json integrations list`.

```json:metadata
{"files": ["docs/superpowers/engine.json", "engine/lib/engine/policy.js", "engine/lib/engine/cli.js", "engine/lib/engine/integrate.js", "engine/test/engine_cli.test.js", "engine/test/engine_integrate.test.js"], "verifyCommand": "cd engine && env -u TMUX -u TMUX_PANE node --test test/engine_cli.test.js test/engine_integrate.test.js; echo rc=$?", "acceptanceCriteria": ["loadConfig returns integrations, default all three, invalid throws", "run/enqueue refuse a disallowed integration with exit 2 and the one-line reason, nothing inserted", "--integration mr stores push=1", "runIntegrate parks a disallowed integration before any test/merge/push", "engine.json equals the Global Constraints value"], "modelTier": "standard"}
```

### Task 3: CI-fix loop through the strategy

**Goal:** A red PR no longer parks at once: the engine reruns the failed jobs once, then integrate returns `ci_red` and the strategy starts a `ci_fix` job (fix, quarantine or rebase mode); after its commits the engine pushes and watches again; after 2 `ci_fix` jobs the spec parks as today.

**Constraints:**
- Read spec §3 and its "Calls made after the builder check" in full; they are the contract. The lead's call in Global Constraints (engine pushes the job's commits) holds.
- Integrate stays model-free: it never starts a job. It returns `{outcome: "ci_red", mode: "fix"|"quarantine"|"rebase", url, logs: <file path>, round: <n>}`; `strategy/spec_driven.js` `onIntegrated` decides.
- Watch step keys: round 0 keeps `pr_watch:<spec>` (in-flight specs resume); round n ≥ 1 uses `pr_watch:<spec>:<n>`. The round is the count of `ci_fix` jobs the spec has started. A push after a `ci_fix` uses `push:<spec>:<branch>:<n>`; `mr_create` is not run again.
- Red: one `gh run rerun <run id> --failed` per round (its own step row, resume-safe), then watch again in the same round. Still red → `mode: "fix"`, logs from `gh run view <id> --log-failed` written to a file under the spec's run dir, truncated to its last 200 KB. Green after the rerun → do not merge yet; return `mode: "quarantine"` with the failed job names and their logs. `gh pr merge` refused because the PR conflicts → `mode: "rebase"`.
- `ci_fix` job: new kind with `DEFAULT_RETRY.ci_fix` (as `impl()`), `SITE_RECS.ci_exhausted` (`{option: "approve", why: "approve runs one more CI-fix job", confidence: "low"}`), its own brief template ≤ 2 KB rendered (assert it), standard tier, the job budget like other jobs. Brief per mode: fix the failure / add `# quarantine: <date> <why>` (`//` in JS) headers to the failed test files (Task 1's header) / rebase on `origin/main` and resolve. The job commits; it never pushes.
- Third `ci_red` (2 `ci_fix` jobs done): park as today's red park (`pr_red` question, options `approve|fail`); approve starts one more `ci_fix`.
- Delivery semantics (an engine event consumer): a repeated `job_done` for the same `ci_fix` job requests integrate once (step-keyed); two `ci_red` results for the same round count once; an older round's result arriving after a newer round started is ignored (round is monotonic).
- Every `gh` argument shape you write (`gh run rerun --failed`, `gh run view --log-failed`, how a check maps to its run id, e.g. `gh pr checks --json link`) cites a one-line probe against the real `cisco-trkkn/agent-board` repo, read-only, in the task report.
- Tests use a fake `gh` on PATH (as `engine_pr_watch.test.js` does now); no network.

**Files:**
- Modify: `engine/lib/engine/integrate.js`, `engine/lib/engine/strategy/spec_driven.js`, `engine/lib/engine/policy.js`, `engine/lib/engine/compile.js` (or wherever job briefs are rendered: find it)
- Test: `engine/test/engine_pr_watch.test.js`, `engine/test/engine_integrate.test.js`, `engine/test/engine_strategy.test.js`

**Acceptance Criteria:**
- [ ] Fake gh: checks red, rerun red → integrate returns `ci_red` `mode: "fix"` with a logs file that holds the fake `--log-failed` text; exactly one `gh run rerun` call.
- [ ] Fake gh: red, rerun green → `mode: "quarantine"` with the failed job names; no `gh pr merge` call.
- [ ] Fake gh: merge refused as not mergeable (conflict) → `mode: "rebase"`.
- [ ] Strategy: `ci_red` with 0 or 1 prior `ci_fix` jobs → `start_job` `{kind: "ci_fix", tier: "standard"}` carrying mode and logs; with 2 → a park whose question names the red checks.
- [ ] Strategy: `job_done` of a `ci_fix` job → `request_integrate`; the same `job_done` delivered twice → one request.
- [ ] Re-integrate after a `ci_fix`: no before-merge test run, no `mr_create`, one push under `push:<spec>:<branch>:1`, a watch under `pr_watch:<spec>:1`; green → merged outcome as today.
- [ ] Restart mid-watch of round 1 (`pr_watch:<spec>:1` at intent) → the resumed watch keeps its `since` and does not start round 2.
- [ ] Rendered `ci_fix` brief ≤ 2048 bytes for each mode.
- [ ] Existing tests in the three files still pass (today's red park behaviour changes only where these criteria say).

**Verify:** `cd engine && env -u TMUX -u TMUX_PANE node --test test/engine_pr_watch.test.js test/engine_integrate.test.js test/engine_strategy.test.js; echo rc=$?` → `rc=0`, `# fail 0`

```json:metadata
{"files": ["engine/lib/engine/integrate.js", "engine/lib/engine/strategy/spec_driven.js", "engine/lib/engine/policy.js", "engine/lib/engine/compile.js", "engine/test/engine_pr_watch.test.js", "engine/test/engine_integrate.test.js", "engine/test/engine_strategy.test.js"], "verifyCommand": "cd engine && env -u TMUX -u TMUX_PANE node --test test/engine_pr_watch.test.js test/engine_integrate.test.js test/engine_strategy.test.js; echo rc=$?", "acceptanceCriteria": ["red+rerun red -> ci_red mode fix with logs file, one rerun", "red+rerun green -> mode quarantine, no merge", "conflict -> mode rebase", "strategy starts ci_fix for <2 prior jobs, parks at 2", "duplicate job_done -> one request_integrate", "re-integrate: no tests, no mr_create, push:<spec>:<branch>:1, pr_watch:<spec>:1", "restart mid round-1 watch resumes it", "ci_fix brief <= 2048 bytes per mode", "existing tests green"], "modelTier": "frontier"}
```

### Task 4: CI workflow: macOS, every suite, one `test` check

**Goal:** `.github/workflows/test.yml` runs every suite on macOS in parallel jobs on `pull_request` and on `push` to `main`, with the fast tier strict and one aggregate job named `test`.

**Files:**
- Modify: `.github/workflows/test.yml`

**Acceptance Criteria:**
- [ ] Triggers: `pull_request`, and `push` with `branches: [main]` only.
- [ ] No ubuntu job; every job `runs-on: macos-latest`.
- [ ] Jobs: `fast` (`TC_FAST_STRICT=1 zsh tools/tests/all.zsh --tier fast`), `suites` (`TC_TEST_BUDGET=100000 zsh tools/tests/all.zsh --suite board --suite zsh --suite tools --suite skills --suite statusline --suite hooks`), `engine` (`TC_TEST_BUDGET=100000 zsh tools/tests/all.zsh --suite engine`), `bridge` (`npm ci` then `node --test test/*.test.js` in `tools/discord-bridge`), `mods` (`claude/plugin/mods/*.test.ts`, with the command your probe shows works on node 22), `install-check` (today's `install.sh --check` step).
- [ ] An aggregate job `test` with `needs:` every job above and `if: always()`, which fails unless every needed job's result is `success`.
- [ ] Actions on Node-24 majors (`actions/checkout`, `actions/setup-python`, `actions/setup-node`): cite the release page or `action.yml` `runs.using` for each version chosen.
- [ ] Shared setup (checkout with `fetch-depth: 0`, Python 3.9, node 22, `brew install tmux ttyd fzf jq zsh`, git identity) is the same in every job that runs tests.
- [ ] The file parses: `ruby -ryaml -e 'YAML.load_file(".github/workflows/test.yml")'` exits 0, and `actionlint` passes when installed (say if it is not).

**Verify:** `ruby -ryaml -e 'y=YAML.load_file(".github/workflows/test.yml"); j=y["jobs"]; p j.keys.sort; p j["test"]["needs"].sort; p y[true] || y["on"]'` → keys include `bridge engine fast install-check mods suites test`; `test` needs the other six; `on` shows `pull_request` and `push` with `branches: ["main"]`

**Steps:**

- [ ] **Step 1: Probe the mods command:** `ls claude/plugin/mods/*.test.ts`, then try `node --test claude/plugin/mods/*.test.ts` and, if it fails on types, `node --experimental-strip-types --test …` with node 22.13; record the working command and its pass line in the report.
- [ ] **Step 2: Probe action versions:** read each action's latest major `action.yml` (`gh api repos/actions/checkout/contents/action.yml?ref=v5 --jq .content | base64 -d | grep using`), same for setup-python and setup-node; pick the majors on `node24`.
- [ ] **Step 3: Rewrite the workflow** to the Acceptance Criteria. Use a YAML anchor or repeated steps for shared setup (no composite action file). Aggregate job body: `if: always()` and a step that exits 1 when `${{ contains(needs.*.result, 'failure') || contains(needs.*.result, 'cancelled') || contains(needs.*.result, 'skipped') }}` is true.
- [ ] **Step 4: Verify** with the Verify command and actionlint if present.
- [ ] **Step 5: Commit** `.github/workflows/test.yml`: `ci: macOS only, every suite in parallel jobs, one aggregate test check`.

The workflow's real run is Task 8's PR.

```json:metadata
{"files": [".github/workflows/test.yml"], "verifyCommand": "ruby -ryaml -e 'y=YAML.load_file(\".github/workflows/test.yml\"); j=y[\"jobs\"]; p j.keys.sort; p j[\"test\"][\"needs\"].sort; p y[true] || y[\"on\"]'", "acceptanceCriteria": ["pull_request + push to main only", "macOS only", "jobs fast/suites/engine/bridge/mods/install-check", "aggregate test job needs all, if always, fails unless all success", "actions on node24 majors with cited source", "file parses; actionlint if installed"], "modelTier": "standard"}
```

### Task 5: Delete the rule-wording tests and meta-tests

**Goal:** No remaining test checks the wording of a markdown rule file or reruns other suites; each removal is listed in a note.

**Files:**
- Create: `docs/superpowers/notes/2026-12-04-wording-tests-removed.md`
- Modify/delete: test files under `board/tests/`, `tools/tests/`, `engine/test/`, `claude/hooks/tests/` (including `tools/tests/test_plugin.zsh`'s prose checks)

**Acceptance Criteria:**
- [ ] Every test file that reads a `.md` file (grep for `.md` paths, `orchestrator.md`, `worker.md`, `SKILL.md`, `README`, `INSTALL`) is classified in the note's table: `deleted` (the whole file pins wording), `checks removed` (count, for a file that stays: e.g. `test_plugin.zsh`'s ~60 prose pins), or `kept` (it reads the file as data, e.g. parses a manifest or frontmatter; one-line why).
- [ ] `board/tests/test_metrics_backfill_privacy.py` and `tools/tests/test_scout_isolation*` (whatever the meta-test files are named) are deleted; if `test_scout_isolation` has a privacy case that runs in under 2 s without rerunning a suite, it moves into a kept file and the note says where.
- [ ] No file classed CRITICAL in `docs/superpowers/notes/2026-12-01-test-triage.md` is deleted; checks removed from a CRITICAL file are wording-only (the note names what each kept check protects).
- [ ] Fixtures used only by deleted files are deleted (one `git grep` per fixture, cited in the note).
- [ ] Collection still works: the Verify command prints `errors 0`.

**Verify:** `env -u TMUX -u TMUX_PANE python3 -c 'import glob,unittest;L=unittest.TestLoader();n=e=0
for f in sorted(glob.glob("board/tests/test_*.py")+glob.glob("tools/tests/test_*.py")):
  m=f[:-3].replace("/",".");s=L.loadTestsFromName(m);n+=1;e+=len(L.errors);L.errors.clear()
print("loaded",n,"errors",e)' && zsh tools/tests/all.zsh --list > /dev/null; echo rc=$?` → `loaded N errors 0` and `rc=0`

Note structure: `# Wording and meta tests removed (2026-12-04)`, then a table `| file | class (deleted / checks removed / kept) | md read | why |`, then `## Fixtures removed` with the grep per fixture. Audit-style: find the content yourself; run each touched file that stays (`zsh <file>` / `python3 -m unittest <mod>`) once and paste its pass line.

Commit: the note plus `git rm`/edited paths, `test: delete rule-wording and meta tests`.

```json:metadata
{"files": ["docs/superpowers/notes/2026-12-04-wording-tests-removed.md", "tools/tests/test_plugin.zsh"], "verifyCommand": "env -u TMUX -u TMUX_PANE python3 -c 'import glob,unittest;L=unittest.TestLoader();n=e=0\nfor f in sorted(glob.glob(\"board/tests/test_*.py\")+glob.glob(\"tools/tests/test_*.py\")):\n  m=f[:-3].replace(\"/\",\".\");s=L.loadTestsFromName(m);n+=1;e+=len(L.errors);L.errors.clear()\nprint(\"loaded\",n,\"errors\",e)' && zsh tools/tests/all.zsh --list > /dev/null; echo rc=$?", "acceptanceCriteria": ["every test reading a .md file is classed deleted/checks removed/kept in the note", "metrics_backfill_privacy and scout_isolation meta-tests deleted (privacy case moved if cheap)", "no CRITICAL file deleted; removed checks wording-only", "orphan fixtures deleted with cited grep", "collection errors 0 and all.zsh --list rc 0"], "modelTier": "standard"}
```

### Task 6: Rules and program spec follow the model

**Goal:** The live rule files and the program spec say: run your task's tests and the fast tier, push, CI decides; Queue mode offers only the project's `integrations`; track T is replaced by this spec.

**Files:**
- Modify: `claude/worker.md` ("Tests and builds", "Finish")
- Modify: `claude/skills/test-driven-development-extras/SKILL.md` (§3 "One real run of a deciding external command")
- Modify: `claude/orchestrator.md` (Queue mode step 1; Workflow table's `finishing-a-development-branch` row)
- Modify: `docs/superpowers/specs/2026-12-01-agent-board-refactor-program-design.md` (§6 track T, §7 acceptance)

**Acceptance Criteria:**
- [ ] `worker.md` "Tests and builds": in a project whose `docs/superpowers/engine.json` `test` is a fast tier, run the task's own tests and that command; the full suite runs in CI, not locally. "Finish": a worker whose brief allows a push pushes its branch, and a red PR check is fixed on that branch.
- [ ] `test-driven-development-extras` §3: the one real run of a deciding external command is a CI-tier test (no `tier: fast` header) and is not run locally in such a project; a project without a fast tier keeps today's rule.
- [ ] `orchestrator.md` Queue mode step 1 and `finishing-a-development-branch`: when the project's `docs/superpowers/engine.json` has `integrations`, offer only those (agent-board: PR or keep; choosing PR is the push consent for that branch only).
- [ ] Program spec §6: track T is marked replaced by `2026-12-01-ab-testing-model-design.md` (CI and Linux chores fold into its §4; Linux paths stay a chore); §7: "every existing suite green" → "the stage's PR checks are green", and the `all.zsh` wall-time line is removed.
- [ ] Each edit is the smallest change that says it; no other paragraph changes (`git diff --stat` shows only these four files).

**Verify:** `git diff --stat HEAD~1 -- claude/worker.md claude/orchestrator.md claude/skills/test-driven-development-extras/SKILL.md docs/superpowers/specs/2026-12-01-agent-board-refactor-program-design.md && grep -c 'tier fast\|fast tier' claude/worker.md claude/skills/test-driven-development-extras/SKILL.md && grep -n 'integrations' claude/orchestrator.md` → four files changed; each count ≥ 1; at least one `integrations` line in orchestrator.md

**Steps:**

- [ ] **Step 1:** Make the four edits to the criteria, following `writing-for-agents` style (the files' own voice: short declarative rules, the reason after "The reason:").
- [ ] **Step 2:** Run the Verify command after the commit.
- [ ] **Step 3: Commit** the four paths: `docs(rules): fast tier locally, CI decides; queue offers the project's integrations`.

```json:metadata
{"files": ["claude/worker.md", "claude/orchestrator.md", "claude/skills/test-driven-development-extras/SKILL.md", "docs/superpowers/specs/2026-12-01-agent-board-refactor-program-design.md"], "verifyCommand": "git diff --stat HEAD~1 -- claude/worker.md claude/orchestrator.md claude/skills/test-driven-development-extras/SKILL.md docs/superpowers/specs/2026-12-01-agent-board-refactor-program-design.md && grep -c 'tier fast\\|fast tier' claude/worker.md claude/skills/test-driven-development-extras/SKILL.md && grep -n 'integrations' claude/orchestrator.md", "acceptanceCriteria": ["worker.md: task tests + fast tier locally, CI decides; push and fix red PR on the branch", "tdd-extras §3: real run is a CI-tier test where a fast tier exists", "orchestrator.md offers only engine.json integrations", "program spec §6 track T replaced, §7 PR checks green, wall-time line gone", "only the four files change"], "modelTier": "standard"}
```

### Task 7: Tag the tests that already meet the fast-tier rules

**Goal:** Every existing test file that already meets the fast-tier rules carries the `tier: fast` header, and the fast tier runs under its limits on this machine.

**Files:**
- Modify: test files under `board/tests/`, `tools/tests/`, `engine/test/`, `claude/hooks/tests/` (header line only)

**Acceptance Criteria:**
- [ ] A file is tagged only if it: starts no subprocess, git repo, tmux server, network call, `gh`, child Claude, sleep or timer (grep for `subprocess`, `spawn`, `execFile`, `tmux`, `git `, `sleep`, `setTimeout`, `time.sleep`, `tt_` helpers that start servers, and read what the hits do), and runs alone in under 2 s (time it: `/usr/bin/time` of its job command).
- [ ] The report lists each tagged file with its measured time, and each candidate rejected with the rule it breaks (at least the top 20 candidates by the triage's time column).
- [ ] `env -u TMUX -u TMUX_PANE TC_FAST_STRICT=1 zsh tools/tests/all.zsh --tier fast` exits 0 with no `SLOW:` line; its job count equals the number of tagged non-engine files plus 1 if any engine file is tagged.
- [ ] Only header lines are added (`git diff` shows one added line per file, no removals).

**Verify:** `env -u TMUX -u TMUX_PANE TC_FAST_STRICT=1 zsh tools/tests/all.zsh --tier fast; echo rc=$?` → last verdict line `ALL PASS N jobs in 0m…s` with N ≥ 1, no `SLOW:` line, `rc=0`

**Steps:**

- [ ] **Step 1:** Build the candidate list from `docs/superpowers/notes/2026-12-01-test-triage.md` (small time, no subprocess noted) and a grep for the excluded calls; time each candidate alone.
- [ ] **Step 2:** Add the header as a new line 2 (after a shebang) or line 1 (no shebang); a Python file keeps its docstring working (a comment line before it is fine).
- [ ] **Step 3:** Run the Verify command; untag any file that shows in a `SLOW:` line.
- [ ] **Step 4: Commit** only the tagged files: `test: tag the tests that meet the fast-tier rules`.

```json:metadata
{"files": ["board/tests", "tools/tests", "engine/test"], "verifyCommand": "env -u TMUX -u TMUX_PANE TC_FAST_STRICT=1 zsh tools/tests/all.zsh --tier fast; echo rc=$?", "acceptanceCriteria": ["tagged files meet the no-subprocess/no-timer rules and run alone < 2 s", "report lists tagged files with times and rejected top-20 candidates with the rule broken", "fast tier strict run exits 0, no SLOW line, job count matches", "diff adds one header line per file, removes nothing"], "modelTier": "standard"}
```

### Task 8: Open the PR, CI green, then protect `main`

**Goal:** This branch reaches GitHub as a PR whose new `test` check runs green on macOS, and branch protection on `main` requires that check.

**Files:**
- none in the repo (GitHub state only)

**Acceptance Criteria:**
- [ ] The branch is rebased on `origin/main` if main moved, the full local `zsh tools/tests/all.zsh` has run once (its verdict line pasted, failures triaged as pre-existing or ours), and the branch is pushed: `git push -u origin ab-testing-model`.
- [ ] `gh pr create --base main --head ab-testing-model --fill` opened a PR; its body ends with the attribution your harness specifies.
- [ ] `gh pr checks <url>` lists the jobs `fast`, `suites`, `engine`, `bridge`, `mods`, `install-check` and `test`, with `test` = pass (real run on GitHub's macOS runners). A red job is fixed on the branch and pushed, up to the time the lead allows; report each red with its log line.
- [ ] Branch protection set: `gh api -X PUT repos/cisco-trkkn/agent-board/branches/main/protection` with required status check context `test`, `strict: false`, `enforce_admins: false`, `required_pull_request_reviews: null`, `restrictions: null`. `gh api repos/cisco-trkkn/agent-board/branches/main/protection --jq '.required_status_checks.contexts, .required_status_checks.strict, .enforce_admins.enabled'` → `["test"]`, `false`, `false`.
- [ ] The PR is not merged by this task (the lead merges at finishing).

**Verify:** `gh api repos/cisco-trkkn/agent-board/branches/main/protection --jq '.required_status_checks.contexts, .required_status_checks.strict, .enforce_admins.enabled'` → `["test"]` / `false` / `false`

This is a push and a remote setting: the user approved both (spec §5, handoff "lands by PR"). Run it after Tasks 1–7 are reviewed. Mechanical; the lead may run it itself.

```json:metadata
{"files": [], "verifyCommand": "gh api repos/cisco-trkkn/agent-board/branches/main/protection --jq '.required_status_checks.contexts, .required_status_checks.strict, .enforce_admins.enabled'", "acceptanceCriteria": ["full local all.zsh ran once, verdict pasted; branch pushed", "PR opened with attribution", "PR checks list fast/suites/engine/bridge/mods/install-check/test with test=pass", "protection: contexts [test], strict false, enforce_admins false", "PR not merged by this task"], "modelTier": "mechanical"}
```

---

**Order:** 1 → 2 → 3; 1 → 4; 5 (independent); 2 → 6; 1, 5 → 7; all → 8. Tasks 1, 4, 5 and 6 touch disjoint files and may run at the same time; 7 waits for 5 (no tagging of files about to be deleted).
