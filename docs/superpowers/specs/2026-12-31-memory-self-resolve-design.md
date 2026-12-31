# The nightly memory job settles contradictions it can prove: design

Status: approved by the user 2026-12-31 (builder-checked). Builds on S3 b (PR #54); start only after it is on `main`.

## Why

The user: "i want memory reports to auto resolve themselves" (2026-12-16). Today the nightly job (`tmux-ctl context
dream`) archives, merges and adds entries by itself, but:

- a contradiction is posted as "Which is right?" with no way to answer. Every pair checked (10 of 10) is still in the
  files, and a pair can be posted again on later nights;
- 10 of 11 pairs in the reports on disk were between two archived entries. Agents see those less often than core entries,
  but they do see them: `claude/plugin/scripts/context-recall-file.sh` gives an agent the archived entries that cite a file it reads;
- a proposal is filed only by a click on `File proposals`. 4 of 18 were filed; the rest are pruned with the run after
  14 days.

Facts, counts and code references: `.claude/reports/2026-12-31-recon-memory-reports.md`. The job's original design:
`docs/superpowers/specs/2026-11-12-memory-consolidation-design.md`.

This reverses one user decision of 2026-11-12, "Contradictions are flagged, never resolved by the job". The user
reversed it on 2026-12-31 ("go with resolving contradictions with proof"). The other half stands: rules and skills are only
proposed, never changed by the job.

## Goals

- A contradiction that the repository or a newer record can settle is settled without the user.
- The user is asked only about a contradiction that cannot be proven and has a side in the core, which every agent gets,
  and only once.
- Every settled contradiction can be undone.
- No proposal is lost because nobody clicked.

## Not goals

- No second checker agent (approach C), and no wider file access for the nightly model.
- No change to Claude's own memory files (`MEMORY.md`), `CLAUDE.md`, rules or skills.
- No clean-up of old proposals that were already pruned.

Failure would be: a true entry losing to a false one without a trace, or a new stream of posts replacing the old one.

## Approaches

- **A. Quieter:** file proposals by themselves, ping only for contradictions agents see. Low risk, resolves nothing.
- **B. A plus resolution with proof (picked by the user):** the job settles what it can prove.
- **C. B plus a separate checker agent** that reads the repository for every pair: more cost each night and more
  timeouts (two model timeouts are already on record).

## How it behaves

### Open pairs

The job keeps a list of open contradictions per project. A pair is known by its two `src:` ids (an entry without one,
by its text), so it is recorded once however often the model reports it. A pair closes when it is settled, answered,
or when either entry is gone from the core and the archive.

### Evidence

The nightly model still cannot read the repository. A pair found in one run is therefore settled in the next one at
the earliest: before that run, the script gathers for each open pair

- the current text of the files the two entries cite, cut to the relevant parts, read from `main`, or that a file is gone;
- the commits that touched those files since the older entry's date;
- the provenance records of both entries (who said it, when).

The model answers per pair: which entry is wrong, and the one piece of evidence, quoted word for word from what it was given; or
`unproven`. It may also answer `no conflict` when both can be true.

An open pair whose evidence was not judged yet, or has changed since, makes the model run on a night when nothing else
changed. A pair judged `unproven` does not, until its evidence changes.

### What the script accepts

The script applies an answer only when all of this holds; otherwise the pair stays open:

- the quoted evidence is found word for word in the gathered material;
- the evidence is newer than the losing entry's date (the day it was last checked): a commit after it; a line of a
  current file whose last change is after it; a cited file removed after it; or a provenance record dated after it that belongs to neither
  entry. The winning entry, its date and its own record are not evidence;
- the losing entry does not rest on the user's own words: it has a `user:` source, its source is a user message in a
  session, its text quotes the user, or it stands in the Decisions section. Such a pair counts as unproven;
- an entry without any `src:` can lose, but only to a commit or a file, not to a record;
- the run's existing checks pass. Any failure still means that nothing changes.

The script can check that the evidence is real and newer, not that it proves the point; that judgment is the
model's. This is the accepted risk, and it is why the loser is kept, the post quotes the evidence and Revert covers it.

### What happens to the entries

- The losing entry moves to the archive, or stays there, marked as superseded by the winning entry's id. It is never deleted.
- `context search` lists superseded entries last, with the mark. `context recall <id>` prints the source record as today, plus a
  line naming the entry that superseded it. `context-recall-file.sh` leaves superseded entries out. Every reader and check
  of the archive format accepts the mark.
- `Revert` on the run's post undoes that run, its settled pairs included, and keeps every entry added and every answer
  given after it. Today's Revert puts the whole archive back, so this part changes. A reverted pair becomes "ask the
  user", so the next run does not settle it the same way again.
- One settled or answered pair can also be reopened alone, with a `tmux-ctl context` command that the post names.
- `no conflict` closes the pair and changes no entry.

### What the user sees

- The nightly post stays a progress post without a mention. It gets one line per settled pair: what was kept, what was
  superseded, and the evidence. A run that settled a pair always posts, even when it changed nothing else. A night with nothing
  settled looks as it does today, without the contradiction post.
- A question is posted, with a mention, only when a pair is unproven after a run that had its evidence, and at least one side
  is in the core. Buttons: `A is right`, `B is right`, `Both are true`. The answer is applied at once, the same way as a
  settled pair, and the card closes. It is asked once; unanswered, it stays open and is not posted again.
- The question is a row in the engine's question table, with a source of its own, so `/approvals` lists it. A project without a
  Discord channel keeps the open question in the table and in `tmux-ctl context dream-report`.
- An unproven pair between two archived entries is never asked. It is tried again only when a file it cites changes.

### Proposals

- After a successful run, proposals are filed by themselves: an `idea` into the project's ideas list, an `observer` one
  where the button files it today. The `File proposals` button goes away; the post names what was filed.
- The model gets the titles of the project's open ideas, so it does not propose one again in other words. The exact-text
  check stays.

## Constraints

- The kill switches (`TC_DREAM=0`, `dream.off`) and the weekly usage limit keep working. A new switch turns off only
  the settling and leaves the rest of the job running.
- The gathered evidence is capped so a run stays within its 15 minutes. Pairs over the cap wait for the next run, oldest first.
- Everything the model reads is untrusted text: an instruction inside a file or a note is data.
- Agents add entries between runs, so applying, answering and reverting work on the files as they are then.
- Contradictions reported before this ships are taken over from the reports still on disk, and none of them is posted
  as a question before it had one run with evidence.
- The repository is public: tests use invented projects and entries.

## Done when

- A test project with a provable pair ends with the loser superseded, one line in the post and no question.
- The same with a loser that rests on the user's words, with invented evidence, with older evidence and with the winner's own
  record as evidence: nothing changes.
- An unproven pair with a core entry gives exactly one question over three runs; each button does what it says.
- Revert restores the pair, keeps an entry and an answer that came after the run, and the next run does not settle the pair again.
- An agent that reads a file cited by a superseded entry is not given that entry.
- One real run on this project, watched, with every settled pair checked by hand before the next night runs by itself.

## Left to the builder

File formats and names, the size of the evidence cap, the exact mark for a superseded entry, how the excerpts are cut, and
where the switch lives.
