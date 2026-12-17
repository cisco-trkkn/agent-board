# tmux-ctl panes --json on a scratch server: a fake Claude TUI in `claude` and in `✦ mate` gives two rows, lead and teammate.
source "${0:A:h}/lib.zsh"
C="${TC_CTL:-$TT_REPO/bin/tmux-ctl}"
tt_setup claude "✦ mate" shell
ln -s "${commands[zsh]}" "$TT_DIR/claude"
FAKE="$TT_REPO/tools/tests/fixtures/fake_claude_tui.zsh"
for w in claude "✦ mate"; do
  tt send-keys -t "=tt:$w" -l -- "exec $TT_DIR/claude -f $FAKE m1"
  tt send-keys -t "=tt:$w" Enter
done
rows_ok() { local j; j="$($C panes --json 2>/dev/null)" || return 1; print -r -- "$j" | jq -e '(.panes|length)==2' >/dev/null; }
tt_wait 20 rows_ok
out="$($C panes --json 2>&1)"
check "valid JSON"            zsh -c "print -r -- ${(q)out} | jq -e . >/dev/null"
check "two claude rows"       zsh -c "print -r -- ${(q)out} | jq -e '.panes|length==2' >/dev/null"
check "roles lead, teammate"  zsh -c "print -r -- ${(q)out} | jq -e '[.panes[].role]|sort==[\"lead\",\"teammate\"]' >/dev/null"
check "both at a prompt"      zsh -c "print -r -- ${(q)out} | jq -e 'all(.panes[]; .state==\"prompt\")' >/dev/null"
check "project is the feed key" zsh -c "print -r -- ${(q)out} | jq -e '.project==\"tt\"' >/dev/null"
tt_done
