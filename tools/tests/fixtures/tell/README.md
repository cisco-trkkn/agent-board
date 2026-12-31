`input-suggestion.txt`: `tmux capture-pane -p -e` of a held engine worker at its prompt (Claude Code, scratch run
2026-12-30). The input line holds only Claude's dim suggested prompt, so it is empty. `test_ctl_tell.zsh` derives the
typed-text screen from it by removing the dim code (`ESC[2m`). The permission dialog is `../approve/bash-git.txt`.
