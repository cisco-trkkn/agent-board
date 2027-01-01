# _ab_claude.zsh — sourced. The flags and PATH every agent-board Claude starts with.
AB_REPO="${${(%):-%x}:A:h:h}"
ab_claude_args() { print -r -- "--settings ${(q)AB_REPO}/claude/session-settings.json --plugin-dir ${(q)AB_REPO}/claude/plugin" }
# PATH with <repo>/bin first and only once: a later copy of it, or another checkout's bin before it, must not win.
ab_path() { local -a dirs=("$AB_REPO/bin" "${(@)path:#$AB_REPO/bin}"); print -r -- "${(@j.:.)dirs}" }
