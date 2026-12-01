# agent-board tech debt beyond the 2026-11-30 audits (2026-12-01)

Worker report, read-only on ~/agent-board (main at d3c415b). Aligned with the refactor program (S0 in progress by the interiors lead). It skips what the two audits already list (hooks, watchers, env leak, rule bloat) and adds what they did not read: CI, test bloat, worktree hygiene, Discord formatting, and the user's decisions of today.

## User decisions today (for the S1 and S4 specs)
1. **No Linux support.** "There will be no linux users of this tool." CI's ubuntu job and the Linux code paths are debt.
2. **Drop `#command-center`.** So the overseer's chat duty needs no new home; S1 can delete the overseer outright.
3. **Keep scout posts, in project channels**, via the engine outbound queue (S4). Today `board/scout_post.py:24` hard-codes `PROJECT = "agent-board"`.
4. **Discord text must be formatted gracefully.** Cards and buttons are fine; huge text blocks are not.
5. **Drop `#approvals` too.** `board/discord_ops.py` mirrors decisions into it today; under S4 approvals come only as buttons in the idea's own thread. With both channels gone, `discord_ops.py` and the `_ops` bridge have no job left once the S4 question table lands.
6. **Every test runs in under 5 minutes**; a lot of tests get cut and rewritten (section C).

## A. CI
- **Main went red at 15:12Z for an infra reason, not code.** The ubuntu job's `apt-get install` got 503 from the mirror (fzf, ttyd). Because later steps run `if: !cancelled()`, it then reported 20+ misleading `test_trust` failures ("/usr/bin/env: zsh: No such file"). I reran the failed job (`gh run rerun 46676236265 --failed`).
- **Drop the ubuntu matrix leg** (decision 1). It costs about 15 min of runner time a push and is flaky; 21 commits went into making it green (`git log --grep=linux|ubuntu`).
- **CI runs each PR commit twice** (`on: push` and `on: pull_request`, no branch filter): with 2 OSes that is 4 jobs of about 20 min per pushed PR commit. Restrict `push` to `main`.
- **CI misses whole suites:** it runs board, `tools/tests/*.py` and the serial `run-all.zsh`, but not the engine node suite (`engine/test`, the biggest single job, about 7 min locally), the bridge suite, the docs-* skill suites, the statusline suite or the hook tests. `tools/tests/all.zsh` already runs all of them in parallel; CI should call it (it would also replace the 12.5-min serial zsh step).
- Node 20 action deprecation warnings (`checkout@v4`, `setup-node@v4`, `setup-python@v5`).

## B. Linux-only code (decision 1)
About 10 small spots: `tools/lib/discord.zsh:190-193` (/proc environ), `tools/lib/awake.zsh:15-16` (/proc exe), `claude/plugin/scripts/kill-guard.sh:25-31` and `claude/plugin/mods/kill-guard.js:103-108` (/proc exe), `board/restore.py:56` and `bin/tmux-ctl:399` (" (deleted)" lsof suffix), `bin/tmux-dash:58` (xdg-open), `tools/tests/lib.zsh:66` (GNU stat), and the printable separator comments in `board/paneclass.py:39` and `board/server.py:53,148`. The separator is harmless to keep. The kill-guard script is already slated for deletion.

## C. Test bloat, and the plan to run everything in under 5 minutes (decision 6)

**Decision 6 (user):** every test runs in under 5 minutes, and a lot of tests get cut and rewritten to get there. `tools/tests/all.zsh` already has this budget (`TC_TEST_BUDGET`, default 300 s; it prints `SLOW:` and exits 4). It is ignored today.

### Where we are
- Size: about 92,600 lines of tests against about 48,400 lines of source. board/tests is 58.6K lines in 289 files; tools/tests 10.7K; engine/test 19.2K; bridge 4.1K.
- Wall time of full `all.zsh` runs on this 12-core Mac: 8m50s to 12m27s ("ALL PASS 256 jobs in 12m27s", "SLOW: … over the 5 min budget" in the run logs). CI runs the zsh suite serially: about 20 minutes per macOS job.
- Summed job time is about 6,700 s (medians of the last 40 full runs in `~/.local/state/agent-board/tests/history.jsonl`). On 12 cores, under 5 minutes needs about 2,700 s or less. That is **a cut of about 60%**, and no single job may run past about 120 s.

Where the 6,700 s goes:

| group | jobs | s | share |
|---|---|---|---|
| metrics_* family | 20 | 1,071 | 16% |
| scout / dream / discover | 24 | 849 | 13% |
| meta-tests that rerun other suites | 4 | 839 | 13% |
| worktree_* family | 9 | 686 | 10% |
| engine (one node job) | 1 | 424 | 6% |
| improve_* family | 8 | 378 | 6% |
| deleted by S1 / S3 / S4 / dropped channels | 49 | 643 | 10% |
| everything else | 145 | 1,809 | 27% |

**The refactor stages delete only about 10% of the time.** Most of the cost is in git-heavy board families the refactor does not touch, so the cut is its own track and can start now.

Alone and serial on an idle machine, from my timing run:
- `test_improve_isolation`: 280 s for 1 test, FAILED on main (output not captured; it snapshots live files that live agents write to, see 1 below);
- `test_metrics_backfill_privacy`: 298 s for 2 tests;
- `test_metrics_record_git`: 214 s for 39 tests, 5.5 s each;
- `test_improve_apply`: 128 s for 31 tests.
- `test_scout_draft`: 153 s for 31 tests;
- `test_worktree_safety_classify`: 79 s for 36 tests;
- `test_dream`: 33 s for 43 tests;
- the engine node suite was cut off by my run's 1,200 s lane limit, so it has no solo time; the history median is 424 s under parallel load.

### What makes it slow
1. **Meta-tests that rerun whole families** (839 s), so those families run twice in every full run:
   - `test_improve_isolation` reruns every `test_improve_*` module and compares snapshots of live files (`docs/superpowers/metrics/runs.jsonl`, `~/.task-observer/.../PENDING.md`, the engine dir). Any live agent writing those during its 5 minutes fails it.
   - `test_metrics_backfill_privacy` reruns every `test_metrics_[!b]*` module at once, inside an already parallel runner.
   - also `test_scout_isolation` and `test_all_runner.zsh`.
2. **Code under test makes many git calls, and near-variant tests repeat them.** `test_metrics_record_git` already copies a prebuilt template repo, so setup is not the cost. Each `metrics.build_record_static` call runs dozens of git commands (about 50 ms each here; I measured `git rev-parse` ×50 at 2.4 s), and 39 tests repeat it with small variations.
3. **One undivided engine job** (424 s, about 750 node tests) sets the critical path by itself, and it is red in 19 of the last 40 full runs (timer and real-tmux tests).
4. **Fixed sleeps:** 119 literal sleeps in `tools/tests/*.zsh`, about 342 s summed; 66 `time.sleep` in board tests, about 46 s.
5. **Real tmux servers and real Claude-like processes** in many zsh tests (`test_ctl_dialog_press` 87 s, `test_ctl_awake` 81 s, `test_engine_start` 94 s, `test_ctl_dialog_show` 76 s).

### Plan (proposed as its own track "T", beside S1–S5)
Rules for every rewritten test:
- **One real run per external boundary per module** (git, tmux, gh, node). The rest test pure logic on canned output: feed parsers recorded git, tmux or gh text. This is the test-driven-development-extras rule ("one real run of a deciding external command"), applied as a ceiling, not a floor.
- **No meta-test reruns.** Leak checks move into the runner: `all.zsh` snapshots the guarded live files before and after the whole run, once.
- **Table-driven over near-copies:** 31 variant tests of one function become one table test where each row costs microseconds, not a git repo.
- **No fixed sleeps:** poll for the condition with a short timeout.
- **Hard caps, enforced:** `all.zsh` fails any job over 60 s (a `# slow-ok` header allows 120 s, for at most 5 jobs). The suite fails over 300 s (exit 4 becomes red, not a warning). Same caps in CI.
- **Split the engine job** per test file so it parallelises; fix or delete its timer-flaky tests.
- **Don't rewrite what a stage deletes:** S1/S3/S4 tests are left as they are until their stage merges and removes them.

Target budget (job-seconds):

| group | now | target | how |
|---|---|---|---|
| meta reruns | 839 | 10 | runner-level snapshot |
| metrics_* | 1,071 | 250 | table tests on canned git; 1 real-git test per module |
| scout / dream / discover | 849 | 200 | same; canned fetch fixtures |
| worktree_* | 686 | 150 | same |
| improve_* | 378 | 100 | same |
| engine | 424 | 300 | split per file, drop duplicate scenarios |
| everything else | 1,809 | 1,100 | no fixed sleeps; one real tmux run per zsh module |
| **total** | **6,056** | **2,110** | |
| S1/S3/S4 tests | 643 | 0 | deleted by their stages |

About 2,100 + 640 s is about 3.8 minutes of wall time on 12 cores before the stages, and about 3 minutes after them. **CI caveat:** the macOS runner has 3 cores, not 12, so CI will stay above 5 minutes unless it runs a smaller tier. Either accept a longer CI time, or tag the real-boundary tests and run only those plus the fast tier on every push.

Order:
1. The cheap structural wins: delete the four meta-tests (put the leak snapshot in `all.zsh`), split the engine job, turn on the caps in report-only mode. This alone should take about 1,300 s off.
2. Then family by family: metrics, scout/dream/discover, worktree, improve.
3. Then the zsh tail.

Each step is one PR with a before/after of `all.zsh` time. S0 is editing the desk and env tests right now, so T stays off those files until S0 merges.

Flaky jobs to fix or delete along the way (failed in some of the last 40 full runs, not all):
- engine 19/40;
- `test_teammate_hooks.zsh` 6;
- `test_bg_lock.zsh` 5;
- `test_repo_paths.zsh` 4;
- `test_improve_isolation` 4/21;
- `test_scout_isolation` 3.

Tests that the program deletes with their code (my name match, so approximate):
- S1: about 23 files, 7.2K lines (`desk_lead.test.js` 1.8K, `test_relay.py` 0.8K, `test_discord_watch.py` 0.8K, the watch, stall, notify, lead_state, liveness and overseer tests).
- S3: 9 files, 1.1K lines (orchestrator, handoff, queue-rule pins, `desk_read.test.js`).
- S4: about 22 files, 6.8K lines (discord dialogs, feed and controls, six `test_ctl_approve_*` files, remote-ask, remote-marker, kill-guard and context-recall tests). Some of these subjects move rather than go, so their tests get rewritten.
- Dropping `#command-center` and `#approvals` (decisions 2 and 5) takes all of `board/discord_ops.py` (897 lines) and the `_ops` bridge, `bin/claude-overseer`, `bin/tmux-overseer`, and about 2K lines of tests (`test_discord_ops.py` 1,444, the overseer and ops zsh tests, `e2e-overseer.zsh`).

## D. Worktree sweep defeated by `.superpowers/`
9 merged agent-board worktrees are still held (`git branch --merged main`: engine-honest-rerun-drop, engine-worker-trust, fix/ci-green, metrics-model-and-successor, new-project-remote, night-watch, pcee-engine-part-3, remote-lead-liveness, run-watch, spec-pcee-engine-part-1). Plus 21 merged remote branches. `~/.local/state/agent-board/worktree-sweep.log` shows them "kept: ignored files: .superpowers/". What is left there is an empty `sdd/` with a `.gitignore` plus brief and report files (for example `run-watch/.superpowers/refresh-report.md`). Every SDD run therefore leaves a worktree the sweep never removes. Fix (S4 chore, when worktree-sweep moves into the engine): archive `.superpowers/*.md` at finish and treat `.superpowers/` as removable. I removed nothing.

## E. Discord formatting (decision 4)
No shared formatter. About 12 posters hard-cut text at 2,000 characters (`board/discord_ops.py:285,297,361,475,660,773`, `discord_controls.py:47`, bridge `bridge.js:230,269,302,370,372`), which can cut mid-sentence and leave a code fence unclosed. `lib/commands.js:73` wraps whole replies in a code fence. The lead's own replies are model prose with no shape rule. No log keeps sent text (outboxes drain; `audit.jsonl` holds only button presses), so I could not measure real messages.
Suggested for S4: one formatter in the engine outbound module that every machine message goes through:
- a headline line, then at most about 8 bullet lines;
- longer detail split at paragraph boundaries into thread replies, or attached as a `.md` file;
- never a mid-fence cut;
- no whole-message code fences.
Add one line to `thinker.md` (S3) for agent replies: short answers, numbered lists, details in a file or follow-ups. Keep a short sent-text log so formatting can be measured.

## Other
- `board/metrics.py` is 2,515 lines, the largest module (13 test_metrics_* modules).
- Only 3 TODO/FIXME markers in source: debt here is structural, not marked.
