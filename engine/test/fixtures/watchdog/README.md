# scratch-snapshot.json: origin

A real `tmux-ctl panes --json` output, captured once on 2026-12-11 from a scratch tmux server. Not hand-written.

- **Setup:** that of `tools/tests/test_watchdog_real_tick.zsh`: `tt_setup claude "✦ mate" shell` (its own server, `-f /dev/null`) and the fake TUI `tools/tests/fixtures/fake_claude_tui.zsh`, run through a `claude` symlink to zsh in `claude` and in `✦ mate`, captured once both rows read `prompt`.
- **Command:** `"$C" panes --json | jq .`, with `$C` this checkout's `bin/tmux-ctl`.
- **Versions:** tmux 3.8. The "Claude" in both panes is the fake TUI stub from this checkout; no real Claude ran.
- **Normalisation, the only edits:** the test's temp dir (`$TT_DIR`) → `/tmp/tctest.X`, the checkout path → `/repo`.
- **Not covered:** no statusline tap (`output_tokens` and `context_tokens` are null, `tokens_src` is `unknown`), no transcript or session id, no runs (`runs` is empty), no lead `teammates` list (so no teammate `owner`), and no state other than `prompt`.
