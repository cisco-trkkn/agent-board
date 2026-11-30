# Engine: an honest rerun, `engine drop`, and no foreign-repo specs

Date: 2026-11-30. Status: draft for the user's approval. Size: a small change (short design).
Ideas: 2026-11-30 09:34 (rerun), 2026-11-30 08:54 (drop, foreign repo). Scope chosen by the user (desk, 2026-11-30): items 1 and 2 only. Merge and revert abort safety (ideas 2026-11-28 15:48 and 15:51) stay parked.

## Why

Two things stuck the 2026-11-24 queue on 2026-11-30:

- Each of the two red pre-merge cards said `rerun: still red alone`, but the rerun never ran. The engine reruns failed jobs with the branch's own `tools/tests/all.zsh … --job <name>`. Those branches predate `--job`, so all.zsh printed its usage line and exited 2, and the engine read that as "still red".
- A lead-run plan from another repo (`/Users/francisco.ruiz/second-brain/…`) was enqueued into agent-board's engine. With no lead to run it, it held the turn for 5 days. There was no command to close it, or to close the parked specs whose PRs had already merged. The user got 30-minute "still awaiting you" reminders for work that was already done.

## Goals

1. A rerun that did not run is never reported as `still red alone`.
2. The user (or a lead acting on the user's answer) can close any spec that is not running a job, with an outcome text, without applying a pending answer.
3. `enqueue` refuses a spec path outside the project's repo.

Non-goals: merge, revert or pull abort safety; any change to how a real red rerun is judged; a Discord button for drop (the desk lead can run it on the user's answer).

## Design

**1. Honest rerun** (`engine/lib/engine/integrate.js` `testsWithRerun`, `engine/lib/engine/evidence.js`).
- A rerun is "run" only when its log shows each requested job's own result line (all.zsh prints `FAIL <job>` / `ok <job>` per job, or its summary line). Exit code 2 with all.zsh's `usage:` line, or a log naming none of the jobs, means the rerun did not run.
- Then the evidence is `rerun: {state: "none", why: "the branch's all.zsh does not take --job (usage, rc 2)"}` (or `why: "its log names none of the failed jobs"`), and the park question reads `rerun: no rerun: <why>`. That code path already exists.
- The recommendation stays the site's. The question no longer claims the jobs were re-checked.
- Approaches considered:
  - (a) rerun with main's all.zsh against the branch: rejected, because the branch's tests are the ones under judgment;
  - (b) fall back to a full second run: rejected, because it doubles a 10-25 minute suite on every red;
  - (c) honest "no rerun": chosen.

**2. `tmux-ctl engine drop <spec> --outcome "<text>"`** (`engine/lib/engine/cli.js`, `engine/lib/engine/core.js`).
- A new inbox row kind `drop`, handled in the drain like `done`, with replay through `emit`.
- Allowed when the spec is `queued`, `awaiting_you` (an open or a held answer), or a lead-run spec in `running`. Refused, with exit 1 and `engine: drop: <spec> is <state>: stop its job first`, for an engine-run spec with a running job or one that is `integrating`.
- Effect: every open or held wait of the spec is closed with answer `dropped` and its answer is not applied. The spec goes to `done` with the outcome text; the text must start with `failed`, `kept`, `merged` or `dropped`, and an empty one is refused. One event `spec_dropped` records `{outcome, by}`. The turn frees as for `done`.
- `by` is `user` from the CLI. The desk lead runs it only with the user's own answer (orchestrator rule; no new desk option).

**3. `enqueue` refuses foreign specs** (`engine/lib/engine/cli.js` `enqueue`).
- The spec path, resolved against the cwd with any `#fragment` removed, must lie inside the project repo's top level (the engine's `repo`; realpath, so symlinks are resolved). Otherwise: exit 2, `engine: enqueue: <path> is outside <repo>: enqueue it in its own project`, and no row is written.

## Acceptance

- A1. Engine tests with a stub test command:
  - a usage line and rc 2 on the rerun → the park question has `rerun: no rerun: the branch's all.zsh does not take --job` and never `still red alone`;
  - a real red rerun naming its jobs → `still red alone` as today;
  - a green rerun → `flake` as today.
- A2. `engine drop`:
  - on a parked spec with a held approve → `done` with the outcome, the approve not applied (no job created), the turn freed for the next spec;
  - on `queued` and on a lead-run `running` spec → `done`;
  - on an engine spec with a running job, and on an `integrating` spec → exit 1, nothing changed;
  - an empty outcome → refused;
  - `engine rebuild --check` returns 0 after a drop.
- A3. `enqueue` of `/tmp/x/plan.md` and of a path through a symlink leading outside the repo → exit 2, no inbox row. A path inside the repo, and one with `#part-3` → accepted.
- A4. The engine suite stays green on the touched files. Tests set scratch `TC_ENGINE_DIR`/`TC_STATE` and touch neither the real engine dir nor the live tmux server.

## Left to the builder

The exact detection of "the jobs ran" in the rerun log: match the per-job lines that `all.zsh --job` prints, checked against a real `all.zsh --job <name>` run. Also the wording of refusal messages beyond those fixed above.
