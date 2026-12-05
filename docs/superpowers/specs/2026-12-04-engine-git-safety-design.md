# Engine git safety and enqueue follow-ups

Date: 2026-12-04 · Status: approved (user, 2026-12-04) · From ideas: engine merge-abort safety (2026-11-28), abort safety follow-ups (2026-11-28), enqueue repo check (2026-11-30), drop follow-ups (2026-11-30)

## Intent

The engine runs specs overnight in the same main checkout the user works in. It must never destroy the user's own git state: an uncommitted merge, a cherry-pick, a revert, or staged changes. Today a few failure paths run `git merge --abort` / `git revert --abort` without proving the operation is the engine's, and the pull can leave a merge behind that no outcome mentions. Separately, `engine enqueue` validates a spec against whatever repo it runs in, and the drop work of 2026-11-30 left small loose ends.

Success: no engine code path aborts or resets an operation it did not start; every foreign state halts the spec with a question; enqueue rejects a spec from another repo and accepts a subfolder-relative path.

## Goals

1. **One abort rule.** The engine runs `--abort` (merge, revert, cherry-pick) only when it can prove the in-progress operation is its own, and no user changes are staged beyond what that operation staged. Otherwise it touches nothing and parks the spec with the existing live-checkout question (`SITE_RECS.live_checkout`).
2. **Merge** (`doMerge`, `engine/lib/engine/integrate.js:255`): on a failed `git merge`, abort only when `MERGE_HEAD` exists and equals the spec branch's tip the engine passed to `git merge` (resolve the tip to a SHA before merging and merge that SHA). A refused merge (no `MERGE_HEAD`, or a different one) is left alone and parks.
3. **Revert** (`revert` / `revertMerge`, `integrate.js:666-708`): before starting, apply the same checks as the merge: the main checkout is on the target branch, `liveCheckoutBusy` is null, and none of `MERGE_HEAD`, `CHERRY_PICK_HEAD`, or a foreign `REVERT_HEAD` exists. Any of them: park, start nothing.
4. **Revert resume after a kill.** When the step row is at `intent` and `REVERT_HEAD` equals the merge SHA, the engine continues its own revert: it checks the staged tree equals what `git revert -m 1 --no-commit <sha>` produces on `HEAD` (compare `git write-tree` with a tree computed in a temporary index, or an equivalent check). Equal: commit. Different (the user staged more): park, abort nothing.
5. **Pull** (`pullTarget`, `integrate.js:415`): the pull runs after the PR merged on the remote, so it never parks the spec: the spec stays `merged`. A pull that timed out (spawn `timeout`, signal) or failed after it began a merge (hook, signing, locked ref) is reported in the outcome and the feed, naming what is left (`MERGE_HEAD` present, staged files, dirty paths from a killed fast-forward). It aborts only under goal 1's proof; otherwise it leaves the state for the user. Pre-pull refusals (dirty, `MERGE_HEAD`, other branch) are reported the same way, as today.
6. **Enqueue repo check** (`engine/lib/engine/cli.js:435-460`): the engine stores the project's repo (its git common dir) when it starts, keyed by project in its db. `enqueue` refuses a spec whose checkout has a different common dir (worktrees of the same repo pass), with `engine: enqueue: <spec> is not in <project>'s repo <path>`. Before the engine has a stored repo, enqueue records the first one it sees.
7. **Repo-relative spec paths.** `enqueue` stores the spec path relative to the checkout's top level, whatever the cwd; a subfolder-relative path with `--runner engine` is found, not queued for the lead as `no such spec file`.
8. **Drop follow-ups** (honest-rerun-drop final review):
   - name `[Engine] drop:` and `[Desk] skip:` in `claude/orchestrator.md`'s lead-line list, with what the lead does on each;
   - suppress the drop/skip stop line only when a *different* spec's ask is the active one (a resident lead with no `lead_asks` row still gets it);
   - an engine-run spec dropped while parked is finalized (metrics record, ledger archive) like any other ended spec;
   - `feed.js` classifies `spec_dropped` as progress;
   - a drop refused at drain says so: the refusal goes to the feed and `engine status`; `engine drop` does not block for the drain and prints that the result shows there (with no engine running, it says so);
   - the no-rerun result carries its log path.

9. **Dropping a red post-merge spec** (user, 2026-12-04): dropping a spec parked after its merge went red reverts that merge, then ends the spec. The revert goes through goal 3's checks; if they park, the drop waits on that park rather than leaving the red merge on `main`.

## Decisions after the builder check (lead's calls unless marked)

- **Ownership proof.** The merge step row records `HEAD` before the merge and the SHA merged. The engine's own in-progress merge is: step row at `intent` for this key, `MERGE_HEAD` equals the recorded SHA, `ORIG_HEAD` equals the recorded pre-merge `HEAD`. A user doing the identical merge in the same window is indistinguishable; accepted as residual risk. "Extra staging" in a conflicted merge = any staged path outside `git diff --name-only <pre-HEAD> <sha>`. The pull's proof is the same with `FETCH_HEAD` and the pull step's recorded `HEAD`.
- **Restart after a kill during the engine's own merge** aborts that merge under the proof above, instead of parking on "dirty".
- **The merge gains** the `CHERRY_PICK_HEAD` / `REVERT_HEAD` checks before starting (the code today checks neither).
- **Revert park is a real park.** Today `core.js:1025-1031` treats any non-`waiting` revert result as done and does not catch a throw. The revert gets a parked outcome: options `approve|fail`, holding no lock while parked. `approve` retries the revert on the next tick; `fail` ends the spec `failed`, and the outcome says the red merge is still on `main`.
- **Goal 1 vs today:** revert (`integrate.js:686`) already aborts only its own `REVERT_HEAD`; pull aborts on git's message (`integrate.js:426`); merge (`integrate.js:268`) aborts unconditionally. The work is the merge and the pull, plus making the revert's staged-tree check explicit.
- **Stored repo:** `engine start` in a different repo than the stored one refuses with both paths. `tmux-ctl engine repo <path>` resets it, allowed only when no spec is queued or running. That also corrects a wrong first enqueue.

## Non-goals

- No retry-and-wait on a foreign git state: the engine parks at once (user's choice: a silent overnight retry hides the problem).
- No change to the engine's merge strategy, locks, or PR flow.
- No Linux support work.

## Anti-goals

- Any new code path that runs `git reset`, `checkout -- .`, `stash`, `clean`, or an unproven `--abort` in the main checkout.
- A park question that does not say what state the engine found (which head file, which staged paths).

## Constraints

- Every check runs against a real git repo in tests (one real run per boundary; temp repos, not mocked git), with the race cases built explicitly: a user merge started after `liveCheckoutBusy` passed (simulate by creating `MERGE_HEAD` state before the engine's merge call), a user cherry-pick before a revert, a kill between `revert --no-commit` and `commit` with and without extra user staging, a pull killed by its timeout mid-merge.
- Tests isolate tmux and state dirs as the engine suite already does (`env -u TMUX -u TMUX_PANE`, temp `TC_STATE`).
- Engine node tests are not run in CI (`.github/workflows/test.yml`): the plan's verify steps run them locally.
- A running engine keeps its old code: the finishing step restarts the engine after merge.

## Approaches

- **A. Park at once on foreign state, abort only with proof (chosen).** Matches how a dirty checkout already parks; the user sees the question in the morning or on Discord.
- **B. Wait and retry across ticks, park after a timeout.** Fewer parks for brief user activity, but hides state overnight and adds a timer per site. Rejected by the user.
- **C. Never abort at all; always park on any failure.** Simplest, but leaves the engine's own conflicted merges in the user's checkout until someone answers. Rejected: the engine can clean up what it provably owns.

## Left to the builder

- How the staged-tree equality in goal 4 is computed (temporary index via `GIT_INDEX_FILE`, or another way with the same result).
- Where in the engine db the project repo is stored (a new table or an existing settings row), and its migration.
- Park text wording, within the anti-goal above.
- Task split and order; the drop follow-ups can be one mechanical task each or batched.
