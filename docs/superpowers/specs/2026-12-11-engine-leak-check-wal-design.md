# Engine leak check ignores SQLite -wal/-shm files

Date: 2026-12-11 · Status: approved (user, Discord, 2026-12-11) · Idea: ideas file line 254

## Problem

`engine/test/engine_resume.test.js` snapshots the real engine state dir (`~/.local/state/agent-board/engine`) at load
(`realEngineDir()`, line ~187) and compares it in the last test ("leak check", line ~452). A live engine running
beside the suite opens and checkpoints its SQLite database, so `<db>.sqlite-wal` and `<db>.sqlite-shm` appear or
vanish between the two snapshots. The leak check then fails although the suite leaked nothing.

## Design

- `realEngineDir()` drops entries whose names end in `-wal` or `-shm` before sorting and returning.
- Everything else is unchanged: any other new or removed file in the dir (a leaked db, lock, log) still fails the check,
  and the tmux comparison is untouched.
- A unit test plants `x.sqlite-wal` and `x.sqlite-shm` (plus one ordinary file) in a scratch dir and checks the filter
  keeps only the ordinary file. To make that testable, the filter is a small helper taking a dir path
  (`listEngineDir(dir)`), with `realEngineDir()` calling it on the real path.
- Verification: one whole engine suite run (`cd engine && node --test --test-reporter=tap --test-timeout=540000 test/*.test.js`).

Scope: one file, mechanical.

## Decisions

- Filter by suffix, not by comparing only the db file: comparing only the db would miss a leaked lock or log.
- No retry of the comparison: a retry would hide a real leak that happens to be transient.
