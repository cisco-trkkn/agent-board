`input-suggestion.txt`: `tmux capture-pane -p -e` of a held engine worker at its prompt (Claude Code, scratch run
2026-12-30). The input line holds only Claude's dim suggested prompt, so it is empty. `test_ctl_tell.zsh` derives the
typed-text screen from it by removing the dim code (`ESC[2m`). The permission dialog is `../approve/bash-git.txt`.

`real-*.txt`: `tmux capture-pane -p -e` of a scratch Claude Code v2.1.358 session (2026-12-31), nothing submitted.
`placeholder` is the untouched box (the `Try "…"` suggestion, dim). `draft-empty-first` is Ctrl+J then text,
`draft-try` is typed text that starts `Try "`, `draft-multi` is two lines of text with a blank one between.
