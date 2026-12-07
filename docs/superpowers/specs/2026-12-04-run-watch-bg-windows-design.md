# Run watch: bg windows, deferred minors, lead stall label

Date: 2026-12-04 · Status: approved (user, 2026-12-04) · From ideas (2026-11-25, 2026-11-28): watch `tmux-ctl run` commands in `<project>-bg` windows; run-watch deferred minors M2-M5; lead stall detection blind under a long spinner label.

## Intent

The board's run watch (`board/watch.py`, caps in `docs/superpowers/run-caps.json`) kills a run in a `✦` teammate pane that passed its cap and whose CPU time stopped rising, then tells the teammate. Runs started with `tmux-ctl run`/`send` in the hidden `<project>-bg` windows (`tests`, `shell`, lanes like `tests·impl3`) are not watched, so a hung suite there blocks its caller until its own timeout, and lane windows closing under long runs have lost verdicts. Four minors were deferred from the run-watch review, and the lead's own stall check cannot read its token count while a long task label fills the spinner line.

## Goals

1. **Bg-window runs are watched the same way as `✦` panes** (user, 2026-12-04). A run in a `<project>-bg` window (including lanes) that passes its cap with CPU time not rising, under the same two-overview / 2-minute rule and the same TERM-then-KILL-by-PID procedure, is killed. The pane's root process is never a run. The kill is recorded in `kills.jsonl` like any other, with the window name.
2. **Whoever waits on it is told.** A lane `<win>·<name>` tells teammate `<name>` in its own pane: `[Watch] killed <cmd> after <n> min (cap <m> min) in <window>: report to the lead`. A shared window (`tests`, `shell`) tells the project lead with the `[Watch] killed …` line the orchestrator already handles. The caller's `tmux-ctl run` returns with the run's exit status, not hang.
3. **Run records:** the Activity run records (window, start time, cmd) are the source for which bg runs exist; the watch does not scrape panes for them.
4. **Minors** (each first confirmed still open on main; a closed one is noted in the plan and skipped):
   - M2: Claude detection matches by the process, not only argv0 (`node …/cli.js` runs count as Claude);
   - M3: caps apply to `zsh <script>.zsh` runs (match against the script path as well as the command line);
   - M4: the teammate told is the one whose pane ran the killed run, not the window's first Claude pane;
   - M5: the command text in `kills.jsonl`, the morning report's Seen section and Discord is redacted: values of `KEY=…`/`--token`/`--password`-style arguments and anything matching the repo's secret patterns are replaced with `***` before the 200-character cut.
5. **Lead stall detection reads the token count from a source a long label cannot cut**: the status-line tap / usage records the board already reads, or the transcript, instead of the spinner text. When no source has a count, the check says "unknown" and does not count it as standstill.

## Non-goals

- New caps or a change to the cap values; the stall thresholds.
- Watching processes outside agent-board's tmux server.
- An orchestrator rule to shorten task labels (goal 5 makes it unnecessary).

## Anti-goals

- Killing anything the user typed into a bg window themselves: only runs with an Activity run record (started through `tmux-ctl run`/`send`) are candidates.
- Writing an unredacted command line anywhere new.

## Constraints

- Tests on a scratch tmux server (`-f /dev/null`, short `TMUX_TMPDIR`, `TMUX=`/`TMUX_DASH_TMUX_ARGS` unset per the shared context), with a real hung process in a bg lane: killed after the cap, caller's `tmux-ctl run` returns, lane owner told; a run with no record is left alone.
- M5 redaction has table tests over known secret shapes (and a case that must not be redacted).
- Goal 5: one real check against a live status-line tap file, captured in the plan.

## Approaches

- **Bg runs:** (A, chosen) kill and tell, as for panes. (B) alert only, kill nothing: rejected by the user; a hung bg run would keep blocking its caller.
- **Stall label:** (A, chosen) read the count elsewhere. (B) an orchestrator rule for short `activeForm` labels: relies on discipline and breaks for any long label.

## Left to the builder

- How a run record maps to its process tree in the bg pane.
- The exact secret patterns, beyond the shapes named above.
- Task split and order.
