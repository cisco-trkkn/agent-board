# Engine keeps going: holds that matter, answers that stick, no exit while you think

Status: draft for approval · 2026-12-07
Ideas: `~/.local/state/agent-board/ideas/agent-board.md` (2026-12-07 10:53 "Engine-stop fix"; 2026-12-04 18:33 "metrics: memoise find_plan").
Evidence: `tmux-ctl engine events` for the 2026-12-04 batch (git-safety, discord-noise, S1), the engine DB (`~/.local/state/agent-board/engine/agent-board.sqlite`: holds, inbox, waits, events), recon notes summarised under "Today".

## Why

The engine exists to run a queue overnight without the user. On 2026-12-04/07 it ran three specs for three days and finished none. Each stop was one of these:
- a worker's throwaway test in its own scratch folder was held as "an irreversible step needs your yes";
- the user approved, the worker was restarted, and the approval did not cover the restarted worker's slightly different call, so it held again;
- the "engine rules changed, continue?" question came back after the user said continue;
- each park blocked the engine 60 s on a `metrics record` that always timed out;
- when every spec was parked the engine exited, so an answer given later did nothing until someone ran `tmux-ctl engine start`;
- approval holds could not be answered from Discord, only at a terminal, which the user is not at overnight.

Success: an overnight queue where the user answers from the phone and the engine carries on; no spec stops on a worker's own scratch work; one answer is enough for one decision.

## Today (what the code does)

- **Holds** (`engine/lib/engine/hold.js`, the PreToolUse hook `claude/plugin/scripts/engine-hold.sh` → `engine/bin/hold.js`): default rules include `rm_recursive_outside` (Bash `rm -r…` with a target outside the worktree) and `write_outside` (Write/Edit/MultiEdit/NotebookEdit outside the worktree); the improvement loop adds `improve_protected:N` rules from `docs/superpowers/improve/protected.txt` (in-worktree edits of protected paths). "Outside" = realpath not under `realpath(ENGINE_WORKTREE)`. A Bash target word containing `$` or a backtick is "unsafe" and counts as outside, so `S=/x; rm -rf $S` is always held. No exemption list exists; `engine.json` `holds` only adds rules.
- **Approval** (`core.js` onHold / coreSignal / hold_pass / hold_resume): a held call is denied and the worker told to stop (interactive workers cannot defer a call; engine spec §13). On approve, the engine stores a one-use pass keyed by `callHash` = sha256(tool + canonical input minus description), expiring at **`answered_at` + 3600 s**, and starts a new job that resumes or restarts the worker. Further held calls in the same turn are dropped as `job already held` and never asked.
- **Policy question** (`core.js` policyCheck, run first in each tick): a spec whose stored policy stamp differs from the engine's parks with "engine rules changed (…→…): continue under the new rules?". The approve answer sets the spec `running` with the old stamp; the next tick's policyCheck runs before the `restamp` command executes and re-parks it.
- **End of queue** (`atEnd` → `finish` → `failParked`): when nothing is running or queued, every parked spec is marked `failed — awaiting you: …`, `metrics record` runs per spec by `spawnSync` with a 60 s timeout (step key includes the wait id, so it re-runs on each re-park), the morning report is written and the process exits.
- **metrics record** (`board/metrics.py` cmd_record → build_record → `find_plan`): `find_plan` runs one `git show <ref>:<plan>` per plan file per local branch (~2,100 processes here); one call took 54.9 s at load 6.4.
- **Discord** (`engine/lib/desk/cards.js`, `actions.js`, `schema.js`): a wait whose step starts `core:hold:` renders with no buttons and "approval hold: not from Discord; answer it in the terminal"; the `answer` action refuses it; a NEVER regex rejects any message about approving holds. The engine-desk spec (2026-11-25, §"Never from Discord") made this a rule.

## Goals

1. **Scratch work is not held.** `rm -r` and file writes whose target is under a Claude Code scratchpad (`/private/tmp/claude-<uid>/s/<session>/scratchpad/…`, with or without `/private`) pass without a hold. `S=<literal path>` assignments earlier in the same Bash command are substituted before the target check, so `S=/…/scratchpad/x; rm -rf $S` is judged on the real path.
2. **One approval covers the decision, not one byte string** (user's pick, "B2"):
   - File holds (`write_outside`, `improve_protected:*`): approve grants a pass keyed by (spec, rule, realpath of the target), reusable by any job of that spec for 1 h from when the pass is created.
   - Bash holds: the pass stays keyed by the exact call hash, one use, but its hour starts when the pass is created.
3. **An answer to the policy question sticks**: approving "continue under the new rules" stamps the spec with the current policy in the same transaction as the answer; the spec is not asked again for the same policy change.
4. **The engine does not exit while specs wait on the user** (user's pick, "A1"): when nothing can run but some spec is `awaiting_you`, the engine stays up, idle, and resumes when an answer arrives (terminal signal or Discord). It writes the morning report and exits only when every spec is done, failed, dropped, or the user stops it.
5. **Metrics never block or time out the engine**: `find_plan` becomes fast enough for one call (target under 5 s on this repo at normal load) and memoised per (plan, branch) within a process; the engine records metrics once per spec at its end, not per park, and without blocking its tick.
6. **Approval holds are answerable from Discord**, protected-file edits included (user: "both kinds"). This reverses the engine-desk spec's "never from Discord" for holds; that spec gets a dated note pointing here.
7. **An answered spec is settled** (user's pick, 2026-12-07 16:30Z, "Answered = settled"): an answer stored while another spec holds the turn (`answer_held`) ends the reminders for that wait, is shown everywhere as answered and waiting for the turn, and cannot expire while it waits. The spec resumes as soon as the turn is free. One spec still runs at a time.
8. **A fix job starts small** (user, 2026-12-07 16:45Z, "add it to the engine spec"): a fix round resumes the implementer's session only when that session is small; otherwise it starts a fresh fixer from the brief, the report and the findings.
9. **An engine job starts no agents of its own** (user, 2026-12-07 16:55Z, "add it alongside"): the engine already runs a review job after every implement and fix job, so a worker's own reviewer is a duplicate seat whose report also fills the worker's context.

## Non-goals

- Changing the protected list or which rules exist (`git_push`, `pr_merge`, `git_reset_hard`, branch force delete stay held).
- Letting a held worker continue in place (deferring the call): interactive workers cannot; the restart model stays.
- Asking the policy question once per queue instead of per spec.
- Approving holds by typed Discord text: only buttons.

## Anti-goals (a failure even if it works)

- An approval that covers a different call or file than the one the user saw on the card.
- A forged or stale Discord interaction approving a hold (button from another card, an old card after the call changed, a user not on the allowlist).
- A blanket `$TMPDIR` or `/tmp` exemption: `rm -rf $TMPDIR/..` must still be held.
- An engine that stays up forever with nothing parked and nothing queued.

## Approaches considered

- **A. When nothing can run.** A1 (picked): stay running while any spec is `awaiting_you`; report and exit only at a true end. A2: keep the exit, auto-restart on an answer; rejected because the report is rewritten on every exit and each restart re-adopts state (three restarts on 2026-12-07).
- **B. Reach of one approval.** B1: exact call only, with the expiry bug fixed; rejected because a restarted worker rewords its edit (discord-noise: pass for the first Edit unused, the restarted worker's Edits had other hashes). B2 (picked): file holds by (spec, rule, path) for 1 h; Bash exact.
- Scratch exemption by blanket `$TMPDIR`: rejected (anti-goal). By the hook receiving the session's own scratchpad path: the hook input has `tool_name, tool_input, cwd, session_id` only; a path pattern needs no new input.
- Metrics: memoise only (idea text): fixes loops of calls, not the single 55 s call; so both.

## Decided design

### 1. Scratch exemption (`engine/lib/engine/hold.js`)
- An `isScratch(realpath)` check: matches `^/(private/)?tmp/claude-<uid>/s/[^/]+/scratchpad(/|$)` after realpath, where `<uid>` is the hook process's own uid (`process.getuid()`), not any number. Any session's scratchpad of this user counts (lead's call): the hook input's `session_id` does not map to the `s/<n>` directory name, and scratchpad contents are throwaway by definition, so one worker removing another's scratch costs at most a rerun; also any path under an entry of a new optional `engine.json` key `hold_allow_paths` (absolute paths, realpath'd; adds only).
- `outside_worktree` rules treat a scratch target as inside. `improve_protected` rules are unaffected (they are about in-worktree files).
- Bash: before judging the target words, collect leading `NAME=<literal>` assignments in the command text that precede the rm match (literal = no `$`, backtick, glob or command substitution; quotes removed) and substitute `$NAME` / `${NAME}` in target words. Anything still unsafe stays outside (fail closed).
- A `rm -rf` whose target resolves to the scratchpad root itself or above it (e.g. `…/scratchpad/..`) is not scratch.

### 2. Passes (`core.js` hold_pass, `hold.js` decide, `holds` table)
- Pass expiry = pass creation time + 3600 s (was `answered_at` + 3600 s).
- File-rule pass: `holds` row gains `rule` and `path` (realpath); `decide` allows a file call of the same spec whose rule and realpath match an unexpired file pass; such a pass is reusable within its hour and each use emits `hold_pass_used`.
- Bash pass: unchanged key (call hash), one use.
- Calls dropped as `job already held` are recorded with the park (stored list) so the answer covers them too when they are file calls on the same path; other dropped calls still ask on their own.

### 3. Policy answer (`core.js` writeSignal / restamp / policyCheck)
- Applying an approve to a `core:policy` wait writes the spec's `policy_version`/`policy_hash` in the same transaction that sets it `running`. policyCheck no longer sees a stale stamp. A `restamp` command that finds the stamp already current is a no-op.
- The stamp written is the policy **named in the question** (the `→<new>` tag the user saw), stored with the wait when it parks (lead's call). If the engine's policy changed again before the answer, the next policyCheck asks once more, naming the newer change: the user never approves rules they were not shown. A deny on a policy wait is unchanged.

### 4. Idle instead of exit (`core.js` atEnd / finish / failParked, `engine start`)
- `atEnd` is true only when no spec is running, queued, or `awaiting_you` (and the inbox is empty). While specs are `awaiting_you`, the loop idles on the inbox (answers, desk taps, timers keep working; stale-wait reminders continue).
- Parked specs are no longer marked `failed — awaiting you` at idle; they stay `awaiting_you`. `failParked` runs only when the user stops the engine (`[Engine] stopped: …`) or the queue truly ends with specs still parked by a user `fail`.
- The morning report and `queue_finished` happen at the true end only.
- The lead's rules (`claude/orchestrator.md` Engine queue lines) are updated: `[Engine] stopped` no longer follows "every spec parked".
- How the user learns the engine is waiting: unchanged and sufficient. Each park already posts its card to the Discord home channel and types `[Engine] awaiting you: …` to the lead; `stale_wait` reminders (`[Engine] still awaiting you (<n> min): …`) keep coming to both while it idles. No new "idle" message.
- No idle cap (lead's call): an engine idling on parked specs costs nothing but the awake hold, and an answer at any time must work. A new `tmux-ctl engine stop` ends it on purpose: it runs today's end path (`failParked`, metrics record per spec, morning report, `[Engine] stopped: by the user`) and exits.
- States (lead's call): a parked spec stays `awaiting_you` while the engine idles, which `engine status`, the board and the desk already show. `failed — awaiting you` is written only by `engine stop` (and the report then lists those specs as today). A spec the user answers with `fail` becomes failed at once, as today, whatever else runs.

### 5. Metrics (`board/metrics.py`, engine record step)
- `find_plan`: per local branch, list candidate plan blobs once (`git ls-tree -r`), read their headers in one `git cat-file --batch` (or one `git grep -l` for the spec path) instead of one `git show` each; skip a blob identical to the working tree's; memoise results per (spec path, branch tip) within the process (covers `backfill-tasks --rederive`).
- Engine: the metrics record for a spec runs once when the spec ends (done, failed, dropped), with a non-blocking spawn and a 300 s timeout; a failure is logged as a failed step and never parks or delays another spec. No metrics record runs on a park.

### 6. Discord answers for holds (`engine/lib/desk/cards.js`, `actions.js`, `schema.js`, bridge rendering)
- A hold wait's card shows the exact call (tool and command or path, as today) plus **Approve** / **Deny** buttons. The button id carries a tag derived from the wait id and the stored `call_hash` (same shape as the confirm card's `ab:desk:<id>:confirm:<hashTag>`); the desk accepts the tap only if the wait is still open and its stored call hash matches the tag. A stale card answers "state changed; ask again" (existing behaviour).
- Holds on `git_push`, `pr_merge`, `git_reset_hard` and branch force-delete rules: Approve opens a confirm card first (one more tap); other rules (scratch-outside leftovers, `improve_protected`, other writes) apply on the first tap. **Builder's call: this confirm split is the lead's call, not the user's; the user may change it at approval.**
- Who may press: the bridge's existing allowlist; nothing new.
- Typed text approving a hold stays refused (the NEVER regex keeps the hold clause); only buttons answer holds.
- The answer goes through the same path as `tmux-ctl engine signal <spec> approve|deny` and is logged with `ruling … (user chose … from Discord <time>Z)`.

### 7. Answered = settled (`core.js` onSignal / staleWaits / stuckWait, `engine status`, desk cards, board)
- Today (2026-12-07 16:24Z): approvals given at 15:53Z for git-safety and discord-noise were stored as `answer_held` because S1 held the turn; `staleWaits` kept posting `[Engine] still awaiting you (30 min)` for them (`stuckWait` counts a held answer as stuck), and the pass, once created, would date from 15:53Z.
- `staleWaits` skips a spec whose stuck wait is answered (`answer_held`): no `still awaiting you` line, no reminder card, and the `.stale.json` entry is dropped (the tasks window stops showing it red).
- The answer is the decision; time spent waiting for the turn does not count against it. A pass created from a held answer expires 3600 s after it is created, when the answer is applied (§2), never from `answered_at`. Any other answer-derived deadline is measured from apply time too.
- `engine status` shows such a spec as `answered (<answer>), waits for <running spec>` instead of `awaiting_you`; the desk edits the wait's card the same way (buttons removed, "answered <answer> at <time>Z; resumes when <spec> is done"); the board's needs-you list drops it.
- On the answer itself, the lead line and the Discord reply say once: `[Engine] answered: <spec>: <answer>; resumes after <running spec>`.
- When the turn frees, held answers are applied in queue order (existing `turnFreeFor`), oldest answer first among equals.
- A later answer to the same wait (e.g. the user changes approve to deny before it is applied) replaces the held one; the confirmation line says so.

### 8. Fix jobs start small (`engine/lib/engine/strategy/spec_driven.js` fix dispatch, the claude-tmux backend's launch)
- Today (2026-12-07 16:34Z): S1's `fix10:1` was launched with `--resume 5588fb09…`, the session of `implement10:1` (Fable, high effort, 22 min, a 2.5 MB transcript of 77 user turns), because `RESUME_FIX_ROUNDS = 3` resumes the worker's session for fix rounds 1–3 whatever its size. The fixer started near a full context; a handoff of the window does not help, because the engine resumes by the recorded session id.
- Before a fix job resumes a session, the engine reads that session's context size: the last assistant message's `usage` in its transcript (`input_tokens + cache_read_input_tokens + cache_creation_input_tokens`; transcript at `~/.claude/projects/<cwd slug>/<session id>.jsonl`). It resumes only when that size is below **100,000 tokens** (`engine.json` `fix_resume_max_tokens` overrides). At or above it, or when the size cannot be read, the job starts fresh (`resume_of` unset, `fresh` true), exactly as rounds after `RESUME_FIX_ROUNDS` do today.
- A fresh fixer's brief carries the task brief path, the implementer's report path and the open findings (what a round-4 fresh fixer gets today); nothing new is invented for it.
- The decision is an event on the job: `fix_session` with `{resumed: true|false, tokens: <n>|null, limit: <n>}`, so `engine events` shows why a fixer started fresh.
- The same check applies to any other job kind that resumes a session (a held worker's restart after an approval, `engine pane restart`): resume below the limit, fresh at or above it.

### 9. No agents inside engine jobs (`claude/plugin/scripts/engine-hold.sh` → `engine/bin/hold.js`, `engine/lib/engine/hold.js`, the job brief writer)
- Today (2026-12-07 16:43Z): S1's `fix10:1` (Fable, ~360K context) started a teammate `reviewer-fix10` (Sonnet) to review its own fix, then waited on it; the engine's own `review10` job reviews the same diff after the fix. Neither `claude/worker.md` nor the engine's job brief says a worker must not start agents, and nothing blocks it.
- In an engine job (the hook sees `ENGINE_JOB` set), a call to the `Agent` tool is **denied** (not held: no park, no question to the user) with the reason `engine jobs start no agents: the engine reviews your work after this job; do the work yourself and write your report`. This covers every job kind (implement, fix, review, architect) and every `subagent_type`, including read-only ones and named teammates. The deny is an event on the job (`agent_denied`, with the requested name and type), counted in the morning report.
- The job brief gains one line under its report section: `You start no agents (no subagents, teammates or reviewers): the engine reviews this job's work in its own review job.`
- Outside engine jobs (no `ENGINE_JOB`) nothing changes: leads, lead-run teammates and `tmux-ctl agent` workers keep today's behaviour.

## Constraints

- No test touches the real `~/.local/state`, the live engine DB, the live tmux server, or real Discord (existing seams: `engine/test/*`, `claude/hooks/tests/test-engine-hold.sh`, `tools/discord-bridge/test/*`, `board/tests`).
- A running engine keeps the code it started with: the plan's real-state check restarts the live engine after merge.
- `engine/lib/engine/hold.js`, `engine/bin/hold.js`, `claude/plugin/scripts/engine-hold.sh` and `board/improve*.py` are on the protected list: an engine-run implementation of this spec will hold on them by design. Run this spec lead-run (teammates), not through the engine.

## Lead's calls (check these)

1. Pushes, merges, hard resets and branch force-deletes approved from Discord need a confirm tap; other holds apply on the first tap.
2. The scratch exemption covers any scratchpad of this user's uid, not only the worker's own session.
3. No idle cap; `tmux-ctl engine stop` is the way to end an idling engine on purpose.
4. A policy approval stamps the policy named in the question; a newer change asks again.
5. Parked specs stay `awaiting_you` while idling; `failed — awaiting you` appears only after `engine stop`.
6. Typed Discord text never approves a hold; only buttons.
7. A held answer can be changed until it is applied (today `engine signal` refuses it with "no open wait").
8. The resume limit is 100,000 tokens of the session's last recorded context, overridable in `engine.json`; an unreadable size starts fresh.
9. Engine jobs are denied every `Agent` call, read-only lookups included (a deny, not a hold); a job that needs a broad search does it with its own tools.

## Left to the builder

- Exact table/column changes for file passes and their migration.
- How the idle loop waits (existing inbox wake vs a timer).
- Test layout, and the real-state check: one scratch engine queue that parks on a scratch-folder `rm` (should not), on a protected edit (should), is answered by a simulated desk tap, and resumes without a restart.
