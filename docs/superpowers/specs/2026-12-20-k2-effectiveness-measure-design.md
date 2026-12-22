# K2 effectiveness measure: judge the engine by the user's attention, not by tokens per task

Status: approved by the user 2026-12-20 (Discord), after the builder check.

Source: the K2 gate (`docs/superpowers/metrics/gates/K2.md`,
`{"id":"K2","compare":"engine-c1"}`) and the decision rule in `docs/superpowers/specs/2026-11-10-queue-metrics-design.md`
section 5 (lines 140-168).

## Intent and why

K2 asks: should the PCEE engine replace sequential subagent-driven development (`seq-sdd`, the baseline) as the way
the queue runs? Today `tmux-ctl metrics gate K2` prints `gate K2: too early` and `tmux-ctl metrics compare engine-c1`
prints `continue` with tokens_per_task index 3.530 (wrong side, p 0.9452) and control_share index 0.965; both targets
are `max` (`docs/superpowers/metrics/configs/engine-c1.md`).

The user rejected raw tokens per task as the headline: the engine may have run harder specs than SDD did (the four
engine-c1 specs run 1.9M to 58M tokens per task against a baseline median of about 9.5M over 40 merged specs), and no
size measure explains that spread (queue-metrics line 145). Tokens are also not why the engine exists: it exists so the
user does less. K2 therefore measures the user's attention, keeps cost as a guardrail scaled by difficulty, and keeps
quality as a veto.

## Goals, non-goals, anti-goals

Goals
- A verdict that answers: does the engine cost the user less attention per merged spec, at no worse quality, and at no
  more than about 1.5x the cost per unit of difficulty.
- Every number from records the repo keeps or this spec adds; the decision-rule shape and tests are unchanged.

Non-goals: matched pairs (D); changes to K1, the `seq-sdd` definition, existing run-log line kinds or `engine-c1` data.

Anti-goals
- No measure the configuration can move without moving the user's experience (fix rounds and diff size never
  normalise, queue-metrics line 146-147).
- No reward for hiding questions: a dropped or auto-answered question is not attention saved if the spec then fails or
  needs a fix commit (that shows in C).
- No manual defect bookkeeping as the only quality source (`runs.jsonl` has no `defect` lines today).

## Constraints

- A gate is evaluated "from the run log alone" (queue-metrics line 170-171; `board/metrics.py:1879` `gate_eval`), so
  the new measures live on `run` lines, not only in the engine database.
- Run-log lines are append-only; readers take the last line per `(batch, spec)` (`metrics.py:141` `last_runs`). New
  fields are added, never renamed.
- Engine events exist only from 2026-11-24 (first event in `~/.local/state/agent-board/engine/agent-board.sqlite`);
  the baseline ran 2026-11-05 to 2026-12-01, mostly before. Any B measure needs a baseline source or says it has none.
- Lead transcripts are pruned: the oldest under `~/.claude/projects/-Users-francisco-ruiz-agent-board*` starts
  2026-11-18 (see "Back-scoring"). A count not recorded at run time is lost within about a month.
- The sample is small: differences under about 1.5x are not decidable (queue-metrics line 166-168).
- The engine changes under S1 and S2, so today's engine is a configuration about to disappear (hence `engine-c2`).

## Approaches

- **A, cost per difficulty point:** tokens over a difficulty score computed from the plan before it runs; answers
  "harder specs", but measures cost, not the engine's reason to exist.
- **B, the user's attention per merged spec:** interventions (answers to parks and to holds, nudges,
  rescues, drops and skips), user minutes where measurable, and lead time from queue approval to merge.
- **C, quality:** fix commits on the same files within 7 days of the merge, escaped defects, red CI rounds,
  review-fix waves; a veto.
- **D, matched pairs:** the same spec run both ways; cleanest, but a spec runs twice.

**Pick:** B headline, C veto, A guardrail, D only if B and A disagree (not built now). The user picked the lead's
recommendation: B is the engine's reason to exist, C stops B being bought with quality, A stops the engine winning B by
spending without limit, D is the tie-breaker and doubles a spec's cost.

## Measures and their data sources

### B, attention per merged spec

**The count** (`interventions`) is the number of the user's actions on the spec inside its window, from two groups.

*Group 1, common base, both sides:* `user_turns`, the user-authored turns in the lead's transcripts for the window,
excluding tool results and hook injections; a Discord message to the resident lead arrives as a
`<channel source="discord">` turn and counts. Same files `count_questions` reads (`metrics.py:856`, `transcript_dirs`
`:849`). Both configurations can be scored this way, so the comparison is like-for-like.

*Group 2, engine side only, the user's Discord and terminal actions that never appear as typed turns*, from the engine
database (tables `engine/lib/engine/db.js:9-37`). All rows enter through the inbox, which carries `spec`,
`received_at`, `source`, `kind` (db.js:22):
- Button taps on cards, which answer parks and approve or deny holds: `inbox` `source='button' kind='tap'` (77 rows),
  and the card's `desk_cards.used_at` (db.js:25; 11 `confirm` cards, 51 of 88 `question` cards used). Written by the
  bridge's `onInteraction` (`tools/discord-bridge/bridge.js:1198`) via `tmux-ctl engine inbox-add`
  (`tools/discord-bridge/lib/desk.js:75`).
- Hold approvals and denials arrive as a button tap (above) or a `user` `signal`. The `inbox` `source='approval'
  kind='hold'` rows are not user actions: each is the engine's own hold request, written by the hold hook when a job
  makes a held call (`engine/lib/engine/hold.js`), whether or not anyone answers it. The same holds for the `held`,
  `hold_pass` and `hold_skipped` events and the `holds` table.
- Answers to parks: `waits.answered_at`, `answer` (db.js:19-20); events `awaiting_you` (core.js:404), `answer_held`
  (core.js:946), `stale_wait` (core.js:1180).
- Desk commands and Discord messages the desk handled: `inbox` `source='user' kind='message'` (151 rows, from
  2026-11-30), `desk_reads` (db.js:27, 12 rows), and the `desk` event (555).
- Nudges, rescues, drops, pauses: `inbox` `source='user'` kinds `signal` (101), `done` (13), `drop` (1), `pause`,
  `resume`, `stop`, written by `engine/lib/engine/cli.js:733-747`, `inbox.js:143`; `fail_spec` with `by: "desk"`
  (`engine/lib/desk/actions.js:174`) is a skip. All are visible through `tmux-ctl engine events`
  (`engine/lib/engine/cli.js:36-37`, `:250`).
- User minutes: `jobs.needs_you_total` (core.js:563, 786) and `waits.asked_at`/`answered_at`: seconds a job waited on the
  user, not attention time; printed as "waiting on the user".

**The record and its filter.** The engine-side count is one `inbox` row per user action. Count a row when
`source = 'button'`, or `source = 'user'` and `kind IN ('message','signal','done','drop','pause','resume','stop')`
and not (`kind = 'signal'` and `payload.note = 'from Discord'`, which the desk writes for a tap already
counted). Never counted: `source IN ('approval','worker','timer','schedule','lead')` (the engine's and the lead's own
rows; amended 2026-12-22: `approval` rows were counted until the live check found them to be hold requests) and
`kind = 'enqueue'` (queue approval, used for time only). `holds`, `waits`, `desk_cards` and events are derived and are
read only for the typed breakdown. Of the 101 user signals, 42 carry `from Discord`, 44 carry no note and 15 carry a
note the lead wrote ("user: approve both (Discord …)"); the last two groups are the user's answers relayed and count.
The typed breakdown (`answer`, `nudge`, `rescue`, `drop`, `message`) is printed beside the count.

*Double count:* a free-text desk message is also the resident lead's turn (decision 2026-12-02). The engine-side
count takes the `message` row and drops the transcript turn that matches it.

*Not recorded anywhere (gaps):* the text of a Discord message the lead received (only the transcript has it, so a
pruned transcript loses it); button taps before the rows began (earliest `button` row
2026-11-30); bridge inbound traffic, since `bridge.log` holds only posts, presence, connects
and catch-up lines, bodies cut to 80 chars (`bridge.js:89-93`); terminal actions typed outside the lead and the
engine (a manual `git`, a tmux pane typed into) have no source at all.

**Windows.** The engine runs one spec's turn at a time, so a turn or row counts for the spec whose active window
(`ready_at` to `ended_at`, minus parked time) holds its timestamp; a row with no `spec` is placed the same way; one
outside every window goes on the batch's `overhead` line (printed, not counted per spec). Off-topic chatter is noise on
both sides and accepted.

**Lead time:** `ended_at - ready_at` per spec, printed beside the count, not a target. Queue-approval time: the
`enqueue` inbox row's `received_at` (engine) or the batch line's `at` (baseline, written after the answers,
queue-metrics line 193).

**Baseline side** (no engine database): `user_turns` where transcripts remain, plus recorded `questions`
(`metrics.py:856`), `handoffs` (`:888`), ledger `rulings` and `parked` (`:381`), `ask` lines (`:2360-2393`) and
`wait_s`, `elapsed_s`, `ready_at`, `ended_at`.

### C, quality veto

- Fix commits within 7 days: commits after the spec's `merge`, within 7 days, conventional-commit type `fix`, not on
  another measured spec's branch, with at least half of their files in the spec's `touched_list` (hot files, touched
  by 5 or more measured specs, do not count toward the half). Computable from git for every merged spec (1,740
  commits since 2026-11-05, 687 `fix` subjects); `unscored` until 7 days after the merge.
- Escaped defects: the hand-written `defect` lines (`metrics.py:254`) stay and count when present; there are none now,
  so the fix-commit count stands in.
- Red CI rounds: `.github/workflows/test.yml` runs on `pull_request` and `push: main`; no result is recorded. The run
  line has `red_after_merge` (`metrics.py:263,398`), which covers only the local post-merge test.
- Review-fix waves: `fix_wave` and `fix_rounds` (run line, `metrics.py:263`; engine `fix_wave` events, 13). Both sides
  record them.

### A, cost per difficulty point

`difficulty = sum(w[tier] * tasks_in_tier) + 2 * files_new + files_modified`, `w = {mechanical 1, standard 3,
frontier 8}`, computed from the plan at its plan commit, so the configuration cannot move it.
- Declared files: `declared_files`, `declared_list`. New versus modified is not recorded (gap); the plan's
  `Create:`/`Modify:` heads carry it (`find_plan`, `metrics.py:318`, locates the plan at its commit); a plan without
  such heads counts every declared file as modified.
  `Create:`/`Modify:` heads carry it and `find_plan` (`metrics.py:318`) locates the plan at its commit.
- Cost: `tokens.total` (tokens are the primary budget number, queue-metrics line 102).

## Back-scoring past specs

Checked on 5 seq-sdd specs spread over the baseline's start dates (runs.jsonl; transcripts matched by timestamp range
inside the window, 1,556 transcripts under `~/.claude/projects/-Users-francisco-ruiz-agent-board*`):

Per sample (started 11-05, 11-09, 11-15, 11-17, 11-20): 0, 0, 0, 8 and 36 overlapping transcripts.

**Found 2 of 5 sampled.** Across the whole baseline, 22 of 43 specs ended before the oldest transcript (2026-11-18), so
`user_turns` cannot be back-scored for them; the 21 later ones can, **now**, and lose that after about a month. The
already-recorded `questions` and `handoffs` survive, but they count the lead's questions, not the user's turns.

**Baseline B, the user's decision (2026-12-20):** accept the gap. The 21 specs whose transcripts remain are back-scored
for `user_turns` (from the copies the first builder task makes); the other 22 are compared on the recorded `questions`,
`handoffs`, `rulings`, `parked` and lead time, and every output states that the headline has fewer baseline specs. No
fresh `seq-sdd` specs are queued.

A is back-scorable for all specs (tiers, plan at plan commit); C 7-day fixes and fix waves from git and the run lines,
for specs merged at least 7 days ago; C red CI for none. B lead time for all. B group 2 exists only for engine specs
from 2026-11-24 (none for the baseline, which had no engine); B `user_turns` as above.

Back-scoring is read-only: fields appended with `backfilled: true`, as `metrics backfill` does (`metrics.py:2059`).

## Gaps: what needs new recording

1. `user_turns` per spec window, both sides, stored on the run line at record time (extends `count_questions`).
2. Engine group 2 counts and `user_wait_s` copied onto the run line (`interventions` object) at record time; the gate
   reads only the run log.
3. `approved_at`; `post_fixes` (7-day pass, filled later); `ci_red_rounds` (from `gh`; nothing records it).
4. `files_new`, `files_modified`, `difficulty`.
5. Discord message text to the lead and early button taps (B gaps).
6. The `engine-c2` marker: the lead's `--config engine-c2` only (call 9).
7. The text of Discord messages to the lead and early button taps (see B gaps).

## The new gate rule

`docs/superpowers/metrics/gates/K2.md` becomes `{"id":"K2","compare":"engine-c2"}`, prose updated. New
`docs/superpowers/metrics/configs/engine-c2.md`:

    {"id": "engine-c2", "baseline": false, "targets": [
      {"metric": "interventions_per_spec", "max": 1.0},
      {"metric": "cost_per_point", "max": 1.5, "guardrail": true}],
     "veto": ["failed_specs", "post_fixes", "fix_waves"], "since": "<date the lead first uses --config engine-c2>"}

`engine-c1` stays; `compare engine-c1` keeps its verdict. `control_share` is printed with no target.

Per-spec numbers (outcome `failed` or `kept` excluded, counted; a spec with a missing input is excluded and counted;
a zero count is a value):
- `interventions_per_spec` = `interventions` (group 1 + group 2 on the engine, group 1 on the baseline). The target is
  per spec because the user's cost is per merged spec. `interventions_per_point` (over `difficulty`) is printed beside
  it with its own index and no target, to show whether a harder mix flatters or hurts the engine. The batch's
  `overhead` turns are printed, not counted.
- `lead_time_h`, printed, no target. `cost_per_point` = `tokens.total / difficulty`.

Index: for `interventions_per_spec`, the ratio of add-one means `(mean_c + 1) / (mean_b + 1)` (baseline: every `run`
line whose configuration has `"baseline": true`); for `cost_per_point`, challenger median over baseline median.
Verdict, the first rule that applies:
1. `too early`: fewer than 4 challenger specs.
2. `kill or adjust`: at least 8 challenger specs and either the `interventions_per_spec` index is above 1.0 or the
   quality veto holds. `cost_per_point` over 1.5 alone does not kill; it blocks `replace`.
3. `replace`: at least 8 challenger specs over at least 2 batches; `interventions_per_spec` index at or below 1.0 with a
   one-sided permutation test on the difference of means against the baseline specs below 0.10 (exact when splits are
   at most 200,000, else 20,000 samples, fixed seed); `cost_per_point` index at or below 1.5; no veto.
4. `weak evidence`: 16 or more challenger specs without rule 2 or 3. It states which side of each target the index is
   on and, when B is met and A is over 1.5 (or the reverse), that they disagree and a matched pair (D) is the next
   step; the user decides.
5. `continue`: otherwise.

Quality veto (replaces `metrics.py:1612` `quality_veto` for `engine-c2`; `engine-c1` keeps the old one): per category,
the share of specs with one or more such events: failed specs, specs with a post-merge fix (C), fix waves. A category
vetoes when the challenger's share is above 1.5x the baseline's and at least 2 challenger specs are hit. Red CI
rounds and escaped defects (`defect` lines, 14 days) have no baseline data: printed for the challenger, not in the veto.
Specs under 7 days from merge are left out of the post-fix numbers and named. The stated limit is unchanged (4 specs
for 2x, 9 for 1.5x, 30 for 20%). A `compare` gate passes on `replace`, fails on `kill or adjust`, else `too early`
(queue-metrics line 179).

## Builder's calls

L = the lead's call (2026-12-20); the rest are the drafter's.
1. B's headline is `user_turns` plus engine group 2, so there is a baseline. L (B target): `max 1.0` per spec, the
   per-point line printed with no target; `control_share` printed only.
2. Difficulty weights `1/3/8` from the brief; file weights `new 2 / modified 1` are mine.
3. L (window): the engine runs one spec's turn at a time. A user turn counts for the spec whose active window
   holds it (`ready_at` to `ended_at`, minus the time the spec sat parked). A turn outside every window goes on a
   per-batch `overhead` line, printed and not counted per spec. Off-topic chatter is noise on both sides, accepted.
4. L (dedupe): the engine-side record is one `inbox` row per user action, user origins only (filter in B). `holds`,
   `waits` and events rows are derived and never counted. A transcript turn counts only when no `message` row matches
   it, which removes the 60 s guess; how to match is left to the builder.
5. L (null spec): an inbox row with no `spec` goes to the spec whose active window holds its `received_at`, else to
   the batch `overhead` line.
6. L (veto): every category is a per-spec share (specs with one or more such events over specs): failed specs,
   specs with a post-merge fix, fix waves, and (printed, not in the veto) red CI rounds and escaped defects, which
   have no baseline data. A category vetoes when the challenger's share is above 1.5x the baseline's and at least 2
   challenger specs are hit.
7. L (count measures): `interventions_per_spec` is the ratio of add-one means, `(mean_c + 1) / (mean_b + 1)`, not
   medians; the permutation test runs on the same statistic. A zero is a valid value and never excludes a spec.
   Cost per point keeps medians.
8. L (fix commits): a fix commit counts for a spec only if it is not on another measured spec's branch and at least
   half of its files are in the spec's `touched_list`; hot files (touched by 5 or more measured specs) do not count
   toward that half.
9. L (`engine-c2`): membership comes from the lead's `--config` flag only. `configs/engine-c2.md` records the date the
   lead first used it; the code does not enforce it.
10. L (new vs modified): a plan with no `Create:`/`Modify:` heads falls back to `declared_files`, counted as modified.

## Left to the builder

- **First plan task, whatever the user answers:** copy the 21 surviving baseline lead transcripts (the transcripts
  overlapping the 21 baseline specs that ended on or after 2026-11-18) to
  `~/.local/state/agent-board/metrics/baseline-transcripts/` before they are pruned; then back-score `user_turns`
  from the copies. L.
- The exact `user_turns` filter (what is a user-authored turn), tested on fixture transcripts including a relayed
  Discord message, and the match of a turn to its `message` row.
- Wire group 2 into `metrics record` (read-only query of the engine database) and the 7-day pass (a `backfill` step
  or part of `compare`).
- CI rounds: the `gh` query, and what a spec merged without a PR scores.
- Verify the filter in B on the live database: that "from Discord" signal rows pair one to one with a tap row.
- Tests: a fixture run log with both configurations (as `board/tests/` does for `compare`), one real
  `tmux-ctl metrics compare engine-c2` on the live log, `tmux-ctl metrics gate K2` before and after.
- Whether `metrics status` and the morning report print the B, C and A lines (queue-metrics line 200-207).
