# Context guard warns earlier on a small context window — design

Proposed by: scout · Source: https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md (no date)

## Problem

`claude/hooks/context-size-guard.sh` warns at a fixed token count: `THRESHOLD="${CLAUDE_CONTEXT_WARN_TOKENS:-300000}"`
(line 11), compared with the transcript count from `board/ctxsize.py` (`last`, lines 23-26). The hook does not know how
large the session's context window is. On a session whose window is smaller than about 300K the guard never fires:
Claude Code compacts first, and the lead gets no `/handoff` warning before that.

The only window information the hook reads today is `context_window.used_percentage` from the statusLine tap (lines
47-58), and only for display (`docs/superpowers/specs/2026-12-11-context-guard-shows-cc-percent-design.md`: "No warning
by percentage"). The tap is written by `claude/statusline/agent-board-statusline` and can be missing, another session's
or older than 600 s, in which case the hook knows nothing about the window.

Claude Code's changelog now says: "Added `model` and `context_window.context_window_size` to what tool, permission and
Stop hooks receive". The guard runs on Stop and on PostToolUse (matcher `SendMessage|Agent`) as well as on
UserPromptSubmit (`claude/settings.json`), so on two of its three events the window size can arrive in the hook input
itself, with no tap.

What this does not give:

- The hook input carries no `used_percentage`, so the tap read stays as it is.
- The token count still comes from the transcript through `board/ctxsize.py`. No transcript or tap read is removed.
- The window size is not the working limit. The 2026-12-11 spec records a Fable session whose window reads 1M while
  Claude Code auto-compacts near 92% of a ~400K working limit, and
  `claude/statusline/tests/fixtures/statusline-sample.json` shows `context_window_size` 1000000 on a Haiku session too.
  A percentage computed from the window size would understate usage, so this design never computes one. The window
  size is used only to lower the threshold when the window is small. On the sessions seen so far (1M windows) nothing
  changes, which is why the value is low.

## Decisions

- The window size only ever lowers the warning threshold; it is never a denominator for a displayed percentage.
  *(proposed, not approved)*
- Effective threshold = the smaller of `CLAUDE_CONTEXT_WARN_TOKENS` (default 300000) and 75% of the window size.
  75% leaves room for a handoff before Claude Code's own compaction. *(proposed, not approved)*
- The cap also applies when the user set `CLAUDE_CONTEXT_WARN_TOKENS` by hand; a new variable
  `CLAUDE_CONTEXT_WARN_WINDOW_PCT` (default 75) changes the fraction, and 0 switches the cap off.
  *(proposed, not approved)*
- Window size source, in order: the hook input's `context_window.context_window_size`; else the fresh tap's field of
  the same name (same session, same 600 s rule as the percentage); else unknown, and the threshold is today's.
  The tap fallback is what covers UserPromptSubmit, which the changelog does not list. *(proposed, not approved)*
- No new per-session state file for the window size: the tap fallback is enough, and a session with neither source
  behaves as today. *(proposed, not approved)*
- When the cap does not apply, both texts are byte-identical to today's, so the existing checks in
  `claude/hooks/tests/test-context-size-guard.sh` stay unchanged. *(proposed, not approved)*
- When the cap applies, the limit clause names it: `(limit 150000, 75% of the 200K window)`.
  *(proposed, not approved)*
- The hook input's `model` is not used. The changelog line does not give its shape (the tap's is an object with `id`
  and `display_name`), and no rule in this design depends on the model: a per-model limit table was already rejected
  in the 2026-12-11 spec. *(proposed, not approved)*
- The plan's first task captures one real PostToolUse and one real Stop hook input from the installed Claude Code and
  stores them as fixtures, before any code changes. If the field is absent or not a number there, the spec is dropped.
  *(proposed, not approved)*
- The 50K band rule and the rule that Stop never records the band stay as they are. *(proposed, not approved)*

## Design

### `claude/hooks/context-size-guard.sh`

1. After the three existing `jq` reads of the input (lines 14-16), read the window size:
   `win=$(printf '%s' "$input" | jq -r '.context_window.context_window_size | numbers | floor' 2>/dev/null)`, then the
   existing digits test (`case "$win" in ''|*[!0-9]*) win= ;; esac`). A value of 0 counts as unknown.
2. Move the tap path computation (the `case "$sid"` block, lines 48-58) above the threshold comparison, and make it
   one `jq` call that yields both values from a tap that passes the existing tests (same `session_id`, numeric
   `received_at` within 600 s): `used_percentage` rounded, and `context_window.context_window_size` floored. Each is
   validated on its own, so a tap with a window size and no percentage still gives the window size, and the reverse.
   The tap is read only when the session id has the allowed shape, as now. Output format of the call: two lines,
   percentage then window size, an empty line for a missing value.
3. If `win` is still empty, take the tap's window size.
4. Compute the effective threshold:
   - `wpct="${CLAUDE_CONTEXT_WARN_WINDOW_PCT:-75}"`; not all digits, or above 100: use 75.
   - `eff=$THRESHOLD`; if `win` is set and `wpct` is above 0 and `win * wpct / 100` is below `THRESHOLD`, then
     `eff=$((win * wpct / 100))` and `capped=1`.
   - `THRESHOLD` that is not all digits: use 300000 (today a bad value makes the `-lt` test fail with a message on
     stderr; this fixes it in passing).
5. Every later use of `THRESHOLD` (the below-threshold test at line 26 and both texts) uses `eff`.
6. Texts. Not capped: unchanged. Capped, with `wk=$((win / 1000))`:
   - user line: `(limit ${eff}, ${wpct}% of the ${wk}K window)` in place of `(limit ${THRESHOLD})`;
   - model context: `past the user's ${eff}-token budget (${wpct}% of this session's ${wk}K window)` in place of
     `past the user's ${THRESHOLD}-token budget`.
   The percentage parts from the tap (`pct_msg`, `pct_ctx`) are unchanged and sit where they do now.
7. The header comment gains two lines: the window sources in order, and `CLAUDE_CONTEXT_WARN_WINDOW_PCT`.

The band stays `tokens / 50000`. With a 200K window the first warning comes at 150K (band 3) and the next at 200K, which
compaction reaches first; one warning per crossing is the intended result.

Cost: no new process on the common path. The input read adds one `jq` call; the tap read moves earlier, so it now also
runs on calls below the threshold (one `jq` on a small file per hook call). If that shows up in the hook's timing, the
plan may read the tap before the comparison only when the input gave no window size.

### `claude/settings.json`

No change: the guard is already registered for Stop, UserPromptSubmit and PostToolUse.

### `board/ctxsize.py`, `claude/statusline/agent-board-statusline`

No change. The tap already stores the whole payload, window size included.

## Error handling

- The hook never fails or blocks a prompt: every new read ends in a digits test, and any failure leaves `win` empty,
  which is today's behaviour.
- Input without `context_window`, with a string, null, negative or zero window size: unknown; falls to the tap, then
  to today's threshold.
- Tap missing, unreadable, not JSON, another session's, stale, or without a numeric window size: no tap window size.
  The percentage fallbacks of the 2026-12-11 spec are unchanged.
- Hook input and tap disagree on the window size: the hook input wins (it is this call's value); nothing is logged.
- `CLAUDE_CONTEXT_WARN_WINDOW_PCT` of 0: cap off. Not a whole number from 0 to 100: 75.
- A window so large that the cap is above `THRESHOLD` (the 1M case): no cap, texts unchanged.
- stderr stays empty in every case (the existing "stderr empty" check covers the new cases).

## Testing

In `claude/hooks/tests/test-context-size-guard.sh`, with the same isolation (temp `HOME`, `TC_STATE`, band dir, stub
reader). The `run` helper gains an optional window-size argument that adds `context_window.context_window_size` to
the input; the stub reader's token count becomes settable per case.

- Existing checks pass unchanged (no window size anywhere: old texts).
- Input window 1000000, 342000 tokens: texts byte-identical to the plain ones (cap not applied).
- Input window 200000, 160000 tokens, PostToolUse: warns; user line contains `(limit 150000, 75% of the 200K window)`;
  model context contains `past the user's 150000-token budget (75% of this session's 200K window)`.
  Mutation: drop the cap → no output.
- Same on Stop: `systemMessage` only, with the capped limit.
- Input window 200000, 140000 tokens: no output, and an existing band file for the session is removed.
- UserPromptSubmit with no window in the input and a fresh tap with window 200000, 160000 tokens: warns with the
  capped limit. Mutation: drop the tap fallback → no output.
- Same with the tap stale (601 s), another session's, or holding a string window size: no output.
- Input window 200000 and tap window 1000000: capped (input wins).
- Fresh tap with window 200000 and percentage 81, 160000 tokens: both the percentage part and the capped limit appear.
- `CLAUDE_CONTEXT_WARN_WINDOW_PCT=0`, window 200000, 160000 tokens: no output. `=50`: limit 100000. `=abc`: 75.
- `CLAUDE_CONTEXT_WARN_TOKENS=100000`, window 200000, 120000 tokens: warns with `(limit 100000)`, not capped.
- Input window `"200000"` (string), null, 0, -5: treated as unknown.
- Band: window 200000, PostToolUse at 160000 records band 3; a second run at 170000 is silent.
- Real-input check: the two captured fixtures (PostToolUse and Stop from the installed Claude Code, transcript path
  replaced as in `claude/hooks/tests/fixtures/stop-input.json`) run through the hook with a stub reader above the
  threshold; the hook reads a numeric window size from each. This is the check that the field has the name and
  position the changelog gives.

Run: `bash claude/hooks/tests/test-context-size-guard.sh`, then `zsh tools/tests/all.zsh`.

## Out of scope

- Any percentage computed from the window size, and any change to how the tap's `used_percentage` is shown.
- Warning by percentage (the 2026-12-11 spec's non-goal stands).
- Using `model`: no per-model limit table, no model name in the texts.
- Removing or replacing the transcript read in `board/ctxsize.py`.
- Storing the window size per session for UserPromptSubmit calls that have no tap.
- Changes to the statusLine tap, the board's usage gauges, or the hook registrations.
