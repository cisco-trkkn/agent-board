# S3 b threads: live run of Task 22

Run on 2026-12-30 with a real Discord bot (`s3b-live`, channel `#s3b-live`) on a scratch project `s3blive` under
`/private/tmp/s3blive`, with its own tmux socket, engine, bridge and board. All times are UTC. Spec:
`docs/superpowers/specs/2026-12-22-s3b-threads-design.md`, "Done when" 1 to 9.

**Code under test.** `95e37a2c` for the run of 2026-12-30. The repeat of point 6 (from 04:55Z on 2026-12-31) ran the
scratch board on `7fe01eaf` (false-dialog fix and tests; started 21:57:51 on 2026-12-30) and the scratch engine on
`c7edd5cd` (adds the lost-approval fix; started 04:56:05).

**Suites before the run**, all at `95e37a2c` (`suites-4.md`, 2026-12-23):

| Suite | Result |
|---|---|
| engine | 2615 tests, 2614 pass, 1 skipped, 0 fail |
| bridge | 444 pass, 0 fail |
| board | 2691 tests, 2 known failures, 1 skipped |
| `tools/tests/all.zsh` | 5 of 196 jobs failed, each also seen in an earlier run; the engine job had 4 test files over its 600 s limit |

On 2026-12-30 one engine test (`threads_plan.test.js`, usage-limit hold) failed at `95e37a2c`; it is fixed in
`135a5d7c` (finding 6).

**Setup fault and restart.** The first part of the run (20:55 to 21:12) ran `main`'s `tmux-ctl` in the scratch
sessions, because `~/.zshrc` puts `~/.local/bin` first (finding 1). The scratch tmux server was restarted at 21:12 with
`ZDOTDIR=/private/tmp/s3blive/zdot`. Copies of the first part are in `/private/tmp/s3blive/evidence/run1`. The engine
database was kept. The restart parked the thread `hello file` as `crashed`.

**Who sent the messages.** The user sent the first messages of point 1 (20:56 to 20:57): the transcripts of the two
leads at that time show no browser post into `#s3b-live` before 21:14 (the first lead only created the channel, at
20:53). From 21:14 the lead posted and tapped as the user through Chrome, with the user's consent. The approval of the
held command (card c9, 21:42:58) was the user's own tap.

## 1
Result: pass

An idea went from `think` to a queued spec with one park, one reopen by a plain reply and one image.

| Time | What happened (database: `threads`, `events`, `thread_messages`; bridge log) |
|---|---|
| 20:56:48 | thread `idea:hello-file` created by `think hello file`; active at 20:57:11 |
| 20:57:38 | first message delivered |
| 21:12:28 | parked, `crashed` (the restart) |
| 21:14:38 | a message with one image (`files/…-hello.png`); it reopened the thread; the thinker answered "Got the picture" at 21:15:37 |
| 21:18:49 to 21:19:15 | `park`: parking, then parked, reason `command` |
| 21:19:25 | a plain reply; the thread was active again at 21:19:48 |
| 21:20:03 | approval message |
| 21:20:58 to 21:21:29 | `plan_asked` for `2026-12-30-hello-file-design.md`; the thread was parked `queued` at 21:21:28 and said "Spec queued, 1st in line" |

Typed in a terminal: the restart of the scratch server (a setup fix by the lead). The commands of the two leads of that
time show no `send-keys` into a scratch window.

## 2
Result: pass

Pass: neither lead transcript holds an id of a thread or of a thread message, so no thread message was delivered to a
lead. The words quoted in the spec file are not a delivered message (the lead's ruling; see "Read with this").

The command (ids of the threads and of their messages, searched in each
lead transcript):

    jq -r 'keys[]' /private/tmp/s3blive/state/discord/s3blive/idea-threads.json > /private/tmp/s3blive/evidence/ids.txt
    /private/tmp/s3blive/sq "SELECT id FROM thread_messages" >> /private/tmp/s3blive/evidence/ids.txt
    wc -l /private/tmp/s3blive/evidence/ids.txt
    T=~/.claude/projects/-private-tmp-s3blive-s3blive
    wc -l $T/92ddd334-cc02-4450-ae79-74e98c4deb16.jsonl $T/92a9b39e-9fa4-4002-83a8-e3e9977412a0.jsonl
    grep -c -F -f /private/tmp/s3blive/evidence/ids.txt $T/92ddd334-cc02-4450-ae79-74e98c4deb16.jsonl
    grep -c -F -f /private/tmp/s3blive/evidence/ids.txt $T/92a9b39e-9fa4-4002-83a8-e3e9977412a0.jsonl

The first run's lead id comes from
`sqlite3 'file:/private/tmp/s3blive/evidence/run1/s3blive.sqlite?immutable=1' "SELECT session_id FROM panes WHERE role='lead'"`.

Counted again at the end of the run, 04:59:48Z on 2026-12-31, 15 ids (the list was built outside the scratch folder):

| Transcript | Rows | Rows with an id |
|---|---|---|
| lead, second run (`92ddd334`) | 564 | 0 |
| lead, first run (`92a9b39e`) | 110 | 0 |
| control: a thinker of `hello file` (`2538ec42`) | 188 | 6 |

**Read with this** (checked at 04:36Z): the second run's lead does hold the words of 3 thread messages (of 10), in 15 text matches. They
arrive through the spec file: the thinker quoted the user in the spec's "Intent", and the lead read the spec to write
the plan (first seen in a tool result at 21:21:29). No thread message reached the lead as a Discord message (no id).

## 3
Result: pass

- With `second idea`, `third idea` and `fourth idea` active (21:22:16), `think fifth idea` made the record
  (`thread_wants_slot`, 21:22:21) and the slot card c1.
- c1 was tapped at 21:22:43. `second idea` went to parking (reason `slot`) and was parked at 21:23:16.
- `fifth idea` opened at 21:23:17 and was active at 21:23:50.

## 4
Result: pass

| Time | What happened |
|---|---|
| 21:26:18 | `engine_stopped`, by the user (the lead ran `engine stop`) |
| 21:26:29 | message in `fourth idea` |
| about 21:26:40 | the lead saw the waiting line and its `Start` button in the thread, then tapped `Start` |
| 21:26:44 | `engine_started` |
| 21:26:45 | the message was sent to the thinker; state `delivered` |
| 21:26:54 | the thinker's answer in the thread |

The waiting line is not written to any log, so "it appeared once" is not counted here; the end-to-end test checks it
("engine stopped: the waiting line was said once").

## 5
Result: pass

- 21:24:04: a message in `fifth idea` set a decision (the colour is green). The thinker answered "noted".
- 21:24:41: the lead killed the thinker by its PID.
- 21:25:02: the record was `parked`, `crashed`. 21:25:04: the thread said "The session ended unexpectedly; this thread
  is parked. Reply to reopen it."
- 21:25:20: a reply asked for the colour. The new session's answer at 21:25:58 said green. Its brief names the thread's
  summary and the log since 21:24:21.

## 6
Result: pass

**What the pass rests on.** `hello-file` ran from `plan_asked` to merged with no home-channel post about it.
`greet-script` had false home posts on the old code; its last part (card, tap, final review, merge) ran on the fixed
code with none. The point was not repeated with a new spec from the start on the fixed code.

**`hello-file`** (old code). Queued from its thread, planned by the scratch lead, run by the engine, merged (`92bd852`,
`spec_done` `merged` at 21:23:55; `HELLO.md` is on the scratch `main`). Its thread got "writing the plan", "Started, 1
tasks", `job_done` lines, "integrated: merged" and "spec_done: merged". It had no budget card. (Before the spec was
queued, three posts of its thinker went home through the setup fault, finding 1.)

**`greet-script`, first part** (old code). Queued from the thread `second idea` (`plan_asked` 21:32:31), started
21:34:20; progress lines in the thread up to "job_done: review2 pass" (21:39:13). Three `+50%` taps on cards c3, c5 and
c7 (21:35:50, 21:36:52, 21:38:08) raised the attempt budget from 1 to 2, 3 and 5. The user tapped approve on c9
(21:42:58). The home channel got false posts: 9 `dialog` posts from 21:36:13 to 21:41:51 (4 keys) and one "needs you:
claude is waiting" (21:36:14) (finding 2). `final_review:1` then timed out at 23:12:08 (finding 3).

**`greet-script`, repeat** (fixed code):

| Time (12-31) | What happened |
|---|---|
| 04:55:29 | unpause; the spec was parked at its budget (5 of 5 attempts) and a queue report written |
| 04:55:43 | budget card c11 for `second idea` |
| 04:56:07 | the question posted in the thread `second idea` (after the engine start of 04:56:05) |
| 04:56:46 | `+50%` tapped by the lead as the user; attempts 5 to 8 (6 used at the end) |
| 04:58:35 | `final_review:2` done |
| 04:58:40 | merged (`e27451e` on the scratch `main`), spec `done` `merged` |
| 04:58:39 to 04:58:49 | thread: "job_done: final_review pass", "integrated: merged", "spec_done: merged" |

- From 21:57:51 on 2026-12-30 to the end, the bridge log has one home post, "[Engine] resumed: by you" (about the
  engine, not a spec), and 0 `dialog` lines (9 before).
- After the unpause the scratch lead's pane ended its turn with "Do you want to approve more attempts …" above an open
  input box, the pattern that raised the false posts. No post came.
- **Not exercised:** the lost-approval fix (`b5125c96`, merged in `c7edd5cd`). `final_review:2` raised no hold, so the
  fix rests on its tests and on real captured panes, not on this run.
- Not checked: the channel of the card replies (c4, c6, c8, c10, c12); the log does not name it.

## 7
Result: pass

- The idle limit was shortened to 120 s: `{"watchdog":{"t_idle_s":120}}` written at 21:26:13, read at the engine start
  of 21:26:44 (the default is 3600). The file was removed again at about 21:29:35.
- `fourth idea`: last activity 21:26:44, its last post 21:26:54; parking `idle` at 21:29:15, parked at 21:29:36.
- `fifth idea`: last activity 21:25:56; parking `idle` at 21:28:57, parked at 21:29:18.
- `third idea` did not park: it was still `active`, with its helper `third-idea-wait` (started 21:26:11, running
  `sleep 900`, which reported done at 21:41:37).

## 8
Result: pass

From the tests at `95e37a2c`, not run again in the live run: `final-runs.txt` (8 of 8 runs rc=0; engine threads and
desk tests 480 pass, 0 fail) and `final-e2e.log` (`test_threads_e2e.zsh`, 120 `ok` lines, 0 `FAIL`, `ALL PASS`).

| Failure case | Test |
|---|---|
| engine or Mac restarts with threads active | e2e `aged: the thread whose pane is gone crashed`, `failure/engine restart: …` |
| bridge restarts | e2e `failure/bridge restart: …`; `idea_messages.test.js:392` (the offline warning) |
| Mac sleeps longer than 1 hour | `threads_loop.test.js:141`, `:167`, `:432`, `:450` |
| the same message twice | e2e `failure/same message twice: …`; `threads_store.test.js:172` |
| thread deleted | e2e `failure/thread deleted: …` |
| archived after 24 h | e2e `failure/archived: …`; `idea_threads.test.js:165`, `idea_cards.test.js:98` |
| permission dialog open | e2e `failure/dialog: …` |
| two threads' helpers beside the lead's own | e2e `helpers: …` and `routing: …` |

## 9
Result: pass

Measured with `first_tokens.py` (the sum of the first request's input, cache write and cache read tokens) on the
thinker sessions of `hello file`:

| Session | First request | Skill used | Helper started |
|---|---|---|---|
| start 2 (`2538ec42`, after the restart) | 26,524 | `superpowers-extended-cc:brainstorming` | `hello-file-recon` (21:15:26) |
| start 1 (`267045f0`, before the restart) | 26,421 | `superpowers-extended-cc:brainstorming` | `hello-file-recon` (20:58:03) |

Both are under 40,000. No trim was needed or made.

## Findings

| # | Finding | State |
|---|---|---|
| 1 | Setup: a session started from a worktree runs `main`'s `tmux-ctl`, so the first thinker's posts went to the home channel. Not an S3 b code fault. | Setup fixed with `ZDOTDIR` for the run. `ab_path` change filed in the ideas inbox (2026-12-30), open. |
| 2 | False dialogs: a session whose text holds a prompt phrase is reported as `(dialog not parsed)` with a "needs you" ping (first at 21:22:38 for `fourth idea`; 9 `dialog` posts for the lead from 21:36:13). The user once answered such a post with Reply instead of tapping card c9 (21:41:48; the audit log says "already answered"). The fix's author reports the same fault on `main`. | Fixed in `2d3b7171` + `7fe01eaf` on `s3-b-design`; no false post in the repeat run. `main` has the same fault until this branch merges. |
| 3 | A granted approval never reached the worker: `tmux-ctl tell` refused a window whose bell flag was set, and the engine ignored the refusal. `greet-script` `final_review:1` timed out. | Fixed in `f50b5ec2`, `67ca6f09`, `b5125c96` (merged in `c7edd5cd` on `s3-b-design`); not exercised by a real hold in this run. `main` has the same fault until this branch merges. |
| 4 | Answered slot and budget cards keep their buttons (seen by the lead in Discord on c1 and c3; not checked again for this report). | Open, not filed. |
| 5 | A user message can be written to `log.md` after the thinker's reply to it (`fifth idea`: the 21:24:04 message follows the 21:24:22 post). The decision was kept in `summary.md`. | Open, not filed. |
| 6 | The usage-limit hold test depended on the date and failed on 2026-12-30. | Fixed in `135a5d7c`. |
| 7 | The engine logged `step_failed` at 21:24:05: `awake: cannot read time '2026-12-30T21:20:52.754Z'` (again at 04:55:37 on 12-31). | Filed: spec `2026-12-23-queue-report-gaps-design.md`, not run yet. |
| 8 | The user's words reach the scratch lead through the spec's "Intent" quote (point 2). | Judged by the lead: a quote read from the spec is not a delivered message. No change. |
| 9 | `engine stop` at 04:54:53, with `greet-script` in `final_review` and the engine paused, printed "stop asked"; the inbox row was marked `done` with no reason and the engine stayed up. It was ended by signal (`engine.log`: `rc=130`). | Open, not filed. |
