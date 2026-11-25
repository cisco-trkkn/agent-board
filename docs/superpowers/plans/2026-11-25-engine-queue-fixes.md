# Engine queue fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the fourteen defects and gaps the 2026-11-23..25 queue ran into (spec D1-D14), so a finished spec reaches `main` without a person unless a test is really red, and the evidence of every red run survives.

**Architecture:** Six independent fixes in existing files (shell: `bin/tmux-ctl`, `bin/_tc_bins.zsh`, `tools/tests/all.zsh`; board: `overview.py`, `watch.py`, `metrics_tasks.py`, a test; engine: `queue_report.js`), then four engine tasks in order on `core.js`/`integrate.js`: Task 7 makes integrate asynchronous with DB locks and lets an integrate-only answer go on at once (frontier), Task 8 keeps test logs, reruns red jobs alone and puts the evidence in the ask, Task 9 adds the `pr_watch` merge of `mr` specs, Task 10 re-posts stale waits. Task 11 runs the full suites.

**Tech Stack:** zsh and tmux 3.8 (`tools/tests/lib.zsh` scratch servers), Python 3 standard library (`board/`, `unittest`), Node ≥ 22.13 with `node:sqlite` and `node:test` (`engine/`), `gh` 2.102.0 and `glab` 1.121.0 (stubbed in tests).

**Spec:** docs/superpowers/specs/2026-11-25-engine-queue-fixes-design.md

**Written 2026-11-25** against `main` a4778f8. Tasks 1-6 carry diffs generated (`git diff`) from a scratch copy of `main` with the task applied; each diff applies with `git apply` on a4778f8, and its tests were run there: green with the change, red without it (counts in each task). Task 8's `evidence.js` and its 5 tests were run the same way. The rest of Tasks 8-10 depends on Task 7's code and was not run.

```json:manifest
{
 "spec": "docs/superpowers/specs/2026-11-25-engine-queue-fixes-design.md",
 "base": "a4778f875be6d338fe0f9115653e1a42a52bd0a0",
 "depends_on": [],
 "writes": [
  {
   "path": "bin/tmux-ctl",
   "mode": "modify"
  },
  {
   "path": "bin/_tc_bins.zsh",
   "mode": "modify"
  },
  {
   "path": "tools/tests/test_engine_start.zsh",
   "mode": "modify"
  },
  {
   "path": "tools/tests/all.zsh",
   "mode": "modify"
  },
  {
   "path": "tools/tests/test_all_runner.zsh",
   "mode": "modify"
  },
  {
   "path": "engine/lib/engine/queue_report.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/engine_queue_report.test.js",
   "mode": "modify"
  },
  {
   "path": "board/overview.py",
   "mode": "modify"
  },
  {
   "path": "board/watch.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_watch_runs.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_watch_runs_fixes.py",
   "mode": "create"
  },
  {
   "path": "board/metrics_tasks.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_metrics_tasks.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_paneclass.py",
   "mode": "modify"
  },
  {
   "path": "engine/lib/engine/locks.js",
   "mode": "create"
  },
  {
   "path": "engine/lib/engine/db.js",
   "mode": "modify"
  },
  {
   "path": "engine/lib/engine/integrate.js",
   "mode": "modify"
  },
  {
   "path": "engine/lib/engine/core.js",
   "mode": "modify"
  },
  {
   "path": "engine/lib/engine/cli.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/engine_locks.test.js",
   "mode": "create"
  },
  {
   "path": "engine/test/engine_core.test.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/engine_integrate.test.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/engine_schedule_core.test.js",
   "mode": "modify"
  },
  {
   "path": "engine/lib/engine/evidence.js",
   "mode": "create"
  },
  {
   "path": "engine/test/engine_evidence.test.js",
   "mode": "create"
  },
  {
   "path": "engine/lib/engine/strategy/spec_driven.js",
   "mode": "modify"
  },
  {
   "path": "engine/lib/engine/policy.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/engine_strategy.test.js",
   "mode": "modify"
  },
  {
   "path": "engine/lib/engine/steps.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/engine_pr_watch.test.js",
   "mode": "create"
  },
  {
   "path": "engine/lib/engine/lead.js",
   "mode": "modify"
  },
  {
   "path": "engine/lib/engine/feed.js",
   "mode": "modify"
  },
  {
   "path": "board/taskwin.py",
   "mode": "modify"
  },
  {
   "path": "engine/test/engine_stale_wait.test.js",
   "mode": "create"
  },
  {
   "path": "board/tests/test_taskwin_screens.py",
   "mode": "modify"
  }
 ],
 "reads": [
  "board/engine_lines.py",
  "board/paneclass.py",
  "board/planview.py",
  "board/taskwin_state.py",
  "board/tc_env.py",
  "docs/superpowers/engine.json",
  "docs/superpowers/specs/2026-11-25-engine-queue-fixes-design.md",
  "engine/lib/engine/paths.js",
  "engine/lib/engine/steps.js",
  "engine/package.json",
  "engine/test/engine_helpers.js",
  "tools/tests/all.zsh",
  "tools/tests/lib.zsh"
 ],
 "produces": [
  "<state>/test-logs/<run>/<job>.log (all.zsh)",
  "all.zsh --job",
  "engine/lib/engine/locks.js take/release/clearAll/expire/holderOf",
  "events lock_wait, lock_expired, flake, stale_wait",
  "<engine dir>/logs/<slug>-tests-<phase>-<ts>.log",
  "<engine dir>/<project>.stale.json",
  "engine.json keys test_rerun, pr_watch_timeout_min",
  "overview runs[].chain/bg/nokill"
 ],
 "consumes": [
  "$TC_STATE_DIR/watch/kills.jsonl (board/watch.py)",
  "$STATE/runs-<project>.jsonl (bin/tmux-ctl run_record)",
  "gh pr checks/view/merge, glab mr merge"
 ],
 "tests": [
  "board/tests/test_metrics_tasks.py",
  "board/tests/test_paneclass.py",
  "board/tests/test_taskwin_screens.py",
  "board/tests/test_watch_runs.py",
  "board/tests/test_watch_runs_fixes.py",
  "engine/test/engine_core.test.js",
  "engine/test/engine_evidence.test.js",
  "engine/test/engine_integrate.test.js",
  "engine/test/engine_locks.test.js",
  "engine/test/engine_pr_watch.test.js",
  "engine/test/engine_queue_report.test.js",
  "engine/test/engine_schedule_core.test.js",
  "engine/test/engine_stale_wait.test.js",
  "engine/test/engine_strategy.test.js",
  "tools/tests/all.zsh",
  "tools/tests/test_all_runner.zsh",
  "tools/tests/test_engine_start.zsh"
 ]
}
```

## Global Constraints

- **Base:** `main` a4778f8. If `main` moved, re-apply each diff's change by hand where `git apply` fails.
- **Order and files:** Tasks 1-6 touch disjoint files and may run in parallel. Tasks 7 → 8 → 9 → 10 share `engine/lib/engine/core.js` and `integrate.js` and run in that order; Task 8 also needs Task 2 (`all.zsh --job`). Task 11 runs last.
- **Tests:** per the repo `CLAUDE.md` Commands. Long suites run through `tmux-ctl run -t 900 tests "<cmd>; echo rc=\$?"`; never read a suite verdict through `| tail`. A plan-authored guard test names the mutation that makes it fail, in a comment next to it.
- **`bin/tmux-ctl` help** is printed by `sed -n '2,87p'` and pinned by suites: no task adds a usage line above line 87.
- **Commits:** conventional with scope; path-scoped (`git add <paths> && git commit -m … -- <paths>`), never `-A`; end the message with the attribution trailer your harness specifies.
- **Probes cited** (extras §9, run by the plan author on this machine):
  - P1 (tmux 3.8): a scratch server started with `AGENT_BOARD_LEAD=1` in its environment answers `show-environment -g AGENT_BOARD_LEAD` with `AGENT_BOARD_LEAD=1`; one started without it answers `unknown variable: AGENT_BOARD_LEAD`, rc 1. (The spec's "shows `-AGENT_BOARD_LEAD`" does not occur on 3.8; Task 1 asserts the `unknown variable` form.)
  - P2 (gh 2.102.0, `gh pr checks --help`): "When the `--json` flag is used, it includes a `bucket` field, which categorizes the `state` field into `pass`, `fail`, `pending`, `skipping`, or `cancel`"; "Additional exit codes: 8: Checks pending"; JSON FIELDS `bucket, completedAt, description, event, link, name, startedAt, state, workflow`. `gh pr view --json` has `mergeCommit`, `number`, `state`; `gh pr merge` has `-m, --merge`. glab 1.121.0 `mr merge`: `--auto-merge` (default true), `-y --yes`.
- **Interfaces fixed for Tasks 8-10** (Task 7 provides them): `integrate.run` and `integrate.runTests` return Promises; `locks.js` `take/release/clearAll/expire/holderOf` with lock names `suite` and `main`; `ctx.sleep()` and `ctx.now()` in the integrate context; `core.js` `integrateOnly(spec)`; events `lock_wait` and `lock_expired`.
- **Spec readings** (the plan author's, sent to the lead):
  - D10 needs integrate to stop blocking the tick (Task 7 constraints).
  - D11 `test_rerun` default applies only when the key is absent and `test` runs `tools/tests/all.zsh`; this repo's `engine.json` is not edited (policy hash).
  - D6 M3: the cap is matched over the collapsed chain above the run plus its subtree (`chain`), since the all.zsh command line sits above the collapsed run root.
  - D7: a bg run record whose agent is `claude` (the lead) counts as lead-typed: shown, never killed.
  - D14 "the board shows the row red": the tasks window's queue row (no web-board engine row exists).

**Lead rulings (2026-11-25, team-lead, on the plan author's readings):**
- Ruling R1: D10 needs integrate to stop blocking the tick; async integrate is the one frontier task (Task 7), `steps.js` crash-resume stays intact across ticks, and a kill-mid-suite restart test proves no double merge. Cost if wrong: if a blocking integrate were acceptable, Task 7 is more change than needed (one frontier task's spend and review); if async is right but crash-resume breaks, a restart could merge twice or never finish a spec, which the restart test guards.
- Ruling R2: D14's "row red with its age" goes in the tasks window's queue view (`board/taskwin.py`) through `<engine dir>/<project>.stale.json`, written atomically (tmp + rename), the entry removed once the wait is answered. Cost if wrong: the user looks for the red row on the web board and does not find it; the feed and lead-window lines still post, and moving the row to another view later reuses the same file.
- Ruling R3: D1's acceptance asserts tmux 3.8's `unknown variable: AGENT_BOARD_LEAD` with rc 1 (probe P1, cited in Task 1), not the spec's `-AGENT_BOARD_LEAD`. Cost if wrong: none for the fix itself (the variable is absent either way); only the check's wording would differ on another tmux version.
- Ruling R4: `engine done` runs no suite today (`cli.js cmdDone`), so D10's suite lock covers the engine's own pre-merge, post-merge and rerun runs only. Cost if wrong: a lead's `engine done` check that does run a suite could overlap an engine suite, as it can today.

**User decisions (already made):**
- D1-D10 approved 2026-11-25 17:41Z (Discord, option 1); D10 at 17:48Z.
- D11-D14 approved 22:29Z (Discord, options 1, 1, 2, 1, 1): rerun red jobs alone once; every `mr` spec merges when green, with no new enqueue flag; an ask carries its evidence; a stale wait is posted again.
- Queue order: this spec first, the desk spec right after (22:13Z, 22:17Z).

---

### Task 1: no AGENT_BOARD_LEAD in the engine; project session

**Goal:** `tmux-ctl engine start` runs node (preflight and engine window) with `env -u AGENT_BOARD_LEAD`, a server started through `tc_tmux new-session` never inherits `AGENT_BOARD_LEAD`, and an engine started from a `_web-*` browser view records the project session (`FEEDKEY`) as `TC_SESSION`.

**Decisions:** D1, D4

**Files:**
- Modify: `bin/tmux-ctl`
- Modify: `bin/_tc_bins.zsh`
- Test: `tools/tests/test_engine_start.zsh`

**Constraints:**
- **Probe P1** (extras §9, tmux 3.8, run by the plan author in a scratch `TMUX_TMPDIR`):
  `AGENT_BOARD_LEAD=1 tmux -L p1 -f /dev/null new-session -d -s a; tmux -L p1 show-environment -g AGENT_BOARD_LEAD` → `AGENT_BOARD_LEAD=1`;
  `( unset AGENT_BOARD_LEAD; tmux -L p2 -f /dev/null new-session -d -s a ); tmux -L p2 show-environment -g AGENT_BOARD_LEAD` → `unknown variable: AGENT_BOARD_LEAD`, `rc=1`.
  The same check through `tc_tmux new-session`: on main `lrc=0 lenv=[AGENT_BOARD_LEAD=1]`; with the `unset` `lrc=1 lenv=[unknown variable: AGENT_BOARD_LEAD]`. The spec's "shows `-AGENT_BOARD_LEAD`" does not occur on 3.8 (lead ruling R3).

**Acceptance Criteria:**
- [ ] With `AGENT_BOARD_LEAD=1` exported by the caller and set in the scratch server's global environment, the stub node prints `LEAD unset` for both the preflight and the `--here` run (2 of 2), and no `LEAD 1` line
- [ ] A scratch server started through `tc_tmux new-session` from a subshell with `AGENT_BOARD_LEAD=1` answers `show-environment -g AGENT_BOARD_LEAD` with `unknown variable: AGENT_BOARD_LEAD` and a nonzero exit (tmux 3.8; see Global Constraints, probe P1)
- [ ] Started with `TC_SESSION=_web-1` (a session grouped with `pj`), both node runs log `ENV TC_PROJECT=pj TC_SESSION=pj` and none logs `TC_SESSION=_web-1`
- [ ] Against main's `bin/` the new checks fail: `lead env … (0 of 2)`, `tc_tmux new-session …`, both `_web-1 view` checks (4 FAIL lines; run by the plan author)
- [ ] `bin/tmux-ctl`'s help header is unchanged: `sed -n '2,87p'` still prints the same usage block (no line added above line 87)

**Verify:** `zsh tools/tests/test_engine_start.zsh; echo rc=$?` → last two lines `ALL PASS` and `rc=0`

**Steps:**

- [ ] **Step 1: Apply the test half of the diff below** (the `tools/tests/test_engine_start.zsh` hunks only) and run `zsh tools/tests/test_engine_start.zsh; echo rc=$?`. Expected: `4 FAILED`, the failing checks being `lead env: preflight and engine both print LEAD unset (0 of 2)`, `tc_tmux new-session: … (got: AGENT_BOARD_LEAD=1)`, `_web-1 view: TC_SESSION=pj in the preflight and the engine`, `_web-1 view: never TC_SESSION=_web-1`.
- [ ] **Step 2: Apply the `bin/` hunks** (`git apply` of the whole diff from the worktree root works on base a4778f8; if `main` moved the context, make the same three edits by hand).

````diff
diff --git a/bin/_tc_bins.zsh b/bin/_tc_bins.zsh
index ad9ac97..5eed6a1 100644
--- a/bin/_tc_bins.zsh
+++ b/bin/_tc_bins.zsh
@@ -61,9 +61,10 @@ tc_bin() {
 # new-session is the call that can start the server, and a tmux server keeps the directory it started in for life. Once that
 # directory is removed (a merged worktree), tmux 3.8 starts every new pane there and ignores -c
 # (docs/superpowers/notes/2026-11-09-relay-gone-cwd.md). So new-session always runs from $HOME (/ if that fails); every
-# caller passes -c with an absolute path.
+# caller passes -c with an absolute path. A server takes the environment of the process that starts it: a lead's shell has
+# AGENT_BOARD_LEAD=1, which every pane of that server would inherit (the engine, teammates, tests), so it is unset here.
 tc_tmux() {
-  if [[ "$1" == new-session ]]; then ( builtin cd -q -- "$HOME" 2>/dev/null || builtin cd -q /; "${TC_TMUX_CMD[@]}" "$@" )
+  if [[ "$1" == new-session ]]; then ( builtin cd -q -- "$HOME" 2>/dev/null || builtin cd -q /; unset AGENT_BOARD_LEAD; "${TC_TMUX_CMD[@]}" "$@" )
   else "${TC_TMUX_CMD[@]}" "$@"; fi
 }
 tc_tmux_args_str() { print -r -- "${(j: :)${(q)TC_TMUX_ARGS[@]}}" }
diff --git a/bin/tmux-ctl b/bin/tmux-ctl
index 79daa6d..c1e6213 100755
--- a/bin/tmux-ctl
+++ b/bin/tmux-ctl
@@ -827,10 +827,13 @@ Write a longer brief inline, pass it as --brief FILE, or use --force to send thi
         BG="$FEEDKEY-bg"
       elif [[ -n "$(t show-options -qv -t "=$SESSION:" @tc_bg 2>/dev/null)" ]]; then
         SESSION="${SESSION%-bg}"; MAIN="$SESSION"   # called from a window of <project>-bg: the engine's session is the project's main one
+      elif [[ "$SESSION" == _web-* ]]; then
+        SESSION="$FEEDKEY"; MAIN="$SESSION"   # called from a browser view (a grouped _web-N session): the engine records the project's session
       fi
       [[ "$TC_ENGINE" == 0 ]] && die "engine start: TC_ENGINE=0"
       enode="${commands[node]}"; eis="${0:A:h:h}/engine/bin/engine.js"
-      eout="$(TC_PROJECT="$FEEDKEY" TC_SESSION="$SESSION" "$enode" "$eis" start --preflight "${eargs[@]}" 2>&1)"; erc=$?
+      # env -u: the engine and every job it spawns run without the lead's AGENT_BOARD_LEAD, whatever this pane or the server has
+      eout="$(TC_PROJECT="$FEEDKEY" TC_SESSION="$SESSION" env -u AGENT_BOARD_LEAD "$enode" "$eis" start --preflight "${eargs[@]}" 2>&1)"; erc=$?
       if (( erc != 0 )); then [[ -n "$eout" ]] && print -u2 -r -- "$eout"; exit $erc; fi
       if t list-windows -t "=$BG:" -F '#{window_name}' 2>/dev/null | grep -qx engine; then
         print -u2 "tmux-ctl: engine start: window engine already exists in $BG"; exit 4
@@ -840,7 +843,7 @@ Write a longer brief inline, pass it as --brief FILE, or use --force to send thi
       eenv=(TC_PROJECT="$FEEDKEY" TC_SESSION="$SESSION")
       [[ -n "$TC_ENGINE_DIR" ]] && eenv+=(TC_ENGINE_DIR="$TC_ENGINE_DIR")
       [[ -n "$TC_STATE" ]] && eenv+=(TC_STATE="$TC_STATE")
-      ecmd=("$enode" "$eis" start --here "${eargs[@]}")
+      ecmd=(env -u AGENT_BOARD_LEAD "$enode" "$eis" start --here "${eargs[@]}")
       eroot="$(git rev-parse --show-toplevel 2>/dev/null)" || eroot="$PWD"
       elog="$edir/$FEEDKEY.log"
       # sh syntax (the window's shell is the user's): the group's own `echo` records node's status, so tee cannot hide it
diff --git a/tools/tests/test_engine_start.zsh b/tools/tests/test_engine_start.zsh
index 02d1920..e0fadb6 100755
--- a/tools/tests/test_engine_start.zsh
+++ b/tools/tests/test_engine_start.zsh
@@ -15,6 +15,7 @@ cat > "$work/bin/node" <<STUB
 echo "ARGV \$*" >> "$nodelog"
 for a in "\$@"; do echo "ARG [\$a]" >> "$nodelog"; done
 echo "ENV TC_PROJECT=\$TC_PROJECT TC_SESSION=\$TC_SESSION TC_ENGINE_DIR=\$TC_ENGINE_DIR" >> "$nodelog"
+echo "LEAD \${AGENT_BOARD_LEAD-unset}" >> "$nodelog"
 case "\$*" in
   *--preflight*) rc=\$(cat "$work/pre_rc" 2>/dev/null || echo 0); [ "\$rc" = 0 ] || echo "nothing to do: stub reason"; exit "\$rc" ;;
   *) [ -f "$work/die_now" ] && { echo "engine died: stub"; exit 3; }; echo "engine output line"; sleep 30 ;;
@@ -113,6 +114,38 @@ tt_wait 5 log_has "ENV TC_PROJECT=tt TC_SESSION=tt "
 check "from a -bg pane: TC_PROJECT=tt, TC_SESSION=tt (not tt-bg)" log_has "ENV TC_PROJECT=tt TC_SESSION=tt "
 check "from a -bg pane: never TC_SESSION=tt-bg" test -z "$(grep 'TC_SESSION=tt-bg' "$nodelog")"
 
+# AGENT_BOARD_LEAD=1 in the caller's environment and in the server's global environment: neither node sees it
+tt kill-window -t '=tt-bg:engine'
+: > "$nodelog"
+tt set-environment -g AGENT_BOARD_LEAD 1
+( cd "$repo" && AGENT_BOARD_LEAD=1 "$ctl" engine start ) >/dev/null 2>&1; rc=$?
+tt_wait 5 test "$(grep -c '^LEAD ' "$nodelog")" -ge 2
+tt set-environment -g -u AGENT_BOARD_LEAD
+check "lead env: returns 0" test $rc -eq 0
+# mutation: drop env -u AGENT_BOARD_LEAD from the preflight (or from ecmd) → a LEAD 1 line
+check "lead env: preflight and engine both print LEAD unset ($(grep -c '^LEAD unset$' "$nodelog") of 2)" test "$(grep -c '^LEAD unset$' "$nodelog")" -eq 2 -a "$(grep -c '^LEAD 1$' "$nodelog")" -eq 0
+
+# a server started through tc_tmux new-session from a shell with AGENT_BOARD_LEAD=1 never gets it
+lsock="tcl$$"
+( export AGENT_BOARD_LEAD=1 TMUX_DASH_TMUX_ARGS="-L $lsock -f /dev/null"; unset TMUX; source "$R/bin/_tc_bins.zsh"; tc_tmux new-session -d -s lt -x 80 -y 20 )
+lenv="$("$TT_BIN" -L "$lsock" show-environment -g AGENT_BOARD_LEAD 2>&1)"; lrc=$?
+"$TT_BIN" -L "$lsock" kill-server 2>/dev/null
+# tmux 3.8 answers `unknown variable: AGENT_BOARD_LEAD` (rc 1) for a server started without it, `AGENT_BOARD_LEAD=1` with it
+# mutation: drop the unset in tc_tmux → AGENT_BOARD_LEAD=1, rc 0
+check "tc_tmux new-session: the new server's global env has no AGENT_BOARD_LEAD (got: $lenv)" test $lrc -ne 0 -a -z "$(grep -x 'AGENT_BOARD_LEAD=1' <<< "$lenv")"
+
+# started from a browser view (grouped session _web-1 of pj): the engine records pj, never _web-1
+tt kill-window -t '=pj-bg:engine' 2>/dev/null
+tt new-session -d -t pj -s _web-1
+: > "$nodelog"
+( cd "$repo" && env -u AGENT_BOARD_LEAD TC_SESSION=_web-1 "$ctl" engine start ) >/dev/null 2>&1; rc=$?
+tt_wait 5 test "$(grep -c 'ENV TC_PROJECT=pj TC_SESSION=pj ' "$nodelog")" -ge 2
+check "_web-1 view: returns 0" test $rc -eq 0
+# mutation: drop the _web-* branch → TC_SESSION=_web-1 in both lines
+check "_web-1 view: TC_SESSION=pj in the preflight and the engine" test "$(grep -c 'ENV TC_PROJECT=pj TC_SESSION=pj ' "$nodelog")" -eq 2
+check "_web-1 view: never TC_SESSION=_web-1" test -z "$(grep 'TC_SESSION=_web-1' "$nodelog")"
+tt kill-session -t '=_web-1'
+
 # an engine that dies at once: no "started", rc 1, the log's last lines shown, "engine exited rc=" in the log
 tt kill-window -t '=tt-bg:engine'
 : > "$work/eng/tt.log"; touch "$work/die_now"
````

- [ ] **Step 3: Run the Verify command.** Expected: `ALL PASS`, `rc=0`. Each new check names its mutation in a comment; the RED run of Step 1 is that mutation for all of them.
- [ ] **Step 4: Commit** `git add bin/tmux-ctl bin/_tc_bins.zsh tools/tests/test_engine_start.zsh && git commit -m "fix(tmux-ctl): engine runs without AGENT_BOARD_LEAD and records the project session" -- bin/tmux-ctl bin/_tc_bins.zsh tools/tests/test_engine_start.zsh`; end the message with the attribution trailer your harness specifies.

```json:metadata
{"files": ["bin/tmux-ctl", "bin/_tc_bins.zsh", "tools/tests/test_engine_start.zsh"], "verifyCommand": "zsh tools/tests/test_engine_start.zsh; echo rc=$?", "acceptanceCriteria": ["With `AGENT_BOARD_LEAD=1` exported by the caller and set in the scratch server's global environment, the stub node prints `LEAD unset` for both the preflight and the `--here` run (2 of 2), and no `LEAD 1` line", "A scratch server started through `tc_tmux new-session` from a subshell with `AGENT_BOARD_LEAD=1` answers `show-environment -g AGENT_BOARD_LEAD` with `unknown variable: AGENT_BOARD_LEAD` and a nonzero exit (tmux 3.8; see Global Constraints, probe P1)", "Started with `TC_SESSION=_web-1` (a session grouped with `pj`), both node runs log `ENV TC_PROJECT=pj TC_SESSION=pj` and none logs `TC_SESSION=_web-1`", "Against main's `bin/` the new checks fail: `lead env … (0 of 2)`, `tc_tmux new-session …`, both `_web-1 view` checks (4 FAIL lines; run by the plan author)", "`bin/tmux-ctl`'s help header is unchanged: `sed -n '2,87p'` still prints the same usage block (no line added above line 87)"], "modelTier": "mechanical"}
```

### Task 2: all.zsh keeps failed logs; --job <name>

**Goal:** `all.zsh` copies each failed job's full log to `${TC_STATE:-${TMPDIR:-/tmp}/tmux-ctl-$UID}/test-logs/<run ts>-<pid>/<job>.log` and ends that job's `FAIL` line with the path (also on the interrupt path), prunes kept runs older than 7 days at start, and gains `--job <name>` (repeatable): only the named jobs, serially, nothing beside them, unknown name exits 2, no timings rewrite, history `full: false`.

**Decisions:** D3, D11 (all.zsh part)

**Files:**
- Modify: `tools/tests/all.zsh`
- Test: `tools/tests/test_all_runner.zsh`

**Acceptance Criteria:**
- [ ] A failing stub job of 41 lines: its `FAIL zsh/test_bad.zsh (<s>s) <path>` line names a file under `$TC_STATE/test-logs/` holding the whole log (`noise 1` and `LAST-LINE`, more than 30 lines); the 30-line tail is still printed
- [ ] Exactly 1 kept log for a 13-job run with 1 failure (the check prints the count)
- [ ] A kept run dir with mtime 2020-01-01 is removed by the next run; a fresh one stays
- [ ] `--job zsh/test_z1.zsh` runs only that stub (`ALL PASS 1 jobs`); `--job board/test_slow --job=zsh/test_z2.zsh -j 8` runs both in the order given, never 2 at once; `--job zsh/nope.zsh` exits 2 with `unknown job 'zsh/nope.zsh'` and starts nothing; a `--job` run leaves the timings file untouched
- [ ] Against main's `all.zsh` (`TC_ALL_RUNNER=<main copy>`) 9 of the new checks fail (run by the plan author)

**Verify:** `zsh tools/tests/test_all_runner.zsh; echo rc=$?` → last two lines `ALL PASS` and `rc=0`

**Steps:**

- [ ] **Step 1: Apply the `tools/tests/test_all_runner.zsh` hunks** of the diff below and run `TC_ALL_RUNNER=$PWD/tools/tests/all.zsh zsh tools/tests/test_all_runner.zsh; echo rc=$?` (still main's runner). Expected: `9 FAILED` (the FAIL-line format, the three `kept log` checks, the prune check, and four `--job` checks).
- [ ] **Step 2: Apply the `tools/tests/all.zsh` hunks.**

````diff
diff --git a/tools/tests/all.zsh b/tools/tests/all.zsh
index e847250..c9f2a42 100644
--- a/tools/tests/all.zsh
+++ b/tools/tests/all.zsh
@@ -1,8 +1,10 @@
 #!/usr/bin/env zsh
 # all.zsh — run every test suite of the repo in parallel and print one verdict line.
-#   zsh tools/tests/all.zsh [--suite board|zsh|tools|skills|statusline|hooks|engine]… [--serial] [-j N] [--list]
+#   zsh tools/tests/all.zsh [--suite board|zsh|tools|skills|statusline|hooks|engine]… [--job <name>]… [--serial] [-j N] [--list]
 # One job per test file (board, zsh, tools, hooks), one for engine/ (node), or per suite dir (3 docs skills, statusline).
 # A file whose first 5 lines contain "# serial" runs alone after the parallel phase. Timings: <TC_STATE>/test-timings.tsv.
+# --job <name> (repeatable, names as --list prints them): only those jobs, one at a time, nothing beside them; an unknown name exits 2.
+# A failed job's full log is kept at <TC_STATE>/test-logs/<run>/<job>.log (its FAIL line ends with the path); runs older than 7 days are pruned.
 # Exit: 0 all pass, 1 any failure, 4 all pass but over TC_TEST_BUDGET seconds (default 300).
 emulate -L zsh
 zmodload zsh/datetime zsh/mathfunc
@@ -10,17 +12,20 @@ root="${TC_TEST_ROOT:-${0:A:h:h:h}}"
 tfile="${TC_STATE:-${TMPDIR:-/tmp}/tmux-ctl-$UID}/test-timings.tsv"   # resolved now: jobs get their own TC_STATE
 hfile="${TC_STATE:-$HOME/.local/state/agent-board}/tests/history.jsonl"   # test history, resolved now like tfile
 budget="${TC_TEST_BUDGET:-300}"
+logroot="${TC_STATE:-${${TMPDIR:-/tmp}%/}/tmux-ctl-$UID}/test-logs"   # failed jobs' full logs, one dir per run, resolved now like tfile
 
-suites=(); serial=0; jn=; list=0
+suites=(); jobs_want=(); serial=0; jn=; list=0
 while (( $# )); do
   case $1 in
     --suite)   [[ -n $2 ]] || { print -u2 "all.zsh: --suite needs a value"; exit 2 }; suites+=("$2"); shift 2 ;;
     --suite=*) suites+=("${1#--suite=}"); shift ;;
+    --job)     [[ -n $2 ]] || { print -u2 "all.zsh: --job needs a job name (all.zsh --list names them)"; exit 2 }; jobs_want+=("$2"); shift 2 ;;
+    --job=*)   jobs_want+=("${1#--job=}"); shift ;;
     --serial)  serial=1; shift ;;
     -j)        [[ -n $2 ]] || { print -u2 "all.zsh: -j needs a positive number"; exit 2 }; jn="$2"; shift 2 ;;
     -j*)       jn="${1#-j}"; shift ;;
     --list)    list=1; shift ;;
-    *) print -u2 "usage: all.zsh [--suite board|zsh|tools|skills|statusline|hooks|engine]… [--serial] [-j N] [--list]"; exit 2 ;;
+    *) print -u2 "usage: all.zsh [--suite board|zsh|tools|skills|statusline|hooks|engine]… [--job <name>]… [--serial] [-j N] [--list]"; exit 2 ;;
   esac
 done
 [[ -z $jn || $jn == <1-> ]] || { print -u2 "all.zsh: -j needs a positive number, got '$jn'"; exit 2 }
@@ -43,6 +48,16 @@ if want statusline && [[ -d claude/statusline/tests ]]; then add statusline "pyt
 if want hooks;  then for f in claude/hooks/tests/test-*.sh(N); do add "hooks/${f:t}" "bash $f" $f; done; fi
 if want engine && [[ -f engine/package.json ]]; then add engine "cd engine && node --test test/*.test.js"; fi
 n=${#J_name}
+if (( ${#jobs_want} )); then   # --job: only the named jobs, in the order given, serially and alone (the engine reruns a red job by itself)
+  keep=()
+  for w in $jobs_want; do
+    k=${J_name[(Ie)$w]}
+    (( k )) || { print -u2 "all.zsh: unknown job '$w' (all.zsh --list names them)"; exit 2 }
+    (( ${keep[(Ie)$k]} )) || keep+=$k
+  done
+  kn=(); kc=(); ks=(); for k in $keep; do kn+=("$J_name[$k]"); kc+=("$J_cmd[$k]"); ks+=0; done
+  J_name=("${kn[@]}"); J_cmd=("${kc[@]}"); J_ser=("${ks[@]}"); n=${#J_name}; serial=1
+fi
 
 if (( list )); then
   for (( i=1; i<=n; i++ )); do print -r -- "$J_name[$i]"$'\t'"$J_cmd[$i]"; done
@@ -67,6 +82,9 @@ else
   order=(${${(f)"$(print -rl -- $lines | LC_ALL=C sort -t$'\t' -k1,1gr -k2,2n)"}##*$'\t'})
 fi
 
+# kept logs of runs older than 7 days go first; this run's own go under $logroot/$runts
+[[ -d $logroot ]] && find "$logroot" -mindepth 1 -maxdepth 1 -type d -mtime +7 -exec rm -rf {} + 2>/dev/null
+runts="$(strftime %Y%m%dT%H%M%S $EPOCHSECONDS)-$$"
 rundir="$(mktemp -d "${TMPDIR:-/tmp}/tc-all.XXXXXX")"; rundir="${rundir:A}"
 # scratch tmux servers: tmux ignores TMPDIR (it uses TMUX_TMPDIR), and a socket path is limited to 104 bytes, so each job gets
 # its own TMUX_TMPDIR under one short per-run root; an interrupt sweeps the servers under it, a normal end removes it
@@ -136,7 +154,19 @@ killjobs() {
   done
   rm -rf "$sockroot"
 }
-trap 'killjobs; print -u2 "all.zsh: interrupted, run dir $rundir"; exit 130' INT TERM
+keep_log() {   # keep_log <index>: copy the job's full log to $logroot/$runts/<job>.log and print that path (nothing on failure)
+  local dst="$logroot/$runts/$J_name[$1].log"
+  mkdir -p "${dst:h}" 2>/dev/null && cp "$rundir/$J_name[$1].log" "$dst" 2>/dev/null && print -r -- "$dst"
+}
+keep_failed() {   # the interrupt path: keep the log of every job that already finished red
+  local k rc s
+  for (( k=1; k<=n; k++ )); do
+    [[ -r "$rundir/$J_name[$k].res" ]] || continue
+    read -r rc s < "$rundir/$J_name[$k].res"; [[ $rc != 0 ]] && keep_log $k >/dev/null
+  done
+  return 0
+}
+trap 'keep_failed; killjobs; print -u2 "all.zsh: interrupted, run dir $rundir"; exit 130' INT TERM
 
 for i in $order; do
   while (( ${#running} >= jn )); do sleep 0.05; reap; done
@@ -159,7 +189,8 @@ for (( i=1; i<=n; i++ )); do
   rows+=("$secs"$'\t'"$J_name[$i]")
   if [[ $rc != 0 ]]; then
     failed+=$i
-    print -r -- "FAIL $J_name[$i] ($(( int(secs) ))s)"
+    kept="$(keep_log $i)"
+    print -r -- "FAIL $J_name[$i] ($(( int(secs) ))s)${kept:+ $kept}"
     tail -30 "$rundir/$J_name[$i].log"
   fi
 done
@@ -169,7 +200,7 @@ print "tests: $(cat $logs 2>/dev/null | awk '/^Ran [0-9]+ tests? in /{n+=$2} /^(
 print "slowest:"
 for r in ${(f)"$(print -rl -- $rows | LC_ALL=C sort -t$'\t' -k1,1gr | head -5)"}; do print -r -- "  ${r#*$'\t'} $(( int(${r%%$'\t'*}) ))s"; done
 
-if (( ${#suites} == 0 )); then   # full run: rewrite the timings
+if (( ${#suites} == 0 && ${#jobs_want} == 0 )); then   # full run: rewrite the timings
   mkdir -p "${tfile:h}" && { for r in $rows; do print -r -- "${r#*$'\t'}"$'\t'"${r%%$'\t'*}"; done > "$tfile.tmp" && mv "$tfile.tmp" "$tfile" }
 fi
 
@@ -178,7 +209,7 @@ write_history() {
   local hd hdirty=0 hfull=1 hrows=
   hd="$(git -C "$root" rev-parse HEAD 2>/dev/null)"
   [[ -n "$(git -C "$root" status --porcelain --untracked-files=no 2>/dev/null)" ]] && hdirty=1
-  (( ${#suites} )) && hfull=0
+  (( ${#suites} || ${#jobs_want} )) && hfull=0
   for (( i=1; i<=n; i++ )); do read -r rc secs < "$rundir/$J_name[$i].res"; hrows+="$J_name[$i]"$'\t'"$rc"$'\t'"$secs"$'\n'; done
   print -rn -- "$hrows" | python3 -I -c '
 import fcntl, json, os, sys
diff --git a/tools/tests/test_all_runner.zsh b/tools/tests/test_all_runner.zsh
index 4d2e1be..26c28b2 100644
--- a/tools/tests/test_all_runner.zsh
+++ b/tools/tests/test_all_runner.zsh
@@ -198,13 +198,21 @@ rm -rf $SCR/tc-all.*(N)
 # --- failure
 FROOT="$SCR/froot"; mkroot $FROOT; stub $FROOT tools/tests/test_bad.zsh 0.1 1
 ROOT_SAVE=$ROOT; ROOT=$FROOT
+rm -rf $SCR/st/test-logs
 run zsh $ALL -j 4
 ROOT=$ROOT_SAVE
 # mutation: exit 0 on failure, or list no names → fails
 check "fail: verdict FAIL 1/13: zsh/test_bad.zsh" grep -q '^FAIL 1/13: zsh/test_bad.zsh$' <<<"$out"
 check "fail: verdict is the last line" [ "$(tail -1 <<<"$out" | cut -c1-4)" = FAIL ]
 check "fail: exit 1" [ $rc -eq 1 ]
-check "fail: FAIL <job> (<s>s) line" grep -Eq '^FAIL zsh/test_bad.zsh \([0-9]+s\)$' <<<"$out"
+check "fail: FAIL <job> (<s>s) <kept log> line" grep -Eq "^FAIL zsh/test_bad.zsh \\([0-9]+s\\) $SCR/st/test-logs/[0-9T]+-[0-9]+/zsh/test_bad.zsh.log\$" <<<"$out"
+# --- D3: the failed job's full log survives at the path its FAIL line names; a passing job keeps none
+kp=$(sed -n 's/^FAIL zsh\/test_bad.zsh ([0-9]*s) //p' <<<"$out")
+# mutation: drop the keep_log call → no path on the FAIL line and no file, these fail
+check "kept log: the FAIL line names a file under \$TC_STATE/test-logs" [ -n "$kp" -a "${kp#$SCR/st/test-logs/}" != "$kp" -a -f "$kp" ]
+check "kept log: the whole log, longer than 30 lines (noise 1 and LAST-LINE)" [ -n "$(grep -x 'noise 1' "$kp" 2>/dev/null)" -a "$(grep -cx LAST-LINE "$kp" 2>/dev/null)" = 1 -a "$(wc -l < "$kp" | tr -d ' ')" -gt 30 ]
+nk=$(find $SCR/st/test-logs -name '*.log' | wc -l | tr -d ' ')
+check "kept log: one log kept for 13 jobs, none for the 12 passing ones (found $nk)" [ "$nk" = 1 ]
 # mutation: print the whole log, or none → LAST-LINE missing / "noise 1" present
 check "fail: failed log tail printed (last line present)" grep -q '^LAST-LINE$' <<<"$out"
 check "fail: only the last 30 lines (noise 1 absent, noise 12 present)" [ -n "$(grep -x 'noise 12' <<<"$out")" -a -z "$(grep -x 'noise 11' <<<"$out")" ]
@@ -213,6 +221,33 @@ dk=$(sed -n 's/^run dir kept: //p' <<<"$out")
 check "fail: run dir kept and its path printed" [ -n "$dk" -a -d "$dk" -a -f "$dk/zsh/test_bad.zsh.log" ]
 rm -rf $SCR/tc-all.*(N)
 
+# --- D3: kept runs older than 7 days are pruned when a run starts
+mkdir -p $SCR/st/test-logs/old-run $SCR/st/test-logs/new-run; touch -t 202001010000 $SCR/st/test-logs/old-run
+run zsh $ALL --suite hooks
+# mutation: drop the find … -mtime +7 prune → old-run stays
+check "kept log: a run dir older than 7 days is pruned, a fresh one stays" [ ! -e $SCR/st/test-logs/old-run -a -d $SCR/st/test-logs/new-run ]
+rm -rf $SCR/tc-all.*(N)
+
+# --- D11: --job runs only the named jobs, serially; an unknown name exits 2; no timings rewrite
+run zsh $ALL --job zsh/test_z1.zsh
+# mutation: ignore --job → every stub starts
+check "--job: only that job ran" [ "$(slog)" = "test_z1.zsh " ]
+check "--job: verdict ALL PASS 1 jobs" grep -q '^ALL PASS 1 jobs' <<<"$out"
+run zsh $ALL --job board/test_slow --job=zsh/test_z2.zsh -j 8
+maxc=$(awk '$1=="S"{r++; if(r>m)m=r} $1=="E"{r--} END{print m+0}' "$STUB_LOG")
+# mutation: keep -j for --job runs (drop serial=1) → both start together, max 2
+check "--job twice: both ran, in the order given" [ "$(slog)" = "test_slow.py test_z2.zsh " ]
+check "--job twice: one at a time" [ "$maxc" -eq 1 ]
+run zsh $ALL --job zsh/nope.zsh
+# mutation: skip an unknown name instead of exiting → rc 0 (no jobs) or 2 for the wrong reason; the message check fails
+unk() { [ $rc -eq 2 -a ! -s "$STUB_LOG" ] && grep -q "unknown job 'zsh/nope.zsh'" <<<"$out" }
+check "--job unknown: exit 2, nothing ran, the name is in the message" unk
+printf 'bogus\t99\n' > $SCR/st/test-timings.tsv; cp $SCR/st/test-timings.tsv $SCR/st/before
+run zsh $ALL --job zsh/test_z1.zsh
+# mutation: rewrite the timings after a --job run → file differs
+check "--job: timings not rewritten" cmp -s $SCR/st/test-timings.tsv $SCR/st/before
+rm -rf $SCR/tc-all.*(N)
+
 # --- M2: a non-numeric -j is a usage error
 run zsh $ALL -j abc
 # mutation: ignore a bad -j (fall back to the cpu count) → rc 0 and the jobs run
````

- [ ] **Step 3: Run the Verify command.** Expected `ALL PASS`, `rc=0` (about a minute; run it through `tmux-ctl run -t 600 tests "…"` if the Bash tool would time out).
- [ ] **Step 4: Commit** `git add tools/tests/all.zsh tools/tests/test_all_runner.zsh && git commit -m "feat(tests): all.zsh keeps failed job logs and runs single jobs with --job" -- tools/tests/all.zsh tools/tests/test_all_runner.zsh`; end the message with the attribution trailer your harness specifies.

```json:metadata
{"files": ["tools/tests/all.zsh", "tools/tests/test_all_runner.zsh"], "verifyCommand": "zsh tools/tests/test_all_runner.zsh; echo rc=$?", "acceptanceCriteria": ["A failing stub job of 41 lines: its `FAIL zsh/test_bad.zsh (<s>s) <path>` line names a file under `$TC_STATE/test-logs/` holding the whole log (`noise 1` and `LAST-LINE`, more than 30 lines); the 30-line tail is still printed", "Exactly 1 kept log for a 13-job run with 1 failure (the check prints the count)", "A kept run dir with mtime 2020-01-01 is removed by the next run; a fresh one stays", "`--job zsh/test_z1.zsh` runs only that stub (`ALL PASS 1 jobs`); `--job board/test_slow --job=zsh/test_z2.zsh -j 8` runs both in the order given, never 2 at once; `--job zsh/nope.zsh` exits 2 with `unknown job 'zsh/nope.zsh'` and starts nothing; a `--job` run leaves the timings file untouched", "Against main's `all.zsh` (`TC_ALL_RUNNER=<main copy>`) 9 of the new checks fail (run by the plan author)"], "modelTier": "mechanical"}
```

### Task 3: morning report Seen section and flaky lines

**Goal:** The engine's morning report gains `## Seen` before `## Sleep`, listing this project's run-watch kills from `<state dir>/watch/kills.jsonl` at or after the queue's first `spec_added` (or `none`, plus `(<n> unreadable lines)`), and each `flake` event shows as `- flaky: <jobs>` under its spec.

**Decisions:** D5, D11 (report line)

**Files:**
- Modify: `engine/lib/engine/queue_report.js`
- Test: `engine/test/engine_queue_report.test.js`

**Acceptance Criteria:**
- [ ] Fixture kills: one line before the queue start, one after, one of another project, one bad line: Seen is exactly `2026-01-02T00:10:00Z demo ✦ impl-3: killed zsh tools/tests/all.zsh after 28 min (cap 27 min)` and `(1 unreadable lines)`
- [ ] No file (`kills: null`) and no output key both render `none`
- [ ] `write` reads `$TC_STATE/watch/kills.jsonl` (state dir rule of `board/tc_env.state_dir()`): a committed report holds the kill line
- [ ] A `flake` event `{jobs: ["engine", "zsh/test_x.zsh"]}` renders `- flaky: engine, zsh/test_x.zsh` inside its spec's section
- [ ] The two heading-order tests now expect `## Specs, ## Awaiting you, ## Metrics, ## Seen, ## Sleep, ## Improve`
- [ ] Against main's `queue_report.js` 5 tests fail (the 2 heading tests and the 3 new ones; run by the plan author)

**Verify:** `cd engine && node --test test/engine_queue_report.test.js` → `# fail 0` (21 tests)

**Steps:**

- [ ] **Step 1: Apply the test hunks** (`engine/test/engine_queue_report.test.js`) and run the Verify command. Expected: `# fail 5`.
- [ ] **Step 2: Apply the `queue_report.js` hunks.**

````diff
diff --git a/engine/lib/engine/queue_report.js b/engine/lib/engine/queue_report.js
index f354052..42807e3 100644
--- a/engine/lib/engine/queue_report.js
+++ b/engine/lib/engine/queue_report.js
@@ -2,7 +2,8 @@
 // The queue's morning report (spec sections 7 and 11): `render` is the text, a pure function of the database and the
 // outputs of the outside reads; `write` is the engine's report hook (core.start({report})). Every outside
 // call is a `steps.run` row of a never-park kind, so a failing read or notice leaves a note, never a parked queue. The
-// hook is idempotent: run twice it gives one file and one commit.
+// run watch's kills.jsonl (<state dir>/watch/kills.jsonl, board/tc_env.state_dir()'s rule) is one more output: a missing
+// or unreadable file is "none". The hook is idempotent: run twice it gives one file and one commit.
 const fs = require("node:fs");
 const path = require("node:path");
 const cp = require("node:child_process");
@@ -70,6 +71,31 @@ function improveLines(db) {
   return out;
 }
 
+// The run watch's kill log: $TC_STATE, else ${TMPDIR:-/tmp}/tmux-ctl-<uid> (board/tc_env.state_dir()), then watch/kills.jsonl.
+function killsPath(env) {
+  const base = env.TC_STATE || `${String(env.TMPDIR || "/tmp").replace(/\/+$/, "")}/tmux-ctl-${process.getuid()}`;
+  return path.join(base, "watch", "kills.jsonl");
+}
+
+// The Seen section: this project's kills from the queue's first spec_added on, one line each; `raw` is the file's lines
+// (null: no file). A line that is not a kill record is skipped and counted.
+function seenLines(raw, project, since) {
+  if (!Array.isArray(raw)) return ["none"];
+  const out = [];
+  let bad = 0;
+  for (const l of raw) {
+    if (!String(l).trim()) continue;
+    let k;
+    try { k = JSON.parse(l); } catch (_) { bad++; continue; }
+    if (!k || typeof k !== "object" || typeof k.at !== "string" || Number.isNaN(Date.parse(k.at))) { bad++; continue; }
+    if (k.project !== project || since === null || Date.parse(k.at) / 1000 < Math.floor(since)) continue;
+    out.push(`${k.at} ${k.project} ${k.window}: killed ${k.cmd} after ${Math.floor(Number(k.elapsed_s) / 60)} min (cap ${Math.floor(Number(k.cap_s) / 60)} min)`);
+  }
+  if (!out.length) out.push("none");
+  if (bad) out.push(`(${bad} unreadable lines)`);
+  return out;
+}
+
 // ---- render ----------------------------------------------------------------------------------------------------
 
 function render({ db, project, outputs = {}, now }) {
@@ -81,6 +107,7 @@ function render({ db, project, outputs = {}, now }) {
     out.push(`### ${s.id}`, "", `- Outcome: ${s.outcome || s.state}`, `- Runner: ${s.runner}`, `- Branch: ${s.branch || "-"}`);
     const merged = evs(s.id, "integrated").filter((e) => e.d.merge).pop();
     if (merged) out.push(`- Merge commit: ${merged.d.merge}`);
+    for (const f of evs(s.id, "flake")) out.push(`- flaky: ${(f.d.jobs || []).join(", ")}`);
     const mr = /^mr (\S+)/.exec(String(s.outcome || ""));
     if (mr) out.push(`- MR: ${mr[1]}`);
     if (s.runner !== "lead") {
@@ -120,6 +147,7 @@ function render({ db, project, outputs = {}, now }) {
     out.push("");
   }
   out.push(o.statusErr ? `(not available: ${o.statusErr})` : (String(o.status || "").split("\n").find((l) => l.startsWith("PCEE:")) || firstLine(o.status) || "(no status)"), "");
+  out.push("## Seen", "", ...seenLines(o.kills, project, q.first ? q.first.ts : null), "");
   out.push("## Sleep", "");
   if (o.sleepsErr) out.push(`(not available: ${o.sleepsErr})`);
   else if (!(o.sleeps || []).length) out.push("none");
@@ -179,6 +207,7 @@ function write(ctx) {
   o.status = st.out; o.statusErr = st.err;
   const sl = call(ctx, q, "registry_report", `awake_sleeps:${seq}`, ["awake", "sleeps", q.first ? isoOf(q.first.ts) : isoOf(typeof ctx.now === "function" ? ctx.now() : Date.now() / 1000)]);
   o.sleeps = (sl.out || "").split("\n").map((l) => l.trimEnd()).filter(Boolean); o.sleepsErr = sl.err;
+  try { o.kills = fs.readFileSync(killsPath(envOf(ctx)), "utf8").split("\n"); } catch (_) { o.kills = null; }
 
   const rel = reportName(ctx, q);
   const abs = path.resolve(ctx.repo, rel);
@@ -226,4 +255,4 @@ function write(ctx) {
   return rel;
 }
 
-module.exports = { render, write, reportPath, reportName, queueOf };
+module.exports = { render, write, reportPath, reportName, queueOf, killsPath, seenLines };
diff --git a/engine/test/engine_queue_report.test.js b/engine/test/engine_queue_report.test.js
index 3269afc..aac2871 100644
--- a/engine/test/engine_queue_report.test.js
+++ b/engine/test/engine_queue_report.test.js
@@ -102,7 +102,7 @@ test("render: the headings, in order, the first three lines, the marker; two spe
   const rel = h.of("queue_finished")[0].detail.report;
   assert.equal(rel, "docs/superpowers/reports/2026-01-01-queue.md", "named for the start date, though it ended on 2026-01-02");
   const md = fs.readFileSync(path.join(h.wt, rel), "utf8");
-  assert.deepEqual(H2(md), ["## Specs", "## Awaiting you", "## Metrics", "## Sleep", "## Improve"]);
+  assert.deepEqual(H2(md), ["## Specs", "## Awaiting you", "## Metrics", "## Seen", "## Sleep", "## Improve"]);
   assert.deepEqual(md.split("\n").slice(0, 3), ["# Queue report 2026-01-01", "", "Written by the engine (demo)."]);
   assert.equal(md.trimEnd().split("\n").pop(), `<!-- engine-queue: demo ${h.of("spec_added")[0].seq} -->`);
   assert.deepEqual(md.split("\n").filter((l) => l.startsWith("### ")).slice(0, 2), [`### ${S1}`, `### ${S2}`]);
@@ -127,7 +127,7 @@ test("render: a lead-run spec has the one rulings line and no Spend line; pure o
   const md = qr.render({ db: d, project: "demo", outputs: {}, now: () => 1 });
   assert.ok(md.includes("- Rulings:\n  - (lead-run: the lead appends its rulings)"));
   assert.ok(!md.includes("- Spend:"));
-  assert.deepEqual(H2(md), ["## Specs", "## Awaiting you", "## Metrics", "## Sleep", "## Improve"]);
+  assert.deepEqual(H2(md), ["## Specs", "## Awaiting you", "## Metrics", "## Seen", "## Sleep", "## Improve"]);
   assert.equal(md, qr.render({ db: d, project: "demo", outputs: {}, now: () => 1 }), "render is deterministic");
 });
 
@@ -388,3 +388,40 @@ test("the live-checkout check runs in full when the report file itself is the on
   assert.equal(h.commits().length, 0, "not committed while a git process is in the checkout");
   assert.match(h.of("report_uncommitted")[0].detail.reason, /busy/);
 });
+
+// D5 and D11 of the engine queue fixes (2026-11-25): the run watch's kills and the engine's flake events in the report.
+test("render: Seen lists this project's kills from the queue start on, skips others, counts bad lines; no file is none", (t) => {
+  const env = tmpEnv(); t.after(() => env.restore());
+  const d = dbm.open("demo");
+  dbm.put(d, "specs", { id: "docs/s.md", position: 0, runner: "engine", state: "done", integration: "keep", push: 0, batch: null, created_at: 1, updated_at: 1 });
+  dbm.event(d, { spec: "docs/s.md", kind: "spec_added", ts: T_START, queued: true, rows: [] });
+  const k = (at, project, window) => JSON.stringify({ at, project, window, pid: 42, cmd: "zsh tools/tests/all.zsh", elapsed_s: 1700, cap_s: 1620 });
+  const kills = [k("2026-01-01T23:40:00Z", "demo", "✦ old"), k("2026-01-02T00:10:00Z", "demo", "✦ impl-3"), k("2026-01-02T00:11:00Z", "other", "✦ x"), "{not json", ""];
+  const seen = (o) => { const md = qr.render({ db: d, project: "demo", outputs: o, now: () => T_START }); return md.slice(md.indexOf("## Seen"), md.indexOf("## Sleep")).trim().split("\n").slice(2); };
+  // mutation: drop the project check -> the `other` line shows; drop the start check -> the 23:40 line shows
+  assert.deepEqual(seen({ kills }), ["2026-01-02T00:10:00Z demo ✦ impl-3: killed zsh tools/tests/all.zsh after 28 min (cap 27 min)", "(1 unreadable lines)"]);
+  assert.deepEqual(seen({ kills: null }), ["none"]);
+  assert.deepEqual(seen({}), ["none"]);
+});
+
+test("write: the kills file under TC_STATE/watch is read into the report's Seen section", async (t) => {
+  const h = mk(t);
+  fs.mkdirSync(path.join(h.env.state, "watch"), { recursive: true });
+  fs.writeFileSync(path.join(h.env.state, "watch", "kills.jsonl"), JSON.stringify({ at: "2026-01-02T00:10:00Z", project: "demo", window: "✦ impl-3", pid: 7, cmd: "npm test", elapsed_s: 400, cap_s: 360 }) + "\n");
+  h.enqueue("one");
+  await h.finishQueue();
+  const md = fs.readFileSync(path.join(h.wt, h.of("queue_finished")[0].detail.report), "utf8");
+  // mutation: never read the file in write (o.kills stays undefined) -> Seen is none
+  assert.ok(md.includes("## Seen\n\n2026-01-02T00:10:00Z demo ✦ impl-3: killed npm test after 6 min (cap 6 min)\n"), md);
+});
+
+test("render: a flake event shows as `- flaky: <jobs>` under its spec", (t) => {
+  const env = tmpEnv(); t.after(() => env.restore());
+  const d = dbm.open("demo");
+  dbm.put(d, "specs", { id: "docs/s.md", position: 0, runner: "engine", state: "done", outcome: "merged", integration: "merge", push: 0, batch: null, created_at: 1, updated_at: 1 });
+  dbm.event(d, { spec: "docs/s.md", kind: "spec_added", ts: 1, queued: true, rows: [] });
+  dbm.event(d, { spec: "docs/s.md", kind: "flake", ts: 2, phase: "before", jobs: ["engine", "zsh/test_x.zsh"], logs: ["/l/a.log", "/l/b.log"], rows: [] });
+  const md = qr.render({ db: d, project: "demo", outputs: {}, now: () => 1 });
+  // mutation: drop the flake loop -> no flaky line
+  assert.ok(md.slice(md.indexOf("### docs/s.md"), md.indexOf("## Awaiting you")).includes("- flaky: engine, zsh/test_x.zsh\n"), md);
+});
````

- [ ] **Step 3: Run the Verify command.** Expected `# pass 21`, `# fail 0`.
- [ ] **Step 4: Commit** `git add engine/lib/engine/queue_report.js engine/test/engine_queue_report.test.js && git commit -m "feat(engine): Seen section and flaky lines in the queue report" -- engine/lib/engine/queue_report.js engine/test/engine_queue_report.test.js`; end the message with the attribution trailer your harness specifies.

```json:metadata
{"files": ["engine/lib/engine/queue_report.js", "engine/test/engine_queue_report.test.js"], "verifyCommand": "cd engine && node --test test/engine_queue_report.test.js", "acceptanceCriteria": ["Fixture kills: one line before the queue start, one after, one of another project, one bad line: Seen is exactly `2026-01-02T00:10:00Z demo ✦ impl-3: killed zsh tools/tests/all.zsh after 28 min (cap 27 min)` and `(1 unreadable lines)`", "No file (`kills: null`) and no output key both render `none`", "`write` reads `$TC_STATE/watch/kills.jsonl` (state dir rule of `board/tc_env.state_dir()`): a committed report holds the kill line", "A `flake` event `{jobs: [\"engine\", \"zsh/test_x.zsh\"]}` renders `- flaky: engine, zsh/test_x.zsh` inside its spec's section", "The two heading-order tests now expect `## Specs, ## Awaiting you, ## Metrics, ## Seen, ## Sleep, ## Improve`", "Against main's `queue_report.js` 5 tests fail (the 2 heading tests and the 3 new ones; run by the plan author)"], "modelTier": "mechanical"}
```

### Task 4: run watch minors and bg runs

**Goal:** The run watch treats `node …/claude` and `node …/claude-code/cli.js` as claude (M2), matches caps over the run's collapsed chain and subtree (M3), sends the kill notice to the run's own pane (M4), redacts secrets from every command it shows or logs (M5), and watches `tmux-ctl run` commands in `<project>-bg`, attributed to the agent of the open run record (D7).

**Decisions:** D6 (M2-M5), D7

**Files:**
- Modify: `board/overview.py`
- Modify: `board/watch.py`
- Modify: `board/tests/test_watch_runs.py`
- Create: `board/tests/test_watch_runs_fixes.py`

**Acceptance Criteria:**
- [ ] Before coding, the implementer captures one real `ps -ax -ww -o pid=,ppid=,etime=,time=,command=` subtree of a running `zsh tools/tests/all.zsh` (e.g. `tmux-ctl run tests "zsh tools/tests/all.zsh --suite statusline"` and `ps` while it runs) and states in the report which line the cap matched before and after (M3's cause). The plan author's reading: `run_roots` collapses a shell with one child, so `zsh tools/tests/all.zsh` stands for its one python child and the `tools/tests/all.zsh` text is above the run, in no subtree line; hence `chain`
- [ ] `_is_claude` is True for `node …/claude-code/cli.js --resume x` and `node --no-warnings /opt/homebrew/bin/claude -p hi`, False for `node /Users/u/mcp/server.js` and `node --test test/`
- [ ] `cap_for(["zsh -c x", "zsh tools/tests/all.zsh"], DEFAULT_CAPS) == 1620`; a 16-minute run whose chain holds `zsh tools/tests/all.zsh` is not alerted; `pane_runs` reports it with `chain == ["zsh tools/tests/all.zsh"]`
- [ ] With two claude panes in `✦ fake` (%8 first, the run in %9), the kill notice is typed into %9 only
- [ ] `redact` turns each of `--token=`, `--password=`, `--secret=`, `Bearer <x>`, `<NAME>=<x>` (NAME holding TOKEN, KEY, SECRET or PASS) and `://user:pass@` into `***`; a killed `env GH_TOKEN=ghp_SECRET npm test` leaves `GH_TOKEN=***` and no `ghp_SECRET` in kills.jsonl, alerts, tells or nudges
- [ ] A `p-bg` pane with an open record (`exit` null on the newest record of its id, `win` = the pane's window, agent `fake`) is reported as `✦ fake`, killed at the all.zsh cap, logged with window `✦ fake`, and its notice goes to the agent's pane (%8, the first claude pane of `✦ fake`), not the bg pane
- [ ] A bg pane whose record is closed, or has none, or whose agent is `claude` (the lead), is reported as `p-bg:<win>` with `nokill: True` and is never alerted or killed; an idle bg shell or a missing bg session gives no entry
- [ ] The existing `make all` fixtures in `test_watch_runs.py` get a non-matching child (`cc -c a.c`): their `node --test` child would now match the 360 s cap through the subtree
- [ ] Against main's `overview.py` and `watch.py` all 11 new tests fail or error (run by the plan author)

**Verify:** `python3 -m unittest board.tests.test_watch_runs_fixes board.tests.test_watch_runs board.tests.test_overview_watch` → `OK`

**Steps:**

The diff below is the plan author's implementation, run against main a4778f8: the three test modules pass with it, and the 11 new tests fail or error without it. Apply it, then adjust only where your M3 capture shows a different cause; if it does, say so in the report and keep every acceptance criterion.

- [ ] **Step 1: M3 capture first** (acceptance criterion 1), into the report.
- [ ] **Step 2: Apply the test hunks** (`board/tests/test_watch_runs.py`, `board/tests/test_watch_runs_fixes.py`) and run the Verify command. Expected: errors and failures in `test_watch_runs_fixes` (11), and `test_watch_runs` still OK.
- [ ] **Step 3: Apply the `board/overview.py` and `board/watch.py` hunks.** Differences from the existing `✦` pane path that change behaviour: a bg pane's root is a shell, so `run_roots` runs without `root=True` (an idle shell is no run); the bg entry's `pane` is the bg pane, and `bg: True` makes `_after_kill` find the teammate by window, not by pane; `nokill` entries are skipped before `seen`, so no state is kept for them.

````diff
diff --git a/board/overview.py b/board/overview.py
index 76196d5..d4aeb91 100755
--- a/board/overview.py
+++ b/board/overview.py
@@ -297,8 +297,30 @@ def _is_bash_tool(cmd):
 
 
 def _is_claude(cmd):
+    """claude itself (argv0 `claude` or its version), or node running claude: `node …/claude` or `node …/claude-code/cli.js`."""
     a = _argv0(cmd)
-    return a == "claude" or bool(_VERSION_RE.match(a))
+    if a == "claude" or _VERSION_RE.match(a):
+        return True
+    if a == "node":
+        arg = next((w for w in str(cmd).split()[1:] if not w.startswith("-")), "")
+        return arg.endswith("/claude") or arg.endswith("claude-code/cli.js")
+    return False
+
+
+# Secrets a command line can carry; redact() runs before a command is shown anywhere or written to kills.jsonl (run watch M5).
+_REDACT = [
+    (re.compile(r"(--(?:token|password|secret)=)\S+"), r"\1***"),
+    (re.compile(r"(Bearer\s+)\S+"), r"\1***"),
+    (re.compile(r"\b([A-Za-z_][A-Za-z0-9_]*(?:TOKEN|KEY|SECRET|PASS)[A-Za-z0-9_]*=)\S+"), r"\1***"),
+    (re.compile(r"(://[^/\s:@]+:)[^@\s/]+@"), r"\1***@"),
+]
+
+
+def redact(cmd):
+    s = str(cmd or "")
+    for rx, sub in _REDACT:
+        s = rx.sub(sub, s)
+    return s
 
 
 def run_roots(pid, procs, kids, root=False):
@@ -330,9 +352,31 @@ def _subtree(pid, kids):
     return out
 
 
-def pane_runs(name, tmux, procs):
-    """One entry per watched run in the project's `✦ <name>` panes: {window, pane, pid, cmd, elapsed_s, cpu_s, pids}.
-    cpu_s is the CPU time of the run and all its descendants; pids lists them, the run first. [] when tmux fails."""
+def _open_runs(state_dir, name):
+    """bg window name -> agent of the open `tmux-ctl run` record there (the newest record of its id has exit null), read
+    from <state_dir>/runs-<project>.jsonl (bin/tmux-ctl run_record). {} when there is no file."""
+    newest = {}
+    try:
+        lines = (Path(state_dir) / f"runs-{name}.jsonl").read_text().splitlines()
+    except (OSError, TypeError):
+        return {}
+    for line in lines:
+        try:
+            r = json.loads(line)
+        except ValueError:
+            continue
+        if isinstance(r, dict) and r.get("id"):
+            newest[r["id"]] = r
+    return {r["win"]: r.get("agent") for r in newest.values() if r.get("exit") is None and r.get("win")}
+
+
+def pane_runs(name, tmux, procs, state_dir=None):
+    """One entry per watched run in the project's `✦ <name>` panes: {window, pane, pid, cmd, elapsed_s, cpu_s, pids, pcmds, chain}.
+    chain: the commands collapsed above the run (zsh tools/tests/all.zsh above its one python child), for the cap match.
+    cpu_s is the CPU time of the run and all its descendants; pids lists them, the run first. [] when tmux fails.
+    Also the busy panes of `<project>-bg` (tmux-ctl run's tests window and lanes), with bg: True: one with an open run
+    record of a teammate is reported as `✦ <agent>`; one with no record, or the lead's (agent `claude`), is shown with
+    window `<project>-bg:<win>` and nokill: True. Every cmd and pcmds entry is redact()ed."""
     try:
         rows = tmux("list-panes", "-s", "-t", f"={name}", "-F", "#{window_name}\t#{pane_id}\t#{pane_pid}")
     except Exception:   # noqa: BLE001 - a failing tmux leaves the field empty
@@ -341,16 +385,41 @@ def pane_runs(name, tmux, procs):
     for pid in sorted(procs):
         if procs[pid]["ppid"] != pid:
             kids.setdefault(procs[pid]["ppid"], []).append(pid)
+    def chain(r, top):
+        """The commands run_roots collapsed above the run (a shell with one child stands for it), outermost first;
+        claude's own Bash tool shell is not one of them."""
+        out, q = [], procs[r]["ppid"]
+        while q != top and q in procs and q != procs[q]["ppid"]:
+            if not _is_bash_tool(procs[q]["cmd"]):
+                out.append(redact(procs[q]["cmd"]))
+            q = procs[q]["ppid"]
+        return out[::-1]
+
+    def entry(window, pane, r, top, **extra):
+        pids = _subtree(r, kids)
+        return {"window": window, "pane": pane, "pid": r, "cmd": redact(procs[r]["cmd"]), "elapsed_s": procs[r]["elapsed_s"],
+                "cpu_s": round(sum(procs[q]["cpu_s"] for q in pids), 2), "pids": pids,
+                "pcmds": [redact(procs[q]["cmd"]) for q in pids], "chain": chain(r, top), **extra}
     out = []
     for line in str(rows).splitlines():
         f = line.split("\t")
         if len(f) != 3 or not f[0].startswith("✦ ") or not f[2].isdigit():
             continue
         for r in run_roots(int(f[2]), procs, kids, root=True):
-            pids = _subtree(r, kids)
-            out.append({"window": f[0], "pane": f[1], "pid": r, "cmd": procs[r]["cmd"], "elapsed_s": procs[r]["elapsed_s"],
-                        "cpu_s": round(sum(procs[q]["cpu_s"] for q in pids), 2), "pids": pids,
-                        "pcmds": [procs[q]["cmd"] for q in pids]})
+            out.append(entry(f[0], f[1], r, int(f[2])))
+    try:
+        bg = tmux("list-panes", "-s", "-t", f"={name}-bg", "-F", "#{window_name}\t#{pane_id}\t#{pane_pid}")
+    except Exception:   # noqa: BLE001 - no bg session yet
+        bg = ""
+    owners = _open_runs(state_dir, name) if str(bg).strip() else {}
+    for line in str(bg).splitlines():
+        f = line.split("\t")
+        if len(f) != 3 or not f[2].isdigit():
+            continue
+        agent = owners.get(f[0])
+        mate = agent if agent and agent != "claude" else None
+        for r in run_roots(int(f[2]), procs, kids):   # the bg pane's root is its shell: an idle one is no run
+            out.append(entry(f"✦ {mate}" if mate else f"{name}-bg:{f[0]}", f[1], r, int(f[2]), bg=True, nokill=mate is None))
     return out
 
 
@@ -387,7 +456,7 @@ def record(s, live, now, *, home, state_dir, tmux, th, spend, activity, mods=Non
             "alerts": project_alerts(s, live, spent, th) + agent_alerts(s, mods, now, th), "spend_today": spent,
             "queue": queue, "owned": owned_tasks(name, view, tmux, mods, now) if queue else [],
             "awake": awake_live(state_dir, pid_alive), "pace": weekly_pace(limits, now),
-            "runs": pane_runs(name, tmux, ps()) if (queue and ps) else [], "agents": agents(s, mods, now)}
+            "runs": pane_runs(name, tmux, ps(), state_dir) if (queue and ps) else [], "agents": agents(s, mods, now)}
 
 
 def build(sessions, live, now, *, home, state_dir, tmux, th=None, spend=None, activity=None, mods=None, limits=None, pid_alive=_pid_alive,
diff --git a/board/tests/test_watch_runs.py b/board/tests/test_watch_runs.py
index 8b27f84..7ae544d 100644
--- a/board/tests/test_watch_runs.py
+++ b/board/tests/test_watch_runs.py
@@ -18,7 +18,7 @@ CLAUDE = "/Users/u/.local/share/claude/versions/2.1.331 --agent-id fake@t --agen
 BASH = "/bin/zsh -c source /Users/u/.claude/shell-snapshots/snapshot-zsh-1.sh && eval 'npm test' < /dev/null"
 
 
-def ps(etime="07:00", cpu="0:05.00", child_cpu="0:01.00", cmd="node /usr/local/bin/npm test"):
+def ps(etime="07:00", cpu="0:05.00", child_cpu="0:01.00", cmd="node /usr/local/bin/npm test", child="node --test test/"):
     """A ps sample of one teammate pane (claude 500): its MCP server and caffeinate (never runs), a Bash tool shell 600
     running `npm test` (700) whose child is `node --test` (701)."""
     return "\n".join([
@@ -28,7 +28,7 @@ def ps(etime="07:00", cpu="0:05.00", child_cpu="0:01.00", cmd="node /usr/local/b
         "  511   500    02:00:00   0:00.00 caffeinate -i -t 300",
         f"  600   500       {etime}   0:00.01 {BASH}",
         f"  700   600       {etime}   {cpu} {cmd}",
-        f"  701   700       {etime}   {child_cpu} node --test test/",
+        f"  701   700       {etime}   {child_cpu} {child}",
     ]) + "\n"
 
 
@@ -222,9 +222,9 @@ class RunWatchTest(Base):
 
     def test_missing_caps_file_uses_the_defaults(self):
         self.caps.unlink()
-        self.step(project(runs(ps(etime="14:59", cmd="make all"))))   # default 900 s
+        self.step(project(runs(ps(etime="14:59", cmd="make all", child="cc -c a.c"))))   # default 900 s
         self.assertEqual(self.alerts, [])
-        self.step(project(runs(ps(etime="15:01", cmd="make all"))))
+        self.step(project(runs(ps(etime="15:01", cmd="make all", child="cc -c a.c"))))
         self.assertEqual(len(self.alerts), 1)
 
     def test_restart_from_watch_json_no_repeat(self):
@@ -289,7 +289,7 @@ class FixRound1Test(Base):
     def test_reused_pid_with_a_new_cmd_starts_afresh(self):
         self.alive = {700, 701}
         self.step(project(runs(ps(etime="10:00")))); self.step(project(runs(ps(etime="10:00"))))   # flat 1
-        self.step(project(runs(ps(etime="20:00", cmd="make all"))))   # same window:pid, other command
+        self.step(project(runs(ps(etime="20:00", cmd="make all", child="cc -c a.c"))))   # same window:pid, other command
         e = json.loads((self.dir / "watch.json").read_text())["runs"]["✦ fake:700"]
         self.assertEqual((self.kills, e["flat_count"], e["cmd"]), ([], 0, "make all"))
 
diff --git a/board/tests/test_watch_runs_fixes.py b/board/tests/test_watch_runs_fixes.py
new file mode 100644
index 0000000..147b5e1
--- /dev/null
+++ b/board/tests/test_watch_runs_fixes.py
@@ -0,0 +1,157 @@
+"""Run watch fixes of the engine queue fixes spec (docs/superpowers/specs/2026-11-25-engine-queue-fixes-design.md D6, D7):
+a node-run claude, caps matched over the run's subtree, the kill notice to the run's own pane, redacted command lines,
+and `tmux-ctl run` commands in `<project>-bg` attributed to their agent through the open run record."""
+import json
+import os
+import signal
+import sys
+import unittest
+from pathlib import Path
+
+HERE = Path(__file__).resolve().parent.parent
+sys.path.insert(0, str(HERE))
+sys.path.insert(0, str(HERE / "tests"))
+import overview, watch  # noqa: E402
+from test_watch_runs import BASH, CLAUDE, Base, project, ps  # noqa: E402
+
+
+def two_panes(name="p", bg=""):
+    """Window `✦ fake` with two claude panes: %8 (first, idle) and %9 (the run's pane, claude 500); `bg` is the
+    `<name>-bg` listing."""
+    def run(*args, check=False):
+        if args[3] == f"={name}-bg":
+            return bg
+        assert args[3] == f"={name}", args
+        return "claude\t%1\t400\n✦ fake\t%8\t450\n✦ fake\t%9\t500\n"
+    return run
+
+
+def agents_two(rec):
+    rec["agents"] = [rec["agents"][0], {"window": "✦ fake", "pane": "%8", "state": "ready", "state_s": None, "turn_s": None, "tool": None},
+                     {"window": "✦ fake", "pane": "%9", "state": "working", "state_s": None, "turn_s": None, "tool": None}]
+    return rec
+
+
+def bg_ps(etime="10:00", cmd="zsh tools/tests/all.zsh", extra=""):
+    """A tests window shell (800) of p-bg running `cmd` (810) with one child (811)."""
+    return ps(etime="00:10") + "\n".join([
+        "  800     1    03:00:00   0:00.10 -zsh",
+        f"  810   800       {etime}   0:02.00 {cmd}",
+        f"  811   810       {etime}   0:01.00 python3 -m unittest board.tests.test_x",
+        "  900     1    03:00:00   0:00.10 -zsh",
+    ]) + "\n" + extra
+
+
+class IsClaudeTest(unittest.TestCase):
+    def test_node_running_claude_is_claude(self):
+        # mutation: drop the node branch of _is_claude -> the first two are False
+        self.assertTrue(overview._is_claude("node /usr/local/lib/node_modules/@anthropic-ai/claude-code/cli.js --resume x"))
+        self.assertTrue(overview._is_claude("node --no-warnings /opt/homebrew/bin/claude -p hi"))
+        self.assertFalse(overview._is_claude("node /Users/u/mcp/server.js"))
+        self.assertFalse(overview._is_claude("node --test test/"))
+
+
+class RedactTest(unittest.TestCase):
+    def test_each_pattern(self):
+        cases = {
+            "curl --token=abc123 x": "curl --token=*** x",
+            "app --password=hunter2 --secret=s3": "app --password=*** --secret=***",
+            "curl -H 'Authorization: Bearer eyJhbGc' u": "curl -H 'Authorization: Bearer *** u",
+            "GH_TOKEN=ghp_1 API_KEY=k2 DB_PASSWORD=p3 MY_SECRET=s4 run": "GH_TOKEN=*** API_KEY=*** DB_PASSWORD=*** MY_SECRET=*** run",
+            "git clone https://me:pa55@example.com/r.git": "git clone https://me:***@example.com/r.git",
+            "npm test": "npm test",
+        }
+        for raw, want in cases.items():
+            self.assertEqual(overview.redact(raw), want, raw)
+
+
+class CapSubtreeTest(Base):
+    def test_cap_for_a_list_matches_any_line(self):
+        caps = watch.DEFAULT_CAPS
+        self.assertEqual(watch.cap_for(["zsh -c x", "zsh tools/tests/all.zsh"], caps), 1620)
+        self.assertEqual(watch.cap_for("zsh -c x", caps), 900)
+
+    def test_a_suite_under_a_shell_root_gets_the_suite_cap(self):
+        # all.zsh (a shell with one child) stands for its python child: the match is in the collapsed chain above the run
+        text = ps(etime="16:00", cmd="zsh tools/tests/all.zsh", child="python3 -m unittest board.tests.test_slow")
+        rs = overview.pane_runs("p", two_panes(), overview.parse_ps(text))
+        self.assertEqual([(r["pid"], r["chain"]) for r in rs], [(701, ["zsh tools/tests/all.zsh"])])
+        # mutation: cap_for(r["cmd"], caps) on the root only (or no chain) -> default 900 s, a 16 min run alerts
+        self.step(project(rs))
+        self.assertEqual(self.alerts, [])
+
+
+class NoticePaneTest(Base):
+    def test_kill_notice_goes_to_the_runs_own_pane(self):
+        self.alive = {700, 701}
+        rec = agents_two(project(overview.pane_runs("p", two_panes(), overview.parse_ps(ps(etime="10:00")))))
+        for dt in (10, 10, 120):
+            self.step(rec, dt=dt)
+        self.assertEqual(self.terms(), [700, 701])
+        # mutation: find the teammate by window (the first claude pane, %8) -> the line goes to %8
+        self.assertEqual([p for p, _ in self.tells], ["%9"])
+
+
+class RedactedKillTest(Base):
+    def test_secret_absent_from_kills_jsonl_alert_and_line(self):
+        self.alive = {700, 701}
+        rec = project(overview.pane_runs("p", two_panes(), overview.parse_ps(ps(etime="10:00", cmd="env GH_TOKEN=ghp_SECRET npm test"))))
+        for dt in (10, 10, 120):
+            self.step(rec, dt=dt)
+        self.assertEqual(self.terms(), [700, 701])
+        text = (self.dir / "watch" / "kills.jsonl").read_text()
+        # mutation: drop redact() in pane_runs -> ghp_SECRET is in kills.jsonl
+        self.assertNotIn("ghp_SECRET", text + json.dumps(self.alerts) + json.dumps(self.tells) + json.dumps(self.nudges))
+        self.assertIn("GH_TOKEN=***", text)
+
+
+class BgRunTest(Base):
+    BG = "tests\t%20\t800\nshell\t%21\t900\n"
+
+    def write_runs(self, *recs):
+        (self.dir / "runs-p.jsonl").write_text("".join(json.dumps(r) + "\n" for r in recs))
+
+    def runs(self, text, bg=BG):
+        return overview.pane_runs("p", two_panes(bg=bg), overview.parse_ps(text), self.dir)
+
+    def test_open_record_attributes_the_bg_run_to_its_agent(self):
+        self.write_runs({"id": "r1", "agent": "fake", "win": "tests", "exit": None, "cmd": "zsh tools/tests/all.zsh"})
+        rs = [r for r in self.runs(bg_ps()) if r.get("bg")]
+        # mutation: drop the bg listing in pane_runs -> no bg entry
+        self.assertEqual([(r["window"], r["pane"], r["pid"], r["chain"], r["nokill"]) for r in rs], [("✦ fake", "%20", 811, ["zsh tools/tests/all.zsh"], False)])
+
+    def test_bg_run_is_killed_at_its_cap_and_the_agent_is_told(self):
+        self.write_runs({"id": "r1", "agent": "fake", "win": "tests", "exit": None})
+        self.alive = {811}
+        rec = agents_two(project(self.runs(bg_ps(etime="28:00"))))   # all.zsh: cap 1620 s
+        for dt in (10, 10, 120):
+            self.step(rec, dt=dt)
+        self.assertEqual(self.terms(), [811])
+        # the notice goes to the agent's pane in its own window (first claude pane of `✦ fake`), not the bg pane %20
+        self.assertEqual([p for p, _ in self.tells], ["%8"])
+        kl = [json.loads(l) for l in (self.dir / "watch" / "kills.jsonl").read_text().splitlines()]
+        self.assertEqual([(k["window"], k["pid"]) for k in kl], [("✦ fake", 811)])
+
+    def test_closed_record_or_no_record_is_shown_never_killed(self):
+        self.write_runs({"id": "r1", "agent": "fake", "win": "tests", "exit": None}, {"id": "r1", "agent": "fake", "win": "tests", "exit": 0})
+        self.alive = {811}
+        rs = self.runs(bg_ps(etime="40:00"))
+        bg = [r for r in rs if r.get("bg")]
+        self.assertEqual([(r["window"], r["nokill"]) for r in bg], [("p-bg:tests", True)])
+        # mutation: drop the nokill skip in _watch_runs -> the run is alerted and killed
+        for dt in (10, 10, 120):
+            self.step(project(rs), dt=dt)
+        self.assertEqual((self.kills, [a for a in self.alerts if "p-bg" in a["text"]]), ([], []))
+
+    def test_lead_record_is_not_a_teammate(self):
+        self.write_runs({"id": "r1", "agent": "claude", "win": "tests", "exit": None})
+        bg = [r for r in self.runs(bg_ps()) if r.get("bg")]
+        self.assertEqual([(r["window"], r["nokill"]) for r in bg], [("p-bg:tests", True)])
+
+    def test_idle_bg_shell_and_missing_bg_session_give_no_entry(self):
+        self.assertEqual([r for r in self.runs(ps(etime="00:10") + "  800     1    03:00:00   0:00.10 -zsh\n") if r.get("bg")], [])
+        self.assertEqual([r for r in self.runs(bg_ps(), bg="") if r.get("bg")], [])
+
+
+if __name__ == "__main__":
+    unittest.main()
diff --git a/board/watch.py b/board/watch.py
index c186b92..a06bc54 100644
--- a/board/watch.py
+++ b/board/watch.py
@@ -51,8 +51,10 @@ def load_caps(path=None):
 
 
 def cap_for(cmd, caps):
-    """The first cap whose `match` is a substring of the command line, else default_s."""
-    return next((c["cap_s"] for c in caps["caps"] if c["match"] in cmd), caps["default_s"])
+    """The first cap whose `match` is a substring of the command line, or of any line of a list (the run's process
+    subtree, root first), else default_s."""
+    cmds = [cmd] if isinstance(cmd, str) else [str(x) for x in cmd]
+    return next((c["cap_s"] for c in caps["caps"] if any(c["match"] in x for x in cmds)), caps["default_s"])
 
 
 def iso(ts):
@@ -219,6 +221,8 @@ class Watch:
         changed, seen, caps = False, set(), None
         for project, rec in recs.items():
             for r in rec.get("runs") or []:
+                if r.get("nokill"):
+                    continue   # a bg run nobody owns (lead-typed or unknown): shown on the board, never alerted or killed
                 k = f"{r['window']}:{r['pid']}"
                 seen.add(k)
                 st = self.runs.get(k)
@@ -229,7 +233,7 @@ class Watch:
                     changed = True
                 if st is None:
                     caps = caps or load_caps(self.caps_file)
-                    cap = cap_for(r["cmd"], caps)
+                    cap = cap_for([*(r.get("chain") or []), r["cmd"], *(r.get("pcmds") or [])], caps)
                     if r["elapsed_s"] <= cap:
                         continue
                     st = self.runs[k] = {"project": project, "first_at": now, "cpu": r["cpu_s"], "flat_count": 0, "flat_since": None,
@@ -283,7 +287,8 @@ class Watch:
             except OSError:
                 pass
         n = r["elapsed_s"] // 60
-        st.update(killed_at=now, pids=list(r["pids"]), pcmds={str(q): c for q, c in zip(r["pids"], r.get("pcmds") or [])}, escalated=False, told=None, nudged_at=None, min=n, window=r["window"])
+        st.update(killed_at=now, pids=list(r["pids"]), pcmds={str(q): c for q, c in zip(r["pids"], r.get("pcmds") or [])}, escalated=False, told=None, nudged_at=None, min=n, window=r["window"],
+                  pane=r.get("pane"), bg=bool(r.get("bg")))
         line = {"at": iso(now), "project": project, "window": r["window"], "pid": r["pid"], "cmd": st["cmd"],
                 "elapsed_s": r["elapsed_s"], "cap_s": st["cap_s"]}
         try:
@@ -299,7 +304,9 @@ class Watch:
         changed, project = False, rec["project"]
         cmd80, n, window = notify.flat_cmd(st["cmd"], 80), st.get("min", 0), st.get("window") or k.rsplit(":", 1)[0]
         if st.get("told") is None:
-            mate = next((a for a in rec.get("agents") or [] if a.get("window") == window), None)
+            # the run's own pane; a bg run's notice goes to its agent's pane (the window's claude pane)
+            pane = None if st.get("bg") else st.get("pane")
+            mate = next((a for a in rec.get("agents") or [] if (a.get("pane") == pane if pane else a.get("window") == window)), None)
             if mate is None:
                 st["told"] = "no pane"   # the window has no claude pane any more: nobody to tell
                 changed = True
````

- [ ] **Step 4: Run the Verify command**, then the whole board suite once: `tmux-ctl run -t 900 tests "python3 -m unittest discover -s board/tests; echo rc=\$?"` and read its `Ran N tests` / `OK` lines (if `PaneStatusTest` fails, see the shared-context gotcha: rerun that test alone).
- [ ] **Step 5: Commit** `git add board/overview.py board/watch.py board/tests/test_watch_runs.py board/tests/test_watch_runs_fixes.py && git commit -m "fix(board): run watch sees bg runs, node claude, subtree caps, own-pane notice, redacted commands" -- board/overview.py board/watch.py board/tests/test_watch_runs.py board/tests/test_watch_runs_fixes.py`; end the message with the attribution trailer your harness specifies.

```json:metadata
{"files": ["board/overview.py", "board/watch.py", "board/tests/test_watch_runs.py", "board/tests/test_watch_runs_fixes.py"], "verifyCommand": "python3 -m unittest board.tests.test_watch_runs_fixes board.tests.test_watch_runs board.tests.test_overview_watch", "acceptanceCriteria": ["Before coding, the implementer captures one real `ps -ax -ww -o pid=,ppid=,etime=,time=,command=` subtree of a running `zsh tools/tests/all.zsh` (e.g. `tmux-ctl run tests \"zsh tools/tests/all.zsh --suite statusline\"` and `ps` while it runs) and states in the report which line the cap matched before and after (M3's cause). The plan author's reading: `run_roots` collapses a shell with one child, so `zsh tools/tests/all.zsh` stands for its one python child and the `tools/tests/all.zsh` text is above the run, in no subtree line; hence `chain`", "`_is_claude` is True for `node …/claude-code/cli.js --resume x` and `node --no-warnings /opt/homebrew/bin/claude -p hi`, False for `node /Users/u/mcp/server.js` and `node --test test/`", "`cap_for([\"zsh -c x\", \"zsh tools/tests/all.zsh\"], DEFAULT_CAPS) == 1620`; a 16-minute run whose chain holds `zsh tools/tests/all.zsh` is not alerted; `pane_runs` reports it with `chain == [\"zsh tools/tests/all.zsh\"]`", "With two claude panes in `✦ fake` (%8 first, the run in %9), the kill notice is typed into %9 only", "`redact` turns each of `--token=`, `--password=`, `--secret=`, `Bearer <x>`, `<NAME>=<x>` (NAME holding TOKEN, KEY, SECRET or PASS) and `://user:pass@` into `***`; a killed `env GH_TOKEN=ghp_SECRET npm test` leaves `GH_TOKEN=***` and no `ghp_SECRET` in kills.jsonl, alerts, tells or nudges", "A `p-bg` pane with an open record (`exit` null on the newest record of its id, `win` = the pane's window, agent `fake`) is reported as `✦ fake`, killed at the all.zsh cap, logged with window `✦ fake`, and its notice goes to the agent's pane (%8, the first claude pane of `✦ fake`), not the bg pane", "A bg pane whose record is closed, or has none, or whose agent is `claude` (the lead), is reported as `p-bg:<win>` with `nokill: True` and is never alerted or killed; an idle bg shell or a missing bg session gives no entry", "The existing `make all` fixtures in `test_watch_runs.py` get a non-matching child (`cc -c a.c`): their `node --test` child would now match the 360 s cap through the subtree", "Against main's `overview.py` and `watch.py` all 11 new tests fail or error (run by the plan author)"], "modelTier": "standard"}
```

### Task 5: parse_ledger reads multi-task lines

**Goal:** `parse_ledger` reads `Task 4-6: …`, `Tasks 4, 5: …` and `Tasks 7 and 9: …`: the line's body (dispatch, review, `complete`, findings) applies to every listed task.

**Decisions:** D8

**Files:**
- Modify: `board/metrics_tasks.py`
- Test: `board/tests/test_metrics_tasks.py`

**Acceptance Criteria:**
- [ ] `task_list` gives `[4]`, `[4, 5, 6]`, `[4, 5]`, `[7, 9]`, `[1, 2, 3]` for `4`, `4-6`, `4, 5`, `7 and 9`, `1-2, 3`
- [ ] `Task 4-6: dispatched impl (standard, sonnet)` sets owner `impl` and model `sonnet` on 4, 5 and 6; `Tasks 4, 5: complete (commits 1111111..2222222, review clean)` completes 4 and 5 (complete_at 1, commit_end 2222222), not 6; `Tasks 7 and 9` sets 7 and 9 and not 8; `Tasks 1-2, 3: review dispatched rev (…)` gives each one reviewer, one review round and the range end
- [ ] Mutation run by the plan author: `TASK` back to `^Task (\d+): (.*)$` makes `test_each_listed_task_gets_the_line` error; the 40 earlier tests of the module still pass with the change

**Verify:** `python3 -m unittest board.tests.test_metrics_tasks` → `Ran 42 tests` … `OK`

**Steps:**

- [ ] **Step 1: Apply the test hunk** (`MultiTaskLineTest`) and run the Verify command. Expected: errors (no `task_list`).
- [ ] **Step 2: Apply the `board/metrics_tasks.py` hunks.** The loop body moves unchanged into `_apply` (one level less indent); `continue` for the minor line becomes `return`.

````diff
diff --git a/board/metrics_tasks.py b/board/metrics_tasks.py
index 122d54f..d05937e 100644
--- a/board/metrics_tasks.py
+++ b/board/metrics_tasks.py
@@ -8,7 +8,19 @@ import re
 import metrics
 import usage
 
-TASK = re.compile(r"^Task (\d+): (.*)$")
+TASK = re.compile(r"^Tasks? (\d+(?:\s*-\s*\d+)?(?:\s*(?:,|\band\b)\s*\d+(?:\s*-\s*\d+)?)*): (.*)$")
+TASK_SEP = re.compile(r"\s*(?:,|\band\b)\s*")
+
+
+def task_list(text):
+    """`4`, `4-6`, `4, 5`, `7 and 9`, `1-2, 5` -> the task numbers in order, each once."""
+    out = []
+    for part in TASK_SEP.split(text.strip()):
+        lo, _, hi = part.partition("-")
+        for n in range(int(lo), int(hi or lo) + 1):
+            if n not in out:
+                out.append(n)
+    return out
 DISPATCH = re.compile(r"^(?:fix round \d+(?:/\d+)? )?dispatched (?:to )?(?:fresh )?([A-Za-z0-9_-]+)"
                       r"(?: \((?:(?:mechanical|standard|frontier)\s*[,/]\s*)?(haiku|sonnet|opus|fable|inherit)\b)?")
 REVIEW = re.compile(r"review dispatched (?:to )?([A-Za-z0-9_-]+)")
@@ -44,54 +56,58 @@ def parse_ledger(progress):
         m = TASK.match(line.strip().lstrip("-* ").strip())
         if not m:
             continue
-        num = int(m.group(1))
-        t = out.setdefault(num, _blank())
-        rest = m.group(2)
-        if rest.startswith("minor (deferred"):   # free text: no keyword in it is a ledger event
-            t["findings"]["minor"] += 1
-            continue
-        d = DISPATCH.match(rest)
-        if d:
-            if d.group(1) not in t["owners"]:
-                t["owners"].append(d.group(1))
-            if d.group(2):
-                t["dispatch_models"].append(d.group(2))
-        for r in REVIEW.finditer(rest):
-            if r.group(1) not in t["reviewers"]:
-                t["reviewers"].append(r.group(1))
-            rng = RANGE.findall(rest[r.end():])  # the reviewed range: `(A..B)` or `package review-A..B.diff`
-            if rng:
-                t["review_ends"].append(rng[-1][1])
-        if "review dispatched" in rest or "re-review" in rest:
-            t["review_rounds"] += 1
-        for f in FIX.finditer(rest):
-            t["fix_rounds"] = max(t["fix_rounds"], int(f.group(1)))
-        c = COMMITS.search(rest)
-        if c and RANGE.findall(c.group(1)):
-            t["commit_end"] = RANGE.findall(c.group(1))[-1][1]
-        if rest.startswith("complete"):
-            t["complete"] = True
-            t["complete_at"] = i
-        sev = re.match(r"(Critical|Important):", rest)
-        if sev:
-            t["findings"][sev.group(1).lower()] += 1
-        if REVIEW_RESULT.match(rest):
-            seen = {}
-            for f in SEVERITY.finditer(rest):
-                k = f.group(2).lower()
-                seen[k] = max(seen.get(k, 0), int(f.group(1)) if f.group(1) else 1)
-            for k, n in seen.items():
-                t["findings"][k] += n
-                named.setdefault(num, set()).add(k)
-        ff = FIX_FINDING.search(rest)
-        if ff:
-            k = ff.group(1).lower()
-            if k not in named.get(num, ()):   # the review line of this round already counted it
-                t["findings"][k] += 1
-            named.pop(num, None)
+        for num in task_list(m.group(1)):   # `Tasks 4-6: …`: the line's body applies to each listed task
+            _apply(out, named, num, m.group(2), i)
     return out
 
 
+def _apply(out, named, num, rest, i):
+    """One ledger line's body for one task: owners, models, reviews, fix rounds, completion and findings."""
+    t = out.setdefault(num, _blank())
+    if rest.startswith("minor (deferred"):   # free text: no keyword in it is a ledger event
+        t["findings"]["minor"] += 1
+        return
+    d = DISPATCH.match(rest)
+    if d:
+        if d.group(1) not in t["owners"]:
+            t["owners"].append(d.group(1))
+        if d.group(2):
+            t["dispatch_models"].append(d.group(2))
+    for r in REVIEW.finditer(rest):
+        if r.group(1) not in t["reviewers"]:
+            t["reviewers"].append(r.group(1))
+        rng = RANGE.findall(rest[r.end():])  # the reviewed range: `(A..B)` or `package review-A..B.diff`
+        if rng:
+            t["review_ends"].append(rng[-1][1])
+    if "review dispatched" in rest or "re-review" in rest:
+        t["review_rounds"] += 1
+    for f in FIX.finditer(rest):
+        t["fix_rounds"] = max(t["fix_rounds"], int(f.group(1)))
+    c = COMMITS.search(rest)
+    if c and RANGE.findall(c.group(1)):
+        t["commit_end"] = RANGE.findall(c.group(1))[-1][1]
+    if rest.startswith("complete"):
+        t["complete"] = True
+        t["complete_at"] = i
+    sev = re.match(r"(Critical|Important):", rest)
+    if sev:
+        t["findings"][sev.group(1).lower()] += 1
+    if REVIEW_RESULT.match(rest):
+        seen = {}
+        for f in SEVERITY.finditer(rest):
+            k = f.group(2).lower()
+            seen[k] = max(seen.get(k, 0), int(f.group(1)) if f.group(1) else 1)
+        for k, n in seen.items():
+            t["findings"][k] += n
+            named.setdefault(num, set()).add(k)
+    ff = FIX_FINDING.search(rest)
+    if ff:
+        k = ff.group(1).lower()
+        if k not in named.get(num, ()):   # the review line of this round already counted it
+            t["findings"][k] += 1
+        named.pop(num, None)
+
+
 FENCE = re.compile(r"^\s*(`{3,})(.*)$")
 
 
diff --git a/board/tests/test_metrics_tasks.py b/board/tests/test_metrics_tasks.py
index 4977feb..e000fcf 100644
--- a/board/tests/test_metrics_tasks.py
+++ b/board/tests/test_metrics_tasks.py
@@ -407,3 +407,35 @@ class TestBuild(unittest.TestCase):
 
 if __name__ == "__main__":
     unittest.main()
+
+
+class MultiTaskLineTest(unittest.TestCase):
+    """D8 (2026-11-25 engine queue fixes): a ledger line naming several tasks applies to each."""
+    LEDGER = "\n".join([
+        "Task 4-6: dispatched impl (standard, sonnet)",
+        "Tasks 4, 5: complete (commits 1111111..2222222, review clean)",
+        "Tasks 7 and 9: dispatched w2 (haiku)",
+        "Tasks 1-2, 3: review dispatched rev (aaaaaaa..bbbbbbb)",
+    ])
+
+    def test_list_forms(self):
+        self.assertEqual(metrics_tasks.task_list("4"), [4])
+        self.assertEqual(metrics_tasks.task_list("4-6"), [4, 5, 6])
+        self.assertEqual(metrics_tasks.task_list("4, 5"), [4, 5])
+        self.assertEqual(metrics_tasks.task_list("7 and 9"), [7, 9])
+        self.assertEqual(metrics_tasks.task_list("1-2, 3"), [1, 2, 3])
+
+    def test_each_listed_task_gets_the_line(self):
+        # mutation: TASK back to r"^Task (\d+): (.*)$" -> tasks 4-9 are missing and this fails
+        p = metrics_tasks.parse_ledger(self.LEDGER)
+        for n in (4, 5, 6):
+            self.assertEqual(p[n]["owners"], ["impl"], n)
+            self.assertEqual(p[n]["dispatch_models"], ["sonnet"], n)
+        self.assertTrue(p[4]["complete"] and p[5]["complete"])
+        self.assertFalse(p[6]["complete"])
+        self.assertEqual(p[4]["complete_at"], 1)
+        self.assertEqual(p[5]["commit_end"], "2222222")
+        self.assertEqual([p[7]["owners"], p[9]["owners"]], [["w2"], ["w2"]])
+        self.assertNotIn(8, p)
+        for n in (1, 2, 3):
+            self.assertEqual((p[n]["reviewers"], p[n]["review_rounds"], p[n]["review_ends"]), (["rev"], 1, ["bbbbbbb"]), n)
````

- [ ] **Step 3: Run the Verify command.** Expected `Ran 42 tests`, `OK`.
- [ ] **Step 4: Commit** `git add board/metrics_tasks.py board/tests/test_metrics_tasks.py && git commit -m "fix(metrics): parse_ledger applies a multi-task ledger line to each task" -- board/metrics_tasks.py board/tests/test_metrics_tasks.py`; end the message with the attribution trailer your harness specifies.

```json:metadata
{"files": ["board/metrics_tasks.py", "board/tests/test_metrics_tasks.py"], "verifyCommand": "python3 -m unittest board.tests.test_metrics_tasks", "acceptanceCriteria": ["`task_list` gives `[4]`, `[4, 5, 6]`, `[4, 5]`, `[7, 9]`, `[1, 2, 3]` for `4`, `4-6`, `4, 5`, `7 and 9`, `1-2, 3`", "`Task 4-6: dispatched impl (standard, sonnet)` sets owner `impl` and model `sonnet` on 4, 5 and 6; `Tasks 4, 5: complete (commits 1111111..2222222, review clean)` completes 4 and 5 (complete_at 1, commit_end 2222222), not 6; `Tasks 7 and 9` sets 7 and 9 and not 8; `Tasks 1-2, 3: review dispatched rev (…)` gives each one reviewer, one review round and the range end", "Mutation run by the plan author: `TASK` back to `^Task (\\d+): (.*)$` makes `test_each_listed_task_gets_the_line` error; the 40 earlier tests of the module still pass with the change"], "modelTier": "mechanical"}
```

### Task 6: PaneStatusTest isolated from live status

**Goal:** `PaneStatusTest` sets `TC_STATE` to a temp dir in `setUp` and restores it in `tearDown`, so a live lead's `agent-status/<s>.json` for pane `%3` cannot change its verdict; `setUpClass` plants such a file where the test would otherwise look.

**Decisions:** D9

**Files:**
- Test: `board/tests/test_paneclass.py`

**Acceptance Criteria:**
- [ ] `setUpClass` points `TC_STATE` at a temp dir holding `agent-status/live-lead.json` = `{"pane": "%3", "state": "ready", "updatedAt": <now>}` (fresh: `mod_records` ignores files outside -5..45 s) and `tearDownClass` restores the outer value
- [ ] `test_pane_status` passes
- [ ] Mutation run by the plan author: delete `setUp` and `tearDown` → `AssertionError: Tuples differ: ('claude', 'ready') != ('claude', 'working')`
- [ ] The whole module passes

**Verify:** `python3 -m unittest board.tests.test_paneclass` → `OK`

**Steps:**

- [ ] **Step 1: Apply the diff.**

````diff
diff --git a/board/tests/test_paneclass.py b/board/tests/test_paneclass.py
index 8cbb6cb..1b255a8 100644
--- a/board/tests/test_paneclass.py
+++ b/board/tests/test_paneclass.py
@@ -45,6 +45,39 @@ class ClassifyTest(unittest.TestCase):
 
 
 class PaneStatusTest(unittest.TestCase):
+    """pane_status reads agent-status files under TC_STATE: each test runs in its own temp state dir, so a live lead's
+    status file for the same pane id cannot change the verdict. setUpClass stands in for that live state dir: it points
+    TC_STATE at a dir with a fresh `ready` status for pane %3, which only the per-test setUp hides."""
+    @classmethod
+    def setUpClass(cls):
+        cls._outer = os.environ.get("TC_STATE")
+        cls._live = tempfile.TemporaryDirectory()
+        d = Path(cls._live.name) / "agent-status"
+        d.mkdir()
+        (d / "live-lead.json").write_text(json.dumps({"pane": "%3", "state": "ready", "updatedAt": time.time()}))
+        os.environ["TC_STATE"] = cls._live.name
+
+    @classmethod
+    def tearDownClass(cls):
+        if cls._outer is None:
+            os.environ.pop("TC_STATE", None)
+        else:
+            os.environ["TC_STATE"] = cls._outer
+        cls._live.cleanup()
+
+    def setUp(self):
+        # mutation: delete this setUp -> the planted `ready` status wins and test_pane_status fails (ready != working)
+        self._old = os.environ.get("TC_STATE")
+        self._tmp = tempfile.TemporaryDirectory()
+        os.environ["TC_STATE"] = self._tmp.name
+
+    def tearDown(self):
+        if self._old is None:
+            os.environ.pop("TC_STATE", None)
+        else:
+            os.environ["TC_STATE"] = self._old
+        self._tmp.cleanup()
+
     def test_pane_status(self):
         calls = []
 
````

- [ ] **Step 2: Run the mutation** (delete the `setUp` and `tearDown` methods of `PaneStatusTest` in a scratch copy, or temporarily) and run `python3 -m unittest board.tests.test_paneclass.PaneStatusTest`. Expected: `('claude', 'ready') != ('claude', 'working')`. Restore them.
- [ ] **Step 3: Run the Verify command.** Expected `OK`.
- [ ] **Step 4: Commit** `git add board/tests/test_paneclass.py && git commit -m "test(board): isolate PaneStatusTest from the live agent-status dir" -- board/tests/test_paneclass.py`; end the message with the attribution trailer your harness specifies.

```json:metadata
{"files": ["board/tests/test_paneclass.py"], "verifyCommand": "python3 -m unittest board.tests.test_paneclass", "acceptanceCriteria": ["`setUpClass` points `TC_STATE` at a temp dir holding `agent-status/live-lead.json` = `{\"pane\": \"%3\", \"state\": \"ready\", \"updatedAt\": <now>}` (fresh: `mod_records` ignores files outside -5..45 s) and `tearDownClass` restores the outer value", "`test_pane_status` passes", "Mutation run by the plan author: delete `setUp` and `tearDown` → `AssertionError: Tuples differ: ('claude', 'ready') != ('claude', 'working')`", "The whole module passes"], "modelTier": "mechanical"}
```

### Task 7: integrate-only answers, async integrate, locks

**Goal:** An answer to an integrate-only parked spec is applied at once whoever holds the turn; such a spec integrates without holding the turn and without blocking the tick; at most one project suite runs and at most one merge into the main checkout happens at a time, engine-wide, through DB locks that a restart or an expiry clears.

**Decisions:** D10

**Files:**
- Create: `engine/lib/engine/locks.js`
- Modify: `engine/lib/engine/db.js`
- Modify: `engine/lib/engine/integrate.js`
- Modify: `engine/lib/engine/core.js`
- Modify: `engine/lib/engine/cli.js`
- Create: `engine/test/engine_locks.test.js`
- Modify: `engine/test/engine_core.test.js`
- Modify: `engine/test/engine_integrate.test.js`
- Modify: `engine/test/engine_schedule_core.test.js`

**Constraints:**
- **Why integrate must stop blocking the tick.** Today `act()` awaits `integrateFn`, and `runTests` is a `spawnSync` of up to 30 minutes, so the whole engine (every spec's polling, dispatch and timers) stops for the suite. D10's "B integrates while A is still running, and A's next step is not delayed" and "a run that finds the lock taken waits and re-checks each tick" need the integrate step to run across ticks. The method is yours; the step row's crash rule must hold: an `integrate` steps row stays at `intent` until its result is emitted, and a restart runs it again (as today).
- **Integrate-only** (spec D10): a parked spec whose open wait has step `integrate`, or whose `awaiting_you` event's `prev_state` is `integrating`. Put the test in one function `integrateOnly(spec)` in `core.js`; Task 9 extends it with D12's `pr_watch` step. `holder()` skips a spec for which it is true while that spec integrates. Every other answer keeps today's `answer_held` rule.
- **Interface later tasks rely on** (keep these names; add others freely):
  - `engine/lib/engine/locks.js`: `take(db, name, holder, now) -> boolean` (one `BEGIN IMMEDIATE` transaction; true when taken or already held by `holder`), `release(db, name, holder)`, `clearAll(db)`, `expire(db, maxAgeS, now) -> rows cleared`, `holderOf(db, name) -> {holder, taken_at} | null`. Lock names `suite` and `main`. A `locks(name TEXT PRIMARY KEY, holder TEXT, taken_at REAL)` table in `db.js`'s SCHEMA. Locks are not replayed by `engine rebuild` (runtime state only; say so in a comment).
  - `integrate.run(ctx, spec)` and `integrate.runTests(ctx, cwd, ...)` return Promises. `runTests` takes the `suite` lock for its whole run; the merge step and the post-merge run hold the `main` lock from the merge to the end of the post-merge run. `ctx` carries `sleep()` (one tick pause, the core's `opts.sleep`/`tickMs`) and `now()`, which a lock wait uses to re-check each tick.
  - While waiting for a lock, a `lock_wait` event for the waiting spec with text `waiting for the test lock (<holder spec>)` (or `waiting for the main lock (<holder spec>)`), once per wait; `engine status` shows that text on the waiting spec's line while it waits.
  - `engine start` (core start) calls `locks.clearAll`; a lock older than `TEST_TIMEOUT + 10 min` is cleared by `locks.expire` each tick, with a `lock_expired` event naming the lock and its holder.
- The lead is not covered (spec D10): `engine done` takes no lock (it runs no suite today, checked in `cli.js cmdDone`).
- Existing callers of `integrate.run` (core.js, `engine/test/engine_integrate.test.js`, 18 call sites) are updated to await it; no behaviour of the existing tests changes.
- Do not change `spec_driven.js` (Task 8 owns it) nor the integrate outcome strings.

**Acceptance Criteria:**
- [ ] Spec D10, quoted: "A parked spec whose open wait has step `integrate` (…), or whose `prev_state` is `integrating`, is *integrate-only*. An answer to it is applied at once with `writeSignal`, whoever holds the turn. Every other answer keeps today's rule." — tested by the next three criteria
- [ ] Spec D10, quoted: "While such a spec integrates, it does not count as the turn holder: `holder()` (…) skips it. So the running spec, lead-run or engine-run, is not blocked by it, and it is not blocked by them."
- [ ] Spec D10, quoted: "Suite lock. At most one project test suite runs at a time, engine-wide (…). It is a lock row in the engine DB (taken in one transaction, released at the run's end or when the engine starts). A run that finds the lock taken waits and re-checks each tick. The status line says `waiting for the test lock (<spec>)`." and "Main lock. At most one merge into the main checkout at a time. (…) held from the merge to the end of the post-merge run." and "A crash leaves no stale lock: `engine start` clears both locks. A lock older than the test timeout plus 10 minutes is also cleared, with a `lock_expired` event."
- [ ] Crash resume (lead ruling R1): `steps.js` intent/done rows keep working across ticks. A test kills the engine mid-suite (stop it while the stub suite of an integrate-only `merge` spec is running, e.g. `eng.stop()` with the stub blocked on a file, or a child-process engine killed with SIGKILL), restarts it on the same DB, and the spec ends `merged` with exactly one merge commit carrying `Engine-Step: merge:<branch>@<base>` and no stale lock row; mutation: finish the `integrate` step row before the result is emitted → after the restart the spec never integrates, or merges twice, and the test fails
- [ ] Fake backend, fake clock (`engine_core.test.js` or `engine_schedule_core.test.js`): spec A runs and holds the turn; spec B is parked at step `integrate`; `engine signal B approve` is applied at once (a `signal` event for B, no `answer_held`); B's integrate starts while A is running, and A's next job is dispatched on the same tick it would have been without B (compare the tick of A's dispatch with and without B's integrate pending)
- [ ] A spec parked at another step (e.g. `architect:…` or `core:gate:…`) while A holds the turn still gets `answer_held`
- [ ] A spec parked by `core:integrate` (prev_state `integrating`, e.g. the live checkout was dirty) is integrate-only too
- [ ] Two integrate-only specs approved together: their suites (a stub `test` command that appends `S <spec> <time>` and `E <spec> <time>` to one log and sleeps) never overlap, and the second spec has a `lock_wait` event `waiting for the test lock (<first spec>)`; mutation: drop the lock → the intervals overlap and the test fails
- [ ] Two merges never overlap the main lock: the second merge waits until the first post-merge run ends (`waiting for the main lock (<spec>)`)
- [ ] A lock row left by a killed engine (inserted directly) is gone after `core.start`; a lock older than TEST_TIMEOUT + 10 min is cleared on a tick with one `lock_expired` event
- [ ] `engine status` prints `waiting for the test lock (<spec>)` for a spec whose run waits
- [ ] `engine_integrate.test.js` passes with every `integrate.run` awaited
- [ ] The full engine suite passes: `cd engine && npm test` → `# fail 0` (rerun `engine_resume.test.js` alone before calling it red; shared-context gotcha)

**Verify:** `cd engine && node --test test/engine_locks.test.js test/engine_core.test.js test/engine_integrate.test.js test/engine_schedule_core.test.js` → `# fail 0`

```json:metadata
{"files": ["engine/lib/engine/locks.js", "engine/lib/engine/db.js", "engine/lib/engine/integrate.js", "engine/lib/engine/core.js", "engine/lib/engine/cli.js", "engine/test/engine_locks.test.js", "engine/test/engine_core.test.js", "engine/test/engine_integrate.test.js", "engine/test/engine_schedule_core.test.js"], "verifyCommand": "cd engine && node --test test/engine_locks.test.js test/engine_core.test.js test/engine_integrate.test.js test/engine_schedule_core.test.js", "acceptanceCriteria": ["Spec D10, quoted: \"A parked spec whose open wait has step `integrate` (…), or whose `prev_state` is `integrating`, is *integrate-only*. An answer to it is applied at once with `writeSignal`, whoever holds the turn. Every other answer keeps today's rule.\" — tested by the next three criteria", "Spec D10, quoted: \"While such a spec integrates, it does not count as the turn holder: `holder()` (…) skips it. So the running spec, lead-run or engine-run, is not blocked by it, and it is not blocked by them.\"", "Spec D10, quoted: \"Suite lock. At most one project test suite runs at a time, engine-wide (…). It is a lock row in the engine DB (taken in one transaction, released at the run's end or when the engine starts). A run that finds the lock taken waits and re-checks each tick. The status line says `waiting for the test lock (<spec>)`.\" and \"Main lock. At most one merge into the main checkout at a time. (…) held from the merge to the end of the post-merge run.\" and \"A crash leaves no stale lock: `engine start` clears both locks. A lock older than the test timeout plus 10 minutes is also cleared, with a `lock_expired` event.\"", "Crash resume (lead ruling R1): `steps.js` intent/done rows keep working across ticks. A test kills the engine mid-suite (stop it while the stub suite of an integrate-only `merge` spec is running, e.g. `eng.stop()` with the stub blocked on a file, or a child-process engine killed with SIGKILL), restarts it on the same DB, and the spec ends `merged` with exactly one merge commit carrying `Engine-Step: merge:<branch>@<base>` and no stale lock row; mutation: finish the `integrate` step row before the result is emitted → after the restart the spec never integrates, or merges twice, and the test fails", "Fake backend, fake clock (`engine_core.test.js` or `engine_schedule_core.test.js`): spec A runs and holds the turn; spec B is parked at step `integrate`; `engine signal B approve` is applied at once (a `signal` event for B, no `answer_held`); B's integrate starts while A is running, and A's next job is dispatched on the same tick it would have been without B (compare the tick of A's dispatch with and without B's integrate pending)", "A spec parked at another step (e.g. `architect:…` or `core:gate:…`) while A holds the turn still gets `answer_held`", "A spec parked by `core:integrate` (prev_state `integrating`, e.g. the live checkout was dirty) is integrate-only too", "Two integrate-only specs approved together: their suites (a stub `test` command that appends `S <spec> <time>` and `E <spec> <time>` to one log and sleeps) never overlap, and the second spec has a `lock_wait` event `waiting for the test lock (<first spec>)`; mutation: drop the lock → the intervals overlap and the test fails", "Two merges never overlap the main lock: the second merge waits until the first post-merge run ends (`waiting for the main lock (<spec>)`)", "A lock row left by a killed engine (inserted directly) is gone after `core.start`; a lock older than TEST_TIMEOUT + 10 min is cleared on a tick with one `lock_expired` event", "`engine status` prints `waiting for the test lock (<spec>)` for a spec whose run waits", "`engine_integrate.test.js` passes with every `integrate.run` awaited", "The full engine suite passes: `cd engine && npm test` → `# fail 0` (rerun `engine_resume.test.js` alone before calling it red; shared-context gotcha)"], "modelTier": "frontier"}
```

### Task 8: test logs, one rerun alone, evidence in asks

**Goal:** Every merge test run keeps its output in `<engine dir>/logs/<spec slug>-tests-<before|after|rerun>-<ts>.log`; a red run whose output has all.zsh's `FAIL <n>/<total>:` line is rerun once with only those jobs (`--job`), under the suite lock: green counts as passed and records a `flake` event, red parks with the evidence; the `tests_red_before` question and the `tests_red_after_merge` finding name the command, rc, failing jobs, rerun result, log paths and recommendation, under 1500 characters.

**Decisions:** D2, D11 (engine part), D13 (tests_red parks)

**Files:**
- Create: `engine/lib/engine/evidence.js`
- Create: `engine/test/engine_evidence.test.js`
- Modify: `engine/lib/engine/integrate.js`
- Modify: `engine/lib/engine/strategy/spec_driven.js`
- Modify: `engine/lib/engine/core.js`
- Modify: `engine/lib/engine/policy.js`
- Modify: `engine/test/engine_integrate.test.js`
- Modify: `engine/test/engine_strategy.test.js`
- Modify: `engine/test/engine_core.test.js`

**Acceptance Criteria:**
- [ ] `runTests` resolves to `{ok, command, rc, log, tail, output}` (`tail` = last 40 lines; `output` kept in memory only); the log file holds the stub suite's stdout and stderr; logs in `<engine dir>/logs` older than 14 days are deleted when the engine starts (`core.start`), newer ones stay
- [ ] A red pre-merge and a red post-merge run each leave a log file with the stub's output, and the integrate result (and the `integrated` event) carries `command`, `rc`, `log`, `failed` and `rerun`
- [ ] Stub suite printing `FAIL 1/3: zsh/test_x.zsh` and a stub rerun that passes: integrate merges, one `flake` event `{phase: "before", jobs: ["zsh/test_x.zsh"], logs: [<before log>, <rerun log>]}`, and the rerun command was `<test_rerun> --job 'zsh/test_x.zsh'`; mutation: skip the rerun → the spec parks and the test fails
- [ ] Same with a red rerun: parks with a question containing `rerun: still red alone (<rerun log>)` and both log paths
- [ ] Output with no `FAIL n/total` line: parks with `rerun: no rerun: no FAIL line in the output`, and the question lists the output's last 10 lines
- [ ] A red post-merge run whose rerun passes records a `flake` with phase `after` and the outcome stays `merged` (the merge stays in place)
- [ ] `test_rerun` in `engine.json`: used as given; `null` disables the rerun; when the key is absent the default `zsh tools/tests/all.zsh {jobs}` applies only if the `test` command runs `tools/tests/all.zsh`, else no rerun (`no rerun: no test_rerun command`). This repo's engine.json is NOT edited (an edit changes the policy hash and parks running specs)
- [ ] `engine_strategy.test.js`: an `integrated` event `tests_red_before` with these fields parks with `evidence.question(TESTS_RED_BEFORE, d, SITE_RECS.tests_red)`; `engine_core.test.js`: the architect brief for `tests_red_after_merge` names the failing job and the log path
- [ ] `evidence.js` tests (5) pass: summary line parse, FAIL-line names else last 10 lines, quoted `--job` args, the question text, and ≤ 1500 characters with 300 jobs (`… and N more`)

**Verify:** `cd engine && node --test test/engine_evidence.test.js test/engine_integrate.test.js test/engine_strategy.test.js test/engine_core.test.js` → `# fail 0`

**Steps:**

Builds on Task 7's async `runTests` and locks (Global Constraints, Interfaces). The pure helpers are given whole and were run by the plan author (5 pass); the integrate wiring is a pattern to fit Task 7's code.

- [ ] **Step 1: Add `evidence.js` and its tests** (run: `cd engine && node --test test/engine_evidence.test.js` → `# pass 5`).

````diff
diff --git a/engine/lib/engine/evidence.js b/engine/lib/engine/evidence.js
new file mode 100644
index 0000000..ddbb2d3
--- /dev/null
+++ b/engine/lib/engine/evidence.js
@@ -0,0 +1,59 @@
+"use strict";
+// The evidence an ask carries (engine queue fixes D2, D11, D13): the failing jobs of a project test run, the one rerun's
+// result, the log paths and the recommendation, in one question under QUESTION_MAX characters (one Discord message).
+// Pure: no I/O.
+
+const QUESTION_MAX = 1500;
+const SUMMARY = /^FAIL (\d+)\/(\d+): (.*)$/;
+const JOB_LINE = /^FAIL (\S+) \(\d+s\)/;
+
+// The job names of all.zsh's final `FAIL <n>/<total>: <a>, <b>` line, or null when the output has none.
+function summaryJobs(output) {
+  const line = String(output || "").split("\n").map((l) => l.trim()).reverse().find((l) => SUMMARY.test(l));
+  if (!line) return null;
+  const names = SUMMARY.exec(line)[3].split(", ").map((s) => s.trim()).filter(Boolean);
+  return names.length ? names : null;
+}
+
+// The failing jobs for a question: the `FAIL <name> (<s>s)` lines of all.zsh, else the output's last 10 lines.
+function failing(output) {
+  const lines = String(output || "").split("\n");
+  const names = [...new Set(lines.map((l) => JOB_LINE.exec(l.trim())).filter(Boolean).map((m) => m[1]))];
+  return names.length ? { jobs: names } : { tail: lines.filter((l) => l.trim()).slice(-10) };
+}
+
+// The rerun command for the failed jobs: `{jobs}` becomes `--job <name>` per job (names single-quoted for zsh -c).
+const quote = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;
+const rerunArgv = (template, jobs) => String(template).replace("{jobs}", jobs.map((j) => `--job ${quote(j)}`).join(" "));
+
+// The park question: `base`, then what failed, the rerun, the logs and the recommendation. d = {command, rc, log,
+// failed: {jobs}|{tail}, rerun: {state: "still_red", log} | {state: "none", why}}; rec = {option, why, confidence}.
+function question(base, d, rec) {
+  const parts = [base];
+  if (d.command) parts.push(`command: ${d.command} (rc ${d.rc === undefined || d.rc === null ? "none" : d.rc})`);
+  const f = d.failed || {};
+  const logs = [d.log, d.rerun && d.rerun.log].filter(Boolean);
+  const rerun = !d.rerun ? null : d.rerun.state === "still_red" ? `rerun: still red alone (${d.rerun.log})` : `rerun: no rerun: ${d.rerun.why}`;
+  const tailParts = [rerun, logs.length ? `logs: ${logs.join(", ")}` : null,
+    rec ? `I recommend ${rec.option} (${rec.confidence}): ${rec.why}` : null].filter(Boolean);
+  const room = QUESTION_MAX - [...parts, ...tailParts].join(" — ").length - 3 - "failing: ".length;
+  let what = "";
+  if (f.jobs) {
+    const kept = [];
+    for (const j of f.jobs) {
+      const more = f.jobs.length - kept.length - 1;
+      const next = [...kept, j].join(", ") + (more > 0 ? `, … and ${more} more` : "");
+      if (next.length > room) break;
+      kept.push(j);
+    }
+    const rest = f.jobs.length - kept.length;
+    what = `failing: ${kept.join(", ")}${rest ? `${kept.length ? ", " : ""}… and ${rest} more` : ""}`;
+  } else if (f.tail) {
+    what = `last lines: ${f.tail.join(" | ")}`;
+    if (what.length > room + "failing: ".length) what = `${what.slice(0, Math.max(0, room + "failing: ".length - 1))}…`;
+  }
+  const out = [...parts, ...(what ? [what] : []), ...tailParts].join(" — ");
+  return out.length > QUESTION_MAX ? `${out.slice(0, QUESTION_MAX - 1)}…` : out;
+}
+
+module.exports = { QUESTION_MAX, summaryJobs, failing, rerunArgv, question };
diff --git a/engine/test/engine_evidence.test.js b/engine/test/engine_evidence.test.js
new file mode 100644
index 0000000..8fe6d1a
--- /dev/null
+++ b/engine/test/engine_evidence.test.js
@@ -0,0 +1,43 @@
+"use strict";
+// engine queue fixes D2, D11, D13: the pure evidence helpers (engine/lib/engine/evidence.js).
+const test = require("node:test");
+const assert = require("node:assert/strict");
+const ev = require("../lib/engine/evidence");
+
+const ALL = ["tests: 900", "FAIL zsh/test_a.zsh (12s) /s/test-logs/r/zsh/test_a.zsh.log", "noise", "FAIL engine (130s) /s/test-logs/r/engine.log",
+  "slowest:", "run dir kept: /tmp/tc-all.x", "FAIL 2/178: zsh/test_a.zsh, engine"].join("\n");
+
+test("summaryJobs: the names of the final FAIL n/total line; null without one", () => {
+  assert.deepEqual(ev.summaryJobs(ALL), ["zsh/test_a.zsh", "engine"]);
+  assert.equal(ev.summaryJobs("ok\nnot ok 3 - x\n"), null);
+  assert.equal(ev.summaryJobs(""), null);
+});
+
+test("failing: the FAIL <name> (<s>s) lines, else the last 10 lines", () => {
+  assert.deepEqual(ev.failing(ALL), { jobs: ["zsh/test_a.zsh", "engine"] });
+  const plain = Array.from({ length: 15 }, (_, i) => `line ${i + 1}`).join("\n");
+  assert.deepEqual(ev.failing(plain), { tail: Array.from({ length: 10 }, (_, i) => `line ${i + 6}`) });
+});
+
+test("rerunArgv: {jobs} becomes one quoted --job per name", () => {
+  assert.equal(ev.rerunArgv("zsh tools/tests/all.zsh {jobs}", ["engine", "zsh/it's.zsh"]), "zsh tools/tests/all.zsh --job 'engine' --job 'zsh/it'\\''s.zsh'");
+});
+
+test("question: names the jobs, the rerun, the logs and the recommendation", () => {
+  const rec = { option: "approve", why: "approve runs the project tests again", confidence: "low" };
+  const q = ev.question("project tests are red before the merge", { command: "zsh tools/tests/all.zsh", rc: 1, log: "/e/logs/a-tests-before-1.log",
+    failed: { jobs: ["engine"] }, rerun: { state: "still_red", log: "/e/logs/a-tests-rerun-2.log" } }, rec);
+  assert.equal(q, "project tests are red before the merge — command: zsh tools/tests/all.zsh (rc 1) — failing: engine — rerun: still red alone (/e/logs/a-tests-rerun-2.log)"
+    + " — logs: /e/logs/a-tests-before-1.log, /e/logs/a-tests-rerun-2.log — I recommend approve (low): approve runs the project tests again");
+  const none = ev.question("b", { command: "c", rc: 2, log: "/l", failed: { tail: ["x", "y"] }, rerun: { state: "none", why: "no FAIL line in the output" } }, rec);
+  assert.ok(none.includes("last lines: x | y") && none.includes("rerun: no rerun: no FAIL line in the output"), none);
+});
+
+test("question: stays under 1500 characters with 300 failing jobs, and says how many it left out", () => {
+  const jobs = Array.from({ length: 300 }, (_, i) => `zsh/test_some_long_name_${i}.zsh`);
+  const q = ev.question("project tests are red before the merge", { command: "zsh tools/tests/all.zsh", rc: 1, log: "/l/a.log", failed: { jobs },
+    rerun: { state: "still_red", log: "/l/b.log" } }, { option: "approve", why: "w", confidence: "low" });
+  // mutation: drop the room check (list every job) -> over 1500
+  assert.ok(q.length <= ev.QUESTION_MAX, String(q.length));
+  assert.match(q, /… and \d+ more — rerun: still red alone \(\/l\/b\.log\) — logs: \/l\/a\.log, \/l\/b\.log — I recommend approve/);
+});
````

- [ ] **Step 2: Write the failing integrate tests** in `engine_integrate.test.js`, reusing its `setup()` (stub `tmux-ctl`, scratch repos). Make the stub suite a script whose behaviour a file controls, e.g. `engine.json` `{"test": "sh <root>/suite.sh", "test_rerun": "sh <root>/rerun.sh {jobs}"}`, where `suite.sh` prints 40 noise lines then `FAIL zsh/test_x.zsh (3s) /x.log` and `FAIL 1/3: zsh/test_x.zsh`, exits 1, and `rerun.sh` appends `$@` to `<root>/rerun.args` and exits per `<root>/rerun_rc`. Cases: the six integrate criteria above. Run: expected failures (no log, no rerun).
- [ ] **Step 3: `policy.loadConfig`** returns `test_rerun` (rule in the criteria) and keeps `raw` as is:

```js
const ALL_ZSH = /(^|\s|\/)tools\/tests\/all\.zsh(\s|$)/;
const testRerun = (j) => (j.test_rerun !== undefined ? j.test_rerun : (j.test && ALL_ZSH.test(j.test) ? "zsh tools/tests/all.zsh {jobs}" : null));
// in loadConfig's return: test_rerun: testRerun(j); the ENOENT branch: test_rerun: null
```

- [ ] **Step 4: `integrate.js`.** `runTests(ctx, cwd, spec, phase)` writes the log (`path.join(paths.engineDir(), "logs", `${paths.specSlug(spec.id)}-tests-${phase}-${Date.now()}.log`)`, stdout then stderr) and resolves `{ok, command, rc, log, tail, output}`. Then one wrapper used by both the pre-merge and the post-merge call:

```js
// One red run gets one rerun of its failed jobs alone (D11); returns the run that decides, with `rerun` evidence when red.
async function testsWithRerun(ctx, cwd, spec, phase) {
  const first = await runTests(ctx, cwd, spec, phase);
  if (first.ok) return first;
  const red = (rerun) => ({ ...first, failed: evidence.failing(first.output), rerun });
  const tpl = loadConfig(ctx.repo).test_rerun;
  if (!tpl) return red({ state: "none", why: "no test_rerun command" });
  const jobs = evidence.summaryJobs(first.output);
  if (!jobs) return red({ state: "none", why: "no FAIL line in the output" });
  const again = await runCommand(ctx, cwd, spec, "rerun", evidence.rerunArgv(tpl, jobs));   // under the suite lock, like runTests
  if (again.error) return red({ state: "none", why: `the rerun did not start: ${again.error}` });
  if (!again.ok) return red({ state: "still_red", log: again.log, rc: again.rc });
  db_.event(ctx.db, { spec: spec.id, kind: "flake", ts: nowOf(ctx), phase, jobs, logs: [first.log, again.log], text: `flaky: ${jobs.join(", ")}` });
  return { ...again, ok: true, flake: { jobs, logs: [first.log, again.log] } };
}
```

`runIntegrate` returns `{outcome: "tests_red_before", command, rc, log, failed, rerun}` and `{outcome: "tests_red", merge, command, rc, log, failed, rerun}` (no `output`: it is not stored in events).
- [ ] **Step 5: `core.js`.** The `integrated` emit passes `command, rc, log, failed, rerun` through (only when present). The `tests_red_after_merge` finding in `architectBrief` appends `evidence.question("The project tests are red after the merge (merge commit …)", lastOf("integrated"), null)`. `start()` deletes `<engine dir>/logs/*.log` older than 14 days (mtime), best effort.
- [ ] **Step 6: `spec_driven.js` `onIntegrated`:** `tests_red_before` parks with `question: evidence.question(TESTS_RED_BEFORE, d, policy.SITE_RECS.tests_red)` (require `../policy` and `../evidence`; both pure). `onSignal`'s deny outcome keeps the short `denied: project tests are red before the merge`. Add the strategy test.
- [ ] **Step 7: Run the Verify command**, then `cd engine && npm test` once (expected `# fail 0`).
- [ ] **Step 8: Commit** the task's files path-scoped, `git commit -m "feat(engine): keep merge test logs, rerun red jobs alone once, put the evidence in the ask" -- <files>`; end the message with the attribution trailer your harness specifies.

```json:metadata
{"files": ["engine/lib/engine/evidence.js", "engine/test/engine_evidence.test.js", "engine/lib/engine/integrate.js", "engine/lib/engine/strategy/spec_driven.js", "engine/lib/engine/core.js", "engine/lib/engine/policy.js", "engine/test/engine_integrate.test.js", "engine/test/engine_strategy.test.js", "engine/test/engine_core.test.js"], "verifyCommand": "cd engine && node --test test/engine_evidence.test.js test/engine_integrate.test.js test/engine_strategy.test.js test/engine_core.test.js", "acceptanceCriteria": ["`runTests` resolves to `{ok, command, rc, log, tail, output}` (`tail` = last 40 lines; `output` kept in memory only); the log file holds the stub suite's stdout and stderr; logs in `<engine dir>/logs` older than 14 days are deleted when the engine starts (`core.start`), newer ones stay", "A red pre-merge and a red post-merge run each leave a log file with the stub's output, and the integrate result (and the `integrated` event) carries `command`, `rc`, `log`, `failed` and `rerun`", "Stub suite printing `FAIL 1/3: zsh/test_x.zsh` and a stub rerun that passes: integrate merges, one `flake` event `{phase: \"before\", jobs: [\"zsh/test_x.zsh\"], logs: [<before log>, <rerun log>]}`, and the rerun command was `<test_rerun> --job 'zsh/test_x.zsh'`; mutation: skip the rerun → the spec parks and the test fails", "Same with a red rerun: parks with a question containing `rerun: still red alone (<rerun log>)` and both log paths", "Output with no `FAIL n/total` line: parks with `rerun: no rerun: no FAIL line in the output`, and the question lists the output's last 10 lines", "A red post-merge run whose rerun passes records a `flake` with phase `after` and the outcome stays `merged` (the merge stays in place)", "`test_rerun` in `engine.json`: used as given; `null` disables the rerun; when the key is absent the default `zsh tools/tests/all.zsh {jobs}` applies only if the `test` command runs `tools/tests/all.zsh`, else no rerun (`no rerun: no test_rerun command`). This repo's engine.json is NOT edited (an edit changes the policy hash and parks running specs)", "`engine_strategy.test.js`: an `integrated` event `tests_red_before` with these fields parks with `evidence.question(TESTS_RED_BEFORE, d, SITE_RECS.tests_red)`; `engine_core.test.js`: the architect brief for `tests_red_after_merge` names the failing job and the log path", "`evidence.js` tests (5) pass: summary line parse, FAIL-line names else last 10 lines, quoted `--job` args, the question text, and ≤ 1500 characters with 300 jobs (`… and N more`)"], "modelTier": "standard"}
```

### Task 9: every mr spec merges when its checks are green

**Goal:** After `mr_create`, a GitHub `mr` spec watches `gh pr checks <url> --json name,state,bucket` at most once a minute and runs `gh pr merge <url> --merge` when every check is `pass`/`skipping` (or none is reported), parks on `fail`/`cancel`, on pending past `pr_watch_timeout_min` and on a refused merge, pulls the main checkout under the main lock when it is clean and on the target, and ends with `merged <sha> (PR #<n>)`; GitLab sets `glab mr merge <url> --auto-merge --yes` once; the watch is integrate-only and survives a crash without merging twice.

**Decisions:** D12, D13 (pr parks)

**Files:**
- Modify: `engine/lib/engine/integrate.js`
- Modify: `engine/lib/engine/core.js`
- Modify: `engine/lib/engine/steps.js`
- Modify: `engine/lib/engine/policy.js`
- Create: `engine/test/engine_pr_watch.test.js`
- Modify: `engine/test/engine_core.test.js`

**Constraints:**
- **gh facts (probe P2, `gh pr checks --help`, gh 2.102.0, offline):** `--json` fields are `bucket, completedAt, description, event, link, name, startedAt, state, workflow`; `bucket` is one of `pass`, `fail`, `pending`, `skipping`, `cancel`; exit code 8 means checks pending, so a nonzero exit with JSON on stdout is still an answer (parse stdout first). With no checks gh prints `no checks reported on the '<branch>' branch` and exits 1: treat a stderr matching `/no checks reported/` as "no checks" (merge). `gh pr merge --merge` merges with a merge commit. `gh pr view --json` has `state`, `number`, `mergeCommit` (`mergeCommit.oid` is the sha). `glab mr merge --help` (glab 1.121.0): `--auto-merge` (default true) and `-y --yes`.
- **Tests use a PATH-shimmed `gh` script** (the existing `setup()` in `engine_integrate.test.js` already shims `gh`/`glab` through `ctx.env.PATH`): it logs argv and answers from files (`checks.json`, `checks_rc`, `view.json`, `merge_rc`, `merge_err`), never the network.
- **Steps (crash safety):** `pr_merge:<spec>` is a `steps.run` row around `gh pr merge`; inside it, first `gh pr view <url> --json state,number,mergeCommit`: `MERGED` finishes the step with that sha and does not merge. Add `CHECKS.pr_merge` to `steps.js` (the same view: `MERGED` → done, `OPEN` → not_done, else unknown) so `reconcile` after a kill knows. The watch itself is a `pr_watch:<spec>` row at intent while watching (done when it decides); `CHECKS.pr_watch` answers `not_done` (the integrate step re-runs it). `mr_automerge:<spec>` wraps the glab call.
- **Integrate-only:** extend Task 7's `integrateOnly(spec)`: a spec with a `pr_watch` row at intent holds no turn, and an answer to a park raised from the watch is applied at once.
- **Parks** come back from integrate as `{outcome: "parked", question, recommendation, options}`; `core.js` passes `options` to `park()` (today it drops them). Options `approve|fail`. Questions (D13, through `evidence.question` where it fits, under 1500 characters): `checks red on <url>: <check names>`, `checks still pending after <n> min on <url>`, `gh pr merge refused on <url>: <last line>`. New `SITE_RECS` entries `pr_red` (approve, "approve watches the checks again after a re-run in CI", low), `pr_pending` (approve, "approve watches the checks for another <n> minutes", medium), `pr_refused` (approve, "approve tries the merge again once the PR is mergeable", low). Note: a SITE_RECS change changes the policy hash; specs running at the upgrade get one `core:policy` park (approve restamps), as for any rules change.
- **Pull:** after a GitHub merge, under the `main` lock: `liveCheckoutBusy(ctx)` null and `HEAD` on the target → `git -C <repo> pull --no-rebase origin <target>`; else nothing moves and the outcome gets `; local main not pulled: <reason>`. No post-merge suite run (the PR's checks were it).
- **Clock:** "at most once a minute" and the timeout use `ctx.now()` and `ctx.sleep()` (Task 7), so a fake clock drives the tests; `pr_watch_timeout_min` comes from `engine.json` (default 60).

**Acceptance Criteria:**
- [ ] Stub gh, all checks `pass`/`skipping`: `gh pr merge <url> --merge` is called once, the outcome is `merged <sha> (PR #<n>)` with the stub's `mergeCommit.oid` and `number`
- [ ] No checks reported (stderr `no checks reported…`, rc 1): merges too
- [ ] A `fail` check named `ci/test`: parks with `checks red on <url>: ci/test`, options `approve|fail`; approve watches again (a second `gh pr checks` call)
- [ ] Pending (rc 8) past a 1-minute `pr_watch_timeout_min` on the fake clock: parks with `checks still pending after 1 min on <url>`; checks are polled at most once per 60 s of fake time
- [ ] `gh pr merge` exiting 1 with `X is not mergeable: the merge commit cannot be cleanly created`: parks naming that last line
- [ ] Crash after `gh pr merge` (the step left at intent, the stub's `view.json` now `MERGED`), then restart: `reconcile`/the step reads MERGED, completes, and `gh pr merge` was called exactly once in total
- [ ] A dirty main checkout: the merge happens on GitHub, the local main is not moved (`HEAD` unchanged) and the outcome ends with `local main not pulled: dirty`; a clean one on main runs `git pull --no-rebase origin main` (the bare `origin` of `setup()` holds the merge)
- [ ] GitLab remote: `glab mr merge <url> --auto-merge --yes` once; outcome `mr <url> (auto-merge set)`; a second integrate run does not call it again
- [ ] `engine_core.test.js`: a spec in `pr_watch` does not hold the turn while another spec runs (the other's job dispatches); an approve to its park is applied at once

**Verify:** `cd engine && node --test test/engine_pr_watch.test.js test/engine_integrate.test.js test/engine_core.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1: Probe** `gh pr checks --help`, `gh pr view --help`, `gh pr merge --help`, `glab mr merge --help` once (offline) and confirm the facts in Constraints; note any difference in the report before coding.
- [ ] **Step 2: Write `engine_pr_watch.test.js`** (copy `setup()` from `engine_integrate.test.js`: the differences are the `gh` stub, which answers from files instead of echoing a URL, and `integration: "mr"` with `push: 1` and a `github.com` remote URL for the gh cases, `gitlab.com` for glab). One test per criterion; each names its mutation (e.g. drop the MERGED check → `gh pr merge` logged twice). Run: failures.
- [ ] **Step 3: Implement** `prWatch(ctx, spec, url)` in `integrate.js`, called from `runIntegrate`'s `mr` branch after `doMr` for GitHub URLs, as a loop over `checksOf(ctx, url)` → `"merge" | "wait" | {red: [names]}`, awaiting `ctx.sleep()` until 60 s of `ctx.now()` passed between polls, and the timeout from the watch's start (stored in the `pr_watch` row's facts so a restart keeps it). Then `prMerge` (the `pr_merge` step), then the pull under the main lock.
- [ ] **Step 4: Wire** the `options` pass-through in `core.js` `act()`, `integrateOnly`, `steps.CHECKS.pr_merge` / `pr_watch`, `SITE_RECS`, `pr_watch_timeout_min` in `loadConfig`.
- [ ] **Step 5: Run the Verify command**, then `cd engine && npm test` (expected `# fail 0`).
- [ ] **Step 6: Commit** path-scoped, `git commit -m "feat(engine): mr specs merge when their checks are green" -- <files>`; end the message with the attribution trailer your harness specifies.

```json:metadata
{"files": ["engine/lib/engine/integrate.js", "engine/lib/engine/core.js", "engine/lib/engine/steps.js", "engine/lib/engine/policy.js", "engine/test/engine_pr_watch.test.js", "engine/test/engine_core.test.js"], "verifyCommand": "cd engine && node --test test/engine_pr_watch.test.js test/engine_integrate.test.js test/engine_core.test.js", "acceptanceCriteria": ["Stub gh, all checks `pass`/`skipping`: `gh pr merge <url> --merge` is called once, the outcome is `merged <sha> (PR #<n>)` with the stub's `mergeCommit.oid` and `number`", "No checks reported (stderr `no checks reported…`, rc 1): merges too", "A `fail` check named `ci/test`: parks with `checks red on <url>: ci/test`, options `approve|fail`; approve watches again (a second `gh pr checks` call)", "Pending (rc 8) past a 1-minute `pr_watch_timeout_min` on the fake clock: parks with `checks still pending after 1 min on <url>`; checks are polled at most once per 60 s of fake time", "`gh pr merge` exiting 1 with `X is not mergeable: the merge commit cannot be cleanly created`: parks naming that last line", "Crash after `gh pr merge` (the step left at intent, the stub's `view.json` now `MERGED`), then restart: `reconcile`/the step reads MERGED, completes, and `gh pr merge` was called exactly once in total", "A dirty main checkout: the merge happens on GitHub, the local main is not moved (`HEAD` unchanged) and the outcome ends with `local main not pulled: dirty`; a clean one on main runs `git pull --no-rebase origin main` (the bare `origin` of `setup()` holds the merge)", "GitLab remote: `glab mr merge <url> --auto-merge --yes` once; outcome `mr <url> (auto-merge set)`; a second integrate run does not call it again", "`engine_core.test.js`: a spec in `pr_watch` does not hold the turn while another spec runs (the other's job dispatches); an approve to its park is applied at once"], "modelTier": "standard"}
```

### Task 10: stale waits are posted again

**Goal:** A spec `awaiting_you` with an open wait, or holding an `answer_held` answer not yet applied, for 30 minutes emits `stale_wait` (feed line and lead line `[Engine] still awaiting you (<n> min): <spec>: <question>`), again every 60 minutes while it stays, never twice across a restart (last alert time on the wait row), and the tasks window's queue row of such a spec shows red with its age.

**Decisions:** D14

**Files:**
- Modify: `engine/lib/engine/core.js`
- Modify: `engine/lib/engine/db.js`
- Modify: `engine/lib/engine/lead.js`
- Modify: `engine/lib/engine/feed.js`
- Modify: `board/taskwin.py`
- Create: `engine/test/engine_stale_wait.test.js`
- Modify: `board/tests/test_taskwin_screens.py`

**Constraints:**
- **Clock:** age = `now - asked_at` for an open wait, `now - answered_at` for a held answer. First alert when age ≥ 1800 s and the wait row's `alerted_at` is null; then when `now - alerted_at` ≥ 3600 s. So alerts at 30, 90, 150 min, none at 60.
- **Row:** `waits.alerted_at REAL` via `db.js` `ADDED`; the `stale_wait` event carries the updated waits row (so `engine rebuild` reaches the same table) and `{age_min, question, text}`.
- **Where it runs:** one function in the tick (after `drainAll`), for engine-run and lead-run specs alike that are `awaiting_you`.
- **Out:** `lead.js` `TEXT.stale_wait` = the text; `feed.js` puts `stale_wait` in the decision tier and its feed text is the detail's `text` alone (no `stale_wait: ` prefix), so the bridge posts the line as written.
- **Board ("row red with its age"):** the web board has no engine spec row; the per-spec queue rows are the tasks window's queue view (`board/taskwin.py` `_queue_row`). The engine also rewrites `<engine dir>/<project>.stale.json` = `{"<spec id>": {"since": <ts>, "min": <n>}}` on each tick whose set changed (`{}` when none, atomic rename). `_ctx` reads it for the project (`planview.project_of`), and `_queue_row` of a queue task whose spec (`taskwin_state.spec_of(subject)`, compared with and without `#part`) is in it draws its label red and adds `awaiting you <n> min` in red on the right. A missing or bad file changes nothing.
- `quiet_hours` does not exist yet: alerts always post (spec D14).

**Acceptance Criteria:**
- [ ] Fake clock: an open wait asked at t0 posts `stale_wait` at t0+30 min (text `[Engine] still awaiting you (30 min): <spec>: <question>`), again at t0+90 min, none at t0+60 min; mutation: compare with `asked_at` instead of `alerted_at` for the repeat → an alert at 60 min
- [ ] Restart (`eng.stop()` and a new `core.start` on the same DB) at t0+31 min after the 30-min alert: no second alert before t0+90 min
- [ ] A held answer (`answer_held` while another spec holds the turn): same 30/90 schedule from `answered_at`
- [ ] The feed line of a `stale_wait` has tier `decision` and text exactly the `[Engine] still awaiting you …` string; the lead line is the same text
- [ ] `<engine dir>/<project>.stale.json` is written atomically (a `.tmp` file in the same dir, then `rename`; lead ruling R2) and lists the spec with its minutes while stale; once the wait is answered (or the held answer applied) the spec's entry is removed (the file holds `{}` when none is left); the test reads the file after each step and checks no `.tmp` is left behind
- [ ] `test_taskwin_screens.py`: a queue task `Plan & run: <spec>` with a stale.json entry renders its row with the red style and `awaiting you 45 min`; without the file the row is unchanged

**Verify:** `cd engine && node --test test/engine_stale_wait.test.js test/engine_core.test.js && cd .. && python3 -m unittest board.tests.test_taskwin_screens` → `# fail 0`, then `OK`

**Steps:**

- [ ] **Step 1: Write `engine_stale_wait.test.js`** on the fake backend and fake clock (copy the `mk()` harness of `engine_queue_report.test.js`: differences are no report hooks and a spec that parks at a user gate, which gives an open wait without a worker). Criteria 1-5, each with its mutation. Run: failures.
- [ ] **Step 2: Implement** `staleWaits()` in `core.js` (called in `tick` after `drainAll`), the `alerted_at` column, `lead.js` and `feed.js` entries, and the stale.json writer.
- [ ] **Step 3: Write the taskwin test** (look at how `test_taskwin_screens.py` builds a queue screen and reads styles), then `board/taskwin.py`: `_ctx` adds `"stale": <dict>` from the file (engine dir per `board/engine_lines.engine_dir()`), `_queue_row` adds the red label and the right-hand `awaiting you <n> min`.
- [ ] **Step 4: Run the Verify command**, then `cd engine && npm test` (expected `# fail 0`).
- [ ] **Step 5: Commit** path-scoped, `git commit -m "feat(engine): post a stale wait again and show it red in the queue view" -- <files>`; end the message with the attribution trailer your harness specifies.

```json:metadata
{"files": ["engine/lib/engine/core.js", "engine/lib/engine/db.js", "engine/lib/engine/lead.js", "engine/lib/engine/feed.js", "board/taskwin.py", "engine/test/engine_stale_wait.test.js", "board/tests/test_taskwin_screens.py"], "verifyCommand": "cd engine && node --test test/engine_stale_wait.test.js test/engine_core.test.js && cd .. && python3 -m unittest board.tests.test_taskwin_screens", "acceptanceCriteria": ["Fake clock: an open wait asked at t0 posts `stale_wait` at t0+30 min (text `[Engine] still awaiting you (30 min): <spec>: <question>`), again at t0+90 min, none at t0+60 min; mutation: compare with `asked_at` instead of `alerted_at` for the repeat → an alert at 60 min", "Restart (`eng.stop()` and a new `core.start` on the same DB) at t0+31 min after the 30-min alert: no second alert before t0+90 min", "A held answer (`answer_held` while another spec holds the turn): same 30/90 schedule from `answered_at`", "The feed line of a `stale_wait` has tier `decision` and text exactly the `[Engine] still awaiting you …` string; the lead line is the same text", "`<engine dir>/<project>.stale.json` is written atomically (a `.tmp` file in the same dir, then `rename`; lead ruling R2) and lists the spec with its minutes while stale; once the wait is answered (or the held answer applied) the spec's entry is removed (the file holds `{}` when none is left); the test reads the file after each step and checks no `.tmp` is left behind", "`test_taskwin_screens.py`: a queue task `Plan & run: <spec>` with a stale.json entry renders its row with the red style and `awaiting you 45 min`; without the file the row is unchanged"], "modelTier": "standard"}
```

### Task 11: full suites green

**Goal:** The three suites the spec's Acceptance names pass on the branch with every task merged in: `zsh tools/tests/all.zsh` (rc 0 or 4), `npm test` in `engine/`, and the board suite; each verdict read from its own summary line.

**Decisions:** Acceptance (full suites)

**Files:**
- Read: `tools/tests/all.zsh`
- Read: `engine/package.json`

**Acceptance Criteria:**
- [ ] `all.zsh`: its last lines are `ALL PASS <n> jobs in <m>m<s>s` and `rc=0`, or the same plus `SLOW: …` and `rc=4` (accepted on this machine)
- [ ] `engine`: `npm test`'s `# fail 0` line (if `engine_resume.test.js` is the only red file under load, rerun it alone: shared-context gotcha; report both runs)
- [ ] board: `python3 -m unittest discover -s board/tests` ends with `OK` (if only `PaneStatusTest` is red, rerun it alone; after Task 6 it should not be)
- [ ] No verdict is read through `| tail` or a `;` chain's last exit code: each command ends with `; echo rc=$?` and nothing after it
- [ ] The report lists the three summary lines verbatim

**Verify:** `zsh tools/tests/all.zsh; echo rc=$?` → `ALL PASS …` then `rc=0` (or `SLOW: …` then `rc=4`)

**Steps:**

- [ ] **Step 1:** `tmux-ctl run -t 1800 tests "zsh tools/tests/all.zsh; echo rc=\$?"` and read the `ALL PASS`/`FAIL n/total` line and `rc=`. A red job: rerun it alone with `zsh tools/tests/all.zsh --job <name>` (Task 2) and read its kept log at the path on its `FAIL` line before deciding it is real.
- [ ] **Step 2:** `tmux-ctl run -t 900 tests "cd engine && npm test; echo rc=\$?"`; read `# fail`.
- [ ] **Step 3:** `tmux-ctl run -t 900 tests "python3 -m unittest discover -s board/tests; echo rc=\$?"`; read `Ran N tests` and `OK`.
- [ ] **Step 4:** Report the three lines. No commit (nothing changes); a red suite goes back to the task that owns the failing file.

```json:metadata
{"files": ["tools/tests/all.zsh", "engine/package.json"], "verifyCommand": "zsh tools/tests/all.zsh; echo rc=$?", "acceptanceCriteria": ["`all.zsh`: its last lines are `ALL PASS <n> jobs in <m>m<s>s` and `rc=0`, or the same plus `SLOW: …` and `rc=4` (accepted on this machine)", "`engine`: `npm test`'s `# fail 0` line (if `engine_resume.test.js` is the only red file under load, rerun it alone: shared-context gotcha; report both runs)", "board: `python3 -m unittest discover -s board/tests` ends with `OK` (if only `PaneStatusTest` is red, rerun it alone; after Task 6 it should not be)", "No verdict is read through `| tail` or a `;` chain's last exit code: each command ends with `; echo rc=$?` and nothing after it", "The report lists the three summary lines verbatim"], "modelTier": "mechanical"}
```

## Self-review

- Spec coverage: D1 T1 · D2 T8 · D3 T2 · D4 T1 · D5 T3 · D6 T4 · D7 T4 · D8 T5 · D9 T6 · D10 T7 · D11 T2 (all.zsh), T8 (engine), T3 (report line) · D12 T9 · D13 T8, T9 · D14 T10 · Acceptance full suites T11.
- Out of scope kept out: no cleanup of a live server's environment, no cap or kill-timing change, no flake list, no `engine_resume` timeout change, no question cards.
