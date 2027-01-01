source "${0:A:h}/lib.zsh"
R="${0:A:h:h:h}"            # the checkout under test, not the live install
tt_setup
stub="$(mktemp -d)"; trap 'rm -rf "$stub"; tt_teardown' EXIT INT TERM
print -r -- '#!/bin/sh
for a in "$@"; do printf "%s\n" "$a"; done
printf "PATH=%s\n" "$PATH"
printf "AGENT_BOARD_LEAD=%s\n" "$AGENT_BOARD_LEAD"' > "$stub/claude"; chmod +x "$stub/claude"
cfg="$(mktemp -d)"   # a HOME with no user override: the repo rules apply
out="$(HOME="$cfg" TC_TMUX="$TT_BIN" PATH="$stub:$PATH" $R/bin/claude-orchestrator)"; rm -rf "$cfg"
check "orchestrator uses -file flag"  grep -qxF -- '--append-system-prompt-file' <<< "$out"
check "orchestrator passes path"      grep -qxF -- "$R/claude/orchestrator.md" <<< "$out"
check "no prompt text in argv"        test -z "$(grep -F 'tmux-ctl run' <<< "$out")"
check "no default --name: Claude Code titles the session" test -z "$(grep -xF -- '--name' <<< "$out")"
# the lead keeps every tool: Claude Code copies a lead's --no-chrome and --disallowedTools onto each teammate, and a lead
# without Chrome or Artifacts sent the user to a plain `claude`, which has no agent-board plugin, settings or rules (2026-12-10)
check "lead keeps Chrome"              test -z "$(grep -xF -- '--no-chrome' <<< "$out")"
check "lead denies no tools"           test -z "$(grep -xE -- '--disallowed-?[Tt]ools' <<< "$out")"
outn="$(HOME=/nonexistent TC_TMUX=/nonexistent PATH="$stub:$PATH" $R/bin/claude-orchestrator --name mine 2>&1)"
check "user --name passes through once" test "$(grep -cxF -- '--name' <<< "$outn")" = 1
check "user --name value kept"          grep -qxF -- 'mine' <<< "$outn"
check "worker rules via -file"        grep -qF -- "--append-system-prompt-file $R/claude/worker.md" <<< "$(HOME=/nonexistent TC_AGENT_DRYRUN=1 $R/bin/tmux-ctl agent w --force 'a b' 2>&1)"
check "no inline worker.md"           test -z "$(grep -F '$(<~/.claude/worker.md)' $R/bin/tmux-ctl)"

# agent-board session config on every launcher
check "orchestrator passes --settings"      grep -qxF -- '--settings' <<< "$out"
check "orchestrator settings path"          grep -qxF -- "$R/claude/session-settings.json" <<< "$out"
check "orchestrator puts <repo>/bin first"  grep -qE "^PATH=${R}/bin:" <<< "$out"
check "set-environment AGENT_BOARD_REPO"    test "$(tt show-environment -t '=tt:' AGENT_BOARD_REPO 2>&1)" = "AGENT_BOARD_REPO=$R"
check "lead marker exported to claude"       grep -qxF 'AGENT_BOARD_LEAD=1' <<< "$out"
sessenv="$(tt show-environment -t '=tt:' 2>&1)"
check "session env was read (has AGENT_BOARD_REPO)" grep -q '^AGENT_BOARD_REPO=' <<< "$sessenv"
check "lead marker not in the tmux session env"     test -z "$(grep '^-*AGENT_BOARD_LEAD' <<< "$sessenv")"
check "set-environment PATH has <repo>/bin" grep -qE "^PATH=${R}/bin:" <<< "$(tt show-environment -t '=tt:' PATH 2>&1)"
out2="$(TC_TMUX=/nonexistent PATH="$stub:$PATH" $R/bin/claude-orchestrator 2>&1)"
check "failing set-environment does not stop the launch" grep -qxF -- '--settings' <<< "$out2"

# ab_path alone, on a PATH that holds <repo>/bin late and twice
abp() { PATH="$1" /bin/zsh -fc 'source "$1/bin/_ab_claude.zsh"; ab_path' _ "$R" }
# mutation: return PATH as it is when <repo>/bin is in it -> the first two fail
check "ab_path: a late <repo>/bin comes first, once" test "$(abp "/a:/b c:$R/bin:/usr/bin:$R/bin")" = "$R/bin:/a:/b c:/usr/bin"
check "ab_path: another checkout's bin does not stay in front" test "$(abp "/other/bin:$R/bin")" = "$R/bin:/other/bin"
check "ab_path: an absent <repo>/bin is added" test "$(abp "/usr/bin:/bin")" = "$R/bin:/usr/bin:/bin"

# a clone in a directory with a space (and a quote): each path is one argv word, no backslash left over
sp="$(mktemp -d)/my proj's"; mkdir -p "$sp"; sp="${sp:A}"; cp -R "$R/bin" "$R/claude" "$sp/"
out3="$(HOME="$sp" TC_TMUX=/nonexistent PATH="$stub:$PATH" "$sp/bin/claude-orchestrator" 2>&1)"
check "spaced repo: --settings value is the plain path"   grep -qxF -- "$sp/claude/session-settings.json" <<< "$out3"
check "spaced repo: --plugin-dir value is the plain path" grep -qxF -- "$sp/claude/plugin" <<< "$out3"
check "spaced repo: no backslash in any argument"         test -z "$(grep -F -e '\' <<< "$out3")"
rm -rf "${sp:h}"

dry="$(TC_AGENT_DRYRUN=1 $R/bin/tmux-ctl agent w --force "a b" 2>&1)"
check "agent line cds to the repo root right after the env clear" grep -qF "AGENT_BOARD_LEAD; cd -- ${(q)R} && CLAUDE_MD_REVISE_HOOK=0" <<< "$dry"
check "agent dry run keeps DRYRUN task"     grep -qF 'DRYRUN task: a b' <<< "$dry"
check "agent line has --settings"           grep -qF -- "--settings $R/claude/session-settings.json" <<< "$dry"
check "agent line has PATH=<repo>/bin:"     grep -qF -- "PATH=$R/bin:" <<< "$dry"
check "agent line has AGENT_BOARD_REPO"     grep -qF -- "AGENT_BOARD_REPO=$R" <<< "$dry"
tt_done
