# Engine and desk controls: change an answer, honest budget card, pauses, answered parks first

Date: 2026-12-15
Status: approved by the user 2026-12-15 (after builder check)
Ideas: agent-board ideas 256, 257, 258, 260, 261 (regroup 2026-12-15)

## Why

Five snags from the 2026-12-11 and 2026-12-15 queue runs, all where the user, remote on Discord, could not steer the
engine the way they meant to:

- A mistaken Deny tap on S1 b's approval hold could not be changed from Discord. The engine accepts a replacing
  answer (`tmux-ctl engine signal` did it), but the tapped card was used and a re-posted copy answered "state
  changed; ask again". The user had to go to the terminal.
- The budget card said "I recommend: fail — the spec is looping" for S1 a, which was on its last of 14 tasks with
  steady progress. The default budget (60 attempts, 5M tokens) ignores plan size.
- The night watch nagged "you have been idle N min" every 15 min while the engine was stopped on purpose at 95%
  weekly usage. There is no way to pause the engine until a time.
- S1 a's budget park was answered while S1 b had started; S1 a could not resume first.
- The user wants the engine to stop spending on its own when usage reaches a level they choose (50%, 65%, …).

Success: the user steers all of this from Discord with buttons and short words, and the engine's cards tell the
truth.

## Goals

1. **Change answer.** A tapped approval-hold card keeps a **Change answer** button until its spec resumes. Pressing
   it posts a fresh Approve/Deny card for the same hold; a tap there replaces the stored answer, in either direction.
2. **Honest budget card.** Recommend approve while the spec progresses; say "looping" only when it does not; size the
   default budget from the plan.
3. **Pauses and a quiet night watch.** `pause` takes an optional end time; the engine resumes by itself. The board's
   idle nag is silent while the engine is paused, stopped by the user, or waiting out a usage limit.
4. **Answered parks first.** An answered park resumes ahead of a running spec that has not yet run an implement job.
5. **Usage-threshold soft pause.** A configurable usage percentage per limit (weekly, 5-hour) pauses the engine
   softly: the running job finishes, no new job starts, and it resumes when that limit resets.

## Non-goals

- No change to who may answer: typed Discord text still never answers an approval hold; only a hold button does.
- No `yield <spec>` word (user chose automatic, 2026-12-15).
- No hard stop on a usage threshold: the running job is never killed.
- No change to the engine's existing usage-limit pause (`[Engine] paused: usage limit until …`) beyond sharing its
  state with the new pauses.

## Anti-goals (a failure even if it works)

- A Change answer button that is shown but cannot work (the spec already resumed, the wait is gone).
- Any path that lets a hold be answered by text, by a lead, or by a stale card.
- A threshold pause that kills or abandons a running job, or leaves the board nagging during it.
- Two places deciding when to pause (see Approaches).

## Constraints

- Approval-hold safety stays: a hold answer comes only from a hold button whose tag matches the wait
  (`engine/lib/desk/actions.js:148`, `holdTag`).
- The engine CLI usage line is pinned by `engine/test/engine_cli.test.js:90` and `engine/test/engine_stop.test.js:246`
  (it must end `|note|stop>`; a new subcommand goes before `stop`). `tmux-ctl help` prints its header with a
  hard-coded sed range (bump it if the header grows).
- `engine/lib/engine/hold.js` and `claude/worker.md` are protected (`docs/superpowers/improve/protected.txt`); this
  spec should not need them. If it does, the plan says so and that task runs lead-side.
- Usage data comes from the statusLine tap the engine already reads (`tapReset`, `engine/lib/engine/core.js:200`):
  `rate_limits.five_hour` / `rate_limits.seven_day` with `used_percentage` and a reset time. No new data source.

## How it works today (recon, 2026-12-15)

- Hold cards: `questionCards` (`engine/lib/desk/index.js:169-178`) posts one card per open wait that has no card;
  `onTap` (`:93-118`) needs the card unused and `openWaitFor(spec)` to be its wait. `onSignal`
  (`engine/lib/engine/core.js:765-785`) sets `answered_at` at once and emits `answer_held` while another spec holds
  the turn; `answerableWait` (`engine/lib/engine/inbox.js:99`) lets a later signal replace that answer. The desk
  cannot: the wait is no longer open and the card is used (`answeredCards`, `index.js:202-221`).
- Budget: `DEFAULT_BUDGET = {attempts: 60, tokens: 5000000}` (`engine/lib/engine/policy.js:41`), park at
  `core.js:1584-1590`, `capRecommendation` (`core.js:429-435`) approves only on 3 recent `task_complete` with no
  `fix_round`, else "the spec is looping" (`policy.js:25`).
- Pause: desk `pause`/`resume` set `desk_state.paused` (`actions.js:153-156`), checked at `core.js:1567` and `:1782`.
  The usage-limit pause is a `usage_reset` timer (`core.js:565-574`, fires at `:696-701`). `engine stop` ends the
  process (`cli.js:680`). The board's `lead_idle` (`board/notify.py:41-45`, 900 s) and its `[Watch]` nudge
  (`board/watch.py:153-156`, `:252`) never consult the engine.
- Order: `startQueued` (`core.js:1779-1805`) gives answered parks priority over queued specs, but never over the
  turn holder. Desk `reorder` moves only queued specs (`actions.js:176-186`).

## Approaches

- **A. The engine owns pausing (chosen by the user).** Every pause (manual, timed, usage threshold, usage limit)
  is engine state with an optional resume time; the engine reads usage itself and posts the line; the board asks
  the engine whether it is paused. One mechanism, extending today's `usage_reset` timer and `desk_state.paused`.
- B. The board watches usage and sends `pause`. Less engine code, but two deciders, and threshold pausing stops when
  the board is down.
- C. Five separate specs. Independent merges, but parts 3/5 share pause state and parts 1/4 share answered-park
  logic; five queue approvals.

Chosen: A, as one spec in five parts.

## Design (decided with the user)

### Part 1: Change answer

- When a hold card is answered (tap, or `answer_held`), its edit keeps one button, **Change answer**, while the
  spec's answer is held (answered, not yet resumed: the wait `answerableWait` would return).
- Pressing it posts a fresh hold question card for the same wait, with Approve and Deny buttons tagged as today
  (`holdTag`). Its tap goes through the normal hold path and replaces the stored answer via `inbox.signal`,
  producing the existing `(replaces <old>)` line. Either direction is allowed (user: "no case where it shouldn't be
  allowed").
- Once the spec resumes (the answer is consumed), every card for that wait loses its buttons; a press on a stale
  button answers "already resumed; nothing to change".
- The Confirm-first rule (`CONFIRM_FIRST`) applies to the fresh card exactly as to a first card.

### Part 2: Honest budget card

- Recommend **approve** when the spec has progressed: at least one `task_complete` since the previous budget
  reservation window (the builder picks the precise window; it must make S1 a's case — steady completions with
  occasional fix rounds — recommend approve). Card reason: "budget too small for a plan this size".
- Recommend **fail — looping** only when the same task has had fix rounds and no task completed in that window.
- Default budget scales with the plan: attempts = max(60, 5 × plan task count); tokens scale by the same factor
  over today's default ratio (builder's call on the exact formula; state it in the plan). A project `policy.json`
  budget and a spec row's `budget_attempts`/`budget_tokens` still override.

### Part 3: Pauses and a quiet night watch

- Desk word `pause` gains an optional end: `pause until 07:00` (local time, next occurrence) and `pause 2h` /
  `pause 30m`. Plain `pause` stays indefinite. `resume` clears any pause.
- CLI: `tmux-ctl engine pause [--until <time>|--for <dur>]` and `tmux-ctl engine resume` (via `engine pause` /
  `engine resume` subcommands, placed before `stop` in the usage line).
- A timed pause is engine state with a resume time (sharing the `usage_reset` timer mechanism); when it fires the
  engine posts `[Engine] resumed` and dispatches again.
- `[Engine] paused: <reason> until <time>` is posted once per pause (reason: `by you`, `weekly usage 65%`, `usage
  limit`).
- The engine exposes its pause state (`tmux-ctl engine status` header line, e.g. `paused: <reason> until <time>` or
  `stopped: by the user`). The board's `lead_idle` stall and the `[Watch]` idle nudge are skipped while the engine
  for that project is paused, stopped by the user, or usage-paused.

### Part 4: Answered parks first

- In `startQueued`, an answered park also resumes ahead of the turn holder when that holder has not yet started an
  implement job (it has only planned or set up). The holder goes back to `queued` at its old position and keeps its
  branch, worktree and plan; nothing it did is lost.
- A holder that has started an implement job keeps the turn; the `resumes after <holder>` text stays accurate.

### Part 5: Usage-threshold soft pause

- Thresholds per limit, `weekly` (default) and `5h`, any whole percentage 1–100.
- Set in the project's engine `policy.json` (default: none), and at runtime by Discord `pause at 65%`,
  `pause at 50% 5h`, `pause at off [5h|weekly]`, or `tmux-ctl engine pause --at 65 [--window 5h|weekly]` /
  `--at off`. A runtime setting overrides `policy.json` until cleared and survives engine restarts.
- The engine checks the tap's `used_percentage` for each configured limit before dispatching a job. At or above the
  threshold: soft pause — the running job finishes, no new job or spec starts, post
  `[Engine] paused: weekly usage 65% (threshold 65%) until <reset time>`, and resume automatically at that limit's
  reset (same timer as Part 3). After the reset it resumes only if usage is below the threshold.
- No tap with `rate_limits`: no threshold pause (log one `usage_unknown` event per run, not a pause).
- `status` (Discord word and CLI) shows the active thresholds.

## Decisions after the builder check (approved by the user 2026-12-15)

User's answers:
- `resume` during a usage-threshold pause overrides the threshold once: the engine runs until that limit resets,
  then watches the threshold again.
- When usage crosses a threshold mid-job, post at once: `[Engine] pausing after the running job: weekly usage 66%
  (threshold 65%)`; the running job still finishes.

Lead's calls (shown to and approved by the user):
- Pause kinds (manual, timed, usage threshold, usage limit) are stored separately; the engine runs only when none is
  active. `resume` clears manual and timed pauses, and overrides an active threshold pause until that limit's reset.
- Pause state reaches the board through a small per-project pause-state file the engine writes on every change
  (reason, until, stopped-by-user); the board reads the file, runs no command. `engine stop` marks stopped-by-user,
  `engine start` clears it; a crash leaves no mark, so the nag still fires then.
- Change answer: only the tapped card's edit changes. A fresh card reuses the wait's `holdTag` (same wait, same
  call); its tap is checked against `answerableWait`, not `openWaitFor`. Each Change answer press uses (removes
  buttons from) earlier live cards for that wait, so only the newest card answers. A tap after the spec resumed
  answers "already resumed; nothing to change".
- Answered parks first: a holder mid-way through a planning/setup job is never killed; the parked spec takes the turn
  when that job ends. A holder past its first implement job keeps the turn.
- Budget: recommend approve when any `task_complete` happened in the last 10 attempts; "looping" only when none did
  (this rule replaces the fix-round rule). Default tokens = 5,000,000 × attempts / 60. The test uses S1 a's real
  event history from the engine database when it is still there, else a synthetic history of the same shape.
- Usage: a tap older than 15 min counts as unknown (no threshold pause on it). Both limits over: wait for the later
  reset. After a reset, wait up to 15 min for a tap received after the reset before resuming. Compare the raw
  `used_percentage` with `>=` (64.9 does not trip 65). `usage_unknown` is logged once per engine start.
- Times are the machine's local zone; a time already past today means tomorrow.
- `pause …` words are desk command words (`engine/lib/desk/match.js`), so they never answer a hold; the plan checks
  the parser handles `pause at 65%`, `pause at off 5h`, `pause until 07:00`, `pause 2h`.
- `[Engine] resumed: <reason>` names why (by you, timer, limit reset). Discord `status` shows active pauses and
  thresholds, with tests.
- The plan checks `engine/lib/engine/cli.js` for an existing `pause` handler and flags any task that must touch the
  protected `engine/lib/engine/hold.js` (that task runs lead-side).

## Left to the builder

- Exact budget-progress window and token scaling (Part 2), stated in the plan with a test for S1 a's shape.
- Storage of pause state and thresholds (a `desk_state` key or a new table) and how the board reads it (CLI call or
  the engine database read-only).
- Card text and button labels beyond those named here.
- Task split and tiers; each part should be testable on its own.
