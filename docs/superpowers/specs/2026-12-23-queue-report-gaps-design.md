# Queue report gaps and the restore job's PATH: short design

Status: approved by the user on 2026-12-23 (Discord). Ideas: 2026-12-22 15:10 (two) and 2026-12-15 16:51.
Evidence: `.claude/reports/regroup-recon-3.md`.

## Why

The report after a queue run arrives incomplete. The registry part is cut off at the engine's 120 s limit, because one
plan lookup starts 1,452 git processes and takes 65 s, and each spec needs about two lookups. The sleep part is always
missing, because `awake sleeps` refuses the time format the engine sends. Apart from that, after a reboot the restore
job starts the tmux server with a PATH without `/usr/local/bin`, so test runs can use the system's Python 3.9 instead
of the user's.

## Goals

1. The queue report has its registry part, also for a 19-spec batch.
2. The queue report has its sleep part.
3. What the restore job starts finds the same `python3` as the user's shell.

Not goals: a longer engine timeout; moving the report out of the engine's tick; a faster `metrics runs` (30 s on the
largest batch); changing which plan a spec is matched to.

## Approaches

**Registry**
- **Read all plans with a handful of git calls, once per process (recommended).** Same answer, far fewer processes.
- Search the working tree and `main` first. A spec without a plan still pays for the full scan.
- Raise the timeout. The engine stands still during the call, so this makes its pauses longer.

**Sleep times**
- **`awake` accepts milliseconds (recommended).** Fixes every caller.
- The engine stops sending them. Fixes one caller.

**PATH**
- **Add `/usr/local/bin` to the scheduled jobs (recommended).** The engine's own jobs already have it, and the user's
  `python3` is there.
- Copy the user's PATH at install time. It freezes whatever that terminal happened to have.
- Start through a login shell. A slow or broken profile would then break the restore.

## Design

- `findPlan` (`engine/lib/registry/git.js`): list each local branch's plan files with one git call per branch, read
  the distinct file versions with a single `git cat-file --batch`, and keep the result for the life of the process.
  The matching and its order do not change, so `find_plan` in `board/metrics.py` stays as it is.
- `_aw_epoch` (`tools/lib/awake.zsh`): drop a fraction of a second before `Z`.
- The five schedule files (`board/restore_schedule.py`, `discover_`, `analytics_`, `dream_`, `scout_`) take their PATH
  from one shared constant, which has `/usr/local/bin` before `/usr/bin`. The installed jobs get it when they are
  installed again; the lead does that at the end, after asking.

## Done when

- For every spec of batches 2026-12-11-2 and 2026-12-21-2, the old and the new `findPlan` give the same plan.
- `registry report` for the 19-spec batch 2026-12-11-2 ends in under 60 s on this Mac, measured in a scratch copy.
- `awake sleeps 2026-12-11T10:03:11.815Z` gives the same as without `.815`, and a malformed time is still refused.
- A queue report made from a copy of the live data has both parts and no error line for them.
- With the new PATH, `zsh -c 'command -v python3'` gives `/usr/local/bin/python3`.

## Left to the builder

Where the shared constant lives and how the cache is keyed. Runs after group 1's spec; the engine can run this one.
