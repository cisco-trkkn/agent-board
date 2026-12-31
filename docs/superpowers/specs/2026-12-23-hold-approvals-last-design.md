# Engine approvals that last: short design

Status: approved by the user on 2026-12-23 (Discord). Ideas: 2026-12-16 13:11 (approval keyed to the exact command) and
2026-12-21 17:39 (approval lost between attempts). Evidence: `.claude/reports/regroup-recon-1.md`.

## Why

The user is asked again for things they already approved, often at night and on the phone. Four repeat asks were
traced: two were the identical command after the one-hour expiry, one had new file content (also after expiry), one
had reworded text. At least one hold in that set was false: the rule matched words inside text being written to a file.

## Goals

1. An approval is good until its spec ends.
2. The worker that retries has the approved command word for word.
3. Text that a command only writes to a file does not cause a hold.

Not goals: covering a reworded command; approvals shared between specs; the `claude` start check (`startsClaude`);
turning holds into a sandbox.

It would be a failure if a command the user never saw ran on an old approval, or if a command that really runs
something dangerous stopped being held.

## Approaches

| | Approach | Trade-off |
| --- | --- | --- |
| **1 (picked by the user, 2026-12-23)** | Until the spec ends; Bash stays the exact command, once | A reworded command still asks |
| 2 | The same with a 12 h limit | Asks again on long specs |
| 3 | Also a reworded command on the same target | Something the user never saw can run |

## Design

**How long an approval lasts**
- A new approval has no expiry time. It is valid while its spec has not ended.
- When a spec ends (finished, failed or skipped), the engine closes its open approvals in the same step. A spec that
  is queued again later starts with none.
- Approvals already in the database keep the expiry they were given.
- Bash: the exact command (as today, only `description` is ignored), one use.
- File writes: as today, an approval covers every write to that one file, under that one rule, in that spec. Today
  that lasts one hour; with this change it lasts until the spec ends. New content for an approved file does not ask again.

**The retry**
- For a Bash hold the engine writes the approved command, unchanged, to a file in the job's folder. The message to the
  worker, and the brief of a fresh worker, name that file and say: run this text as it is, add no `cd`, change nothing.
- A file, because typing a long multi-line command into a session is not reliable.

**Text that is only written**
- Before the Bash rules run, a heredoc body is left out when all of these hold: its marker is quoted (`<<'EOF'`), the
  command receiving it is `cat` or `tee`, its output goes to a file and into no pipe or process substitution, and that
  file is not named anywhere else in the same command.
- In every other case, and whenever the command cannot be read with certainty, the body is judged as today. So
  `bash <<'EOF'`, `cat <<'EOF' | sh`, an unquoted marker, and "write a script, then run it" in one command stay held.
- The rest of the command is always judged, including where the file is written.

## Done when

- The identical Bash command, approved and retried many hours and a job attempt later in the same spec, runs without a
  second ask; a second run of it asks.
- After the spec ends, the same command asks, also when the spec is queued again.
- A write to an approved file with new content, hours later, does not ask; another file, rule or spec does.
- The two false holds of the recon (`gh pr merge` and `rm -rf` inside a `cat > file <<'EOF'` body) are not held, and
  each "stays held" case above has a test.
- Every Bash hold in a copy of the live engine database is judged again with the new rules; each one that is no longer
  held is listed in the report and is a false hold.
- `engine rebuild --check` is clean.

## Left to the builder

How the end of a spec is found in the code, the file's name, and how heredocs are read. Files: `engine/lib/engine/hold.js`,
`engine/lib/engine/core.js`, perhaps `db.js`, and their tests.

Constraints: `hold.js` is on the protected list, so an engine job that edits it is itself held; the lead runs this
spec. It also edits `core.js`, so it runs after S3 b.
