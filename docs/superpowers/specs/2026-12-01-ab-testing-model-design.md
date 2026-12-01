# agent-board testing model: a fast local tier, CI decides, every spec lands by PR

Date: 2026-12-01 · Status: approved by the user in the interiors lead session, 2026-12-01 (approach A; "i approve, leave interiors alone, delete the 139 tests"). Replaces track T of the refactor program (`2026-12-01-agent-board-refactor-program-design.md` §6) and its "every test in under 5 minutes" rule. Draft source: section T of `docs/superpowers/notes/2026-12-01-tech-debt-tests-ci-discord.md`.

## Why

The user, 2026-12-01: "Hundreds of tests taking minutes slows down my ability to output features. Minimize the number of tests and simplify what is being tested. Anything long running or complex should run in GitHub, where errors can be corrected by agents specifically looking for red MR checks. Agents pushing feature branches shouldn't get slowed down here."

What slows features today:
- The engine runs the whole local suite before every merge and again after it, under one engine-wide suite lock (`engine/lib/engine/integrate.js` `runTests`/`testsWithRerun`, `docs/superpowers/engine.json` = `{"test": "zsh tools/tests/all.zsh", "test_ok": [0, 4]}`). Each spec waits 9–12 minutes per run (37 on a loaded machine, 2026-12-01), one spec at a time; `test_ok` includes 4, so "over budget" passes anyway.
- About 7,500 test cases in about 450 files; 35 files test the wording of rule `.md` files; the slow and flaky part is real git repos, tmux servers, process kills and timers run locally.
- Most specs land by a local merge into `main` (local main was 26 commits ahead of origin on 2026-12-01), so GitHub CI never sees them before they land, and `main` has no branch protection.

## Goals

1. An agent or the engine never waits locally on more than the fast tier (under 30 s, no queue between specs).
2. Every engine-run spec lands in `main` through a pull request whose checks are green.
3. A red check is fixed by an agent the engine starts for it, not by the author, who has moved on.
4. Far fewer, simpler tests: about 7,500 cases → about 1,500 (about 1,000 fast, about 500 CI).

## Non-goals

- interiors keeps its current testing (the user: "leave interiors alone").
- No Linux support (program Decision 11): CI is macOS only.
- Tests of code that S1, S3 or S4 deletes are not rewritten first; they go with their stage.

## Anti-goals (a failure even if it works)

- A spec waits on a local heavy suite, or on another spec's tests.
- `main` gets a commit whose checks did not pass (outside the user's own admin bypass).
- A test that checks prose or wording, or that reruns other suites.
- A CI-fix loop that runs without limit or cost cap.

## Approaches considered (how a finished spec reaches `main`)

- **A. Every engine-run spec becomes a PR; the engine merges it on green checks and starts a CI-fix job on red** — chosen by the user. `main` only gets green work; about 15 minutes of CI per spec, which no agent waits on.
- B. Keep local merges and push `main`; CI runs on `main` afterwards with a fix job on red. Fastest to land, but `main` can be red and specs pile onto a red `main`.
- C. Keep today's per-spec choice (merge / mr / keep). Merged specs would skip CI, which undoes the model.

## The design

### 1. Two tiers
- A test is **CI tier** unless its file carries a `# tier: fast` header line (`// tier: fast` in JS) in its first 5 lines (the builder's call where the header sits for each language).
- **Fast tier:** pure logic on canned input — parsers, rule tables, decision functions. No real git repo, no tmux server, no network, no `gh`, no child Claude, no sleeps or timers. Under 2 s per file and under 30 s for the whole tier.
- `tools/tests/all.zsh --tier fast` runs only fast-tier files and fails (non-zero, no exit-4 pass) when the tier exceeds 30 s or a file exceeds 2 s. `all.zsh` with no flag runs everything, as today.

### 2. Local runs
- `docs/superpowers/engine.json`: `test` becomes the fast tier (`zsh tools/tests/all.zsh --tier fast`), `test_ok` becomes `[0]`.
- The engine's before-merge run is that fast tier. The suite lock stays but guards only the fast tier, so specs no longer queue behind each other's heavy suite.
- Agents' rules (`claude/worker.md`, the teammate rules, the `test-driven-development-extras` skill's "one real run of a deciding external command") say: run the task's own tests and the fast tier, push, CI decides. The real-boundary run is a CI-tier test; it is not run locally.

### 3. How a spec lands (approach A)
- Every engine-run spec in agent-board integrates as `mr`: the engine pushes the spec branch, opens the PR (`gh pr create`, existing `doMr`), watches its checks (existing `prWatch`), merges it on green (existing `prMerge`) and pulls local `main` (existing `pullTarget`).
- The `merge` (local merge) answer is no longer offered for engine-run agent-board specs; `keep` stays. Queue mode's question becomes "PR (default) or keep the branch", and choosing PR is the push consent for that branch (it never allows a push to `main`).
- **Red checks:** instead of parking, the engine fetches the failed-job logs (`gh run view <id> --log-failed`) and starts a **CI-fix job** on the spec's branch and worktree: a new engine job kind with its own brief of at most 2 KB (program §3 lever 3), the failed logs as a file, the standard tier, and a budget like other jobs (program §3 lever 5). It commits and pushes to the same branch; the PR's checks run again; the watch continues.
- After **2** failed CI-fix attempts on one spec, the spec parks and asks the user, as parks do today (buttons in its thread / the question table).
- **Flaky tests:** a CI test that fails and then passes on a rerun of the same commit is tagged `quarantine` by the CI-fix job (a `# quarantine: <date> <why>` header), and stops gating merges until it is rewritten or deleted. CI reports quarantined tests but does not fail on them.

### 4. CI (GitHub Actions)
- macOS only (drop the ubuntu leg); triggers: `pull_request`, and `push` to `main` only (not twice per PR commit).
- Runs every test, in parallel jobs: `all.zsh` (all tiers), the engine node suite, the bridge suite and `claude/plugin/mods/*.test.ts` (neither runs anywhere today), the docs-* skill, statusline and hook suites. Target under 15 minutes per PR; the user accepts CI time above 5 minutes.
- Actions moved off Node 20.

### 5. `main` on GitHub
- Branch protection on `main`: the CI test check must pass, changes go by PR. The user (admin) keeps a bypass for hand fixes.
- Plans, specs, notes and other docs that a lead commits also reach `main` by PR (an engine `chore` or a lead PR), not by a direct push.

### 6. Fewer tests
In order, each one PR that deletes what it replaces:
1. **Delete now (approved):** the 139 files the 2026-12-01 triage classed CUT (`docs/superpowers/notes/2026-12-01-test-triage.md`), plus the 35 rule-wording tests and the remaining meta-tests that rerun suites (`test_metrics_backfill_privacy`, `test_scout_isolation`; `test_all_runner.zsh` was classed keep-shrink by the triage: it tests `all.zsh` on stub jobs).
2. **Group by group** (metrics, scout/dream/discover, worktree, improve, engine, the zsh `tmux-ctl` tests): keep one real-boundary test per module in the CI tier, move the decisions into fast table tests, one behaviour per test with variants as table rows. A group's case count drops about 80%. A bug fix adds a row, not a file.
3. **CRITICAL files** in the triage (lose work, leak a secret, bypass a gate, stall or mis-merge the queue, stop agents starting) keep their protection; they are shrunk and split into tiers, never deleted without a replacement.
4. S1, S3, S4 delete their own tests with their code.

What a test may check: one behaviour a user or agent depends on. Never prose or wording, never log lines, help text or formatting unless something parses them, never a rerun of other suites.

## Calls made after the builder check (the lead's, correctable)

- **CI-fix runs through the engine's job loop,** not inside `landPr` (revised at planning: the engine starts model jobs only from its strategy, `strategy/spec_driven.js`). A red PR makes integrate return a `ci_red` result with the failed-job logs instead of a park; the strategy starts a `ci_fix` job on the spec's worktree; when that job is done the strategy requests integrate again, which watches the PR anew. Each watch has its own step key (`pr_watch:<spec>:<n>`), so a restarted engine resumes; the attempt count is the number of `ci_fix` jobs of the spec. The spec holds no queue turn while CI runs, as today.
- **Required check:** CI ends with one aggregate job named `test` that `needs:` every suite job; branch protection requires only `test`. "Require branches to be up to date" is **off**, so one merged PR does not make the others stale; a PR whose merge conflicts gets a CI-fix attempt to rebase.
- **Flaky vs red:** on a red check the engine first reruns the failed jobs once (`gh run rerun <id> --failed`), which is not counted as an attempt. Green on that rerun → the CI-fix job only quarantines the failed tests (header) and pushes. `all.zsh` runs quarantined files as non-gating and lists them; CI's full run ignores the time budget (no exit 4 in CI).
- **Where "PR only" is enforced:** a project setting in `engine.json`, `"integrations": ["mr", "keep"]`, checked at `enqueue`/`run` (refused with a one-line reason) and again in `runIntegrate`. It covers lead-run and engine-run specs alike. Choosing `mr` sets the push consent for that branch (`push=1`); `--push` is no longer asked separately. The lead's `finishing-a-development-branch` follows the same setting.
- **Fast tier and timing:** engine fast-tier files run as one `node --test <fast files>` job; splitting the whole engine job per file is not part of step 1. A time-limit breach (2 s per file, 30 s tier) is a warning locally, never a red gate, so a slow machine day does not block merges; CI fails a PR whose fast-tier file breaches the limit there.

## Program changes
- Program spec §6: track T is replaced by this spec; its chores "CI" and "Linux code" fold into §4 and the Linux paths stay a chore.
- Program spec §7: "every stage keeps every existing suite green" becomes "the stage's PR checks are green"; the `all.zsh` wall-time acceptance line goes.
- The ideas filed 2026-12-01 for T1, T2–T5, T6 and the CI chore are superseded by this spec.

## Order and rollout
0. Local `main` (26 commits ahead) was pushed to origin on 2026-12-01 at the user's choice, before protection; anything that lands before protection goes the same way.
1. **Flip the gate:** `all.zsh --tier fast` (an empty fast tier passes), `engine.json` to the fast tier, CI to macOS/all suites, branch protection, engine `mr`-only for agent-board with the CI-fix job. From here agents are never slowed by the heavy suite.
2. Deletions (§6 step 1). The 139 CUT files are being deleted now on branch `test-cut`, ahead of this spec, at the user's request.
3. Group rewrites, filling the fast tier.

## Risks
- An agent learns of a git or tmux break about 15 minutes after pushing, from the CI-fix job. Accepted by the user.
- The CI-fix job is a new model call per red check; capped at 2 attempts per spec and by the job budget.
- Until the group rewrites fill it, the fast tier is thin, so more breakage is first seen in CI.
- The engine needs `gh` authenticated with push and merge rights on the repo (it already does for `mr` specs).

## Left to the builder
- The exact fast-tier header syntax per language and how `all.zsh` discovers it.
- The CI job split and caching.
- The CI-fix brief's wording and its tier escalation.
- Which existing tests move to the fast tier first (any file that already meets the fast-tier rules).
