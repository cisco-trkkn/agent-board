# `engine pane restart|swap <pane> --project <p>` as the board runs it (TMUX=<socket>,0,0, no TMUX_PANE or TC_SESSION), with
# two projects open: the snapshot is the named project's, not tmux's default session's, and the reply's last line is the
# engine's own. Scratch server; TC_LEAD_CMD runs fake_claude_tui.zsh in place of claude; TC_ENGINE_DIR is under TT_DIR.
source "${0:A:h}/lib.zsh"
R="${0:A:h:h:h}"
unset ENGINE_JOB ENGINE_PROJECT ENGINE_DIR ENGINE_WORKTREE TC_ENGINE TC_PROJECT TC_AGENT_DRYRUN TC_TMUX_CTL
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null
export TC_TMUX="$TT_BIN"
tt_setup claude
work="$TT_DIR/w"; mkdir -p "$work"
export HOME="$work/home" TC_CLAUDE_JSON="$work/claude.json"; mkdir -p "$HOME"
ln -s "${commands[zsh]}" "$TT_DIR/claude"
export TC_LEAD_CMD="${(q)TT_DIR}/claude -f ${(q)R}/tools/tests/fixtures/fake_claude_tui.zsh lead1"
export TC_LAYOUT=/usr/bin/true
mkdir -p "$work/stubbin"; print -r -- '#!/bin/sh' > "$work/stubbin/claude"; chmod +x "$work/stubbin/claude"
export PATH="$work/stubbin:$PATH"; tt set-environment -g PATH "$PATH"
C="$R/bin/tmux-ctl"
mkrepo() { mkdir -p "$1"; git -C "$1" init -qb main; git -C "$1" -c user.email=t@e -c user.name=T commit -q --allow-empty -m init }
lpane()   { tt list-panes -t "=${1}:claude" -F '#{pane_id}' }
lead_up() { tt capture-pane -p -t "=${1}:claude" 2>/dev/null | grep -q 'auto mode on' }
# board <args>: tmux-ctl with the environment board/server.py run_script gives it; out = stdout then stderr, as it reads them
board() {
  env -u TMUX_PANE -u TC_SESSION TMUX="${TMUX%%,*},0,0" "$C" "$@" > "$work/out" 2> "$work/err"; local rc=$?
  out="$(cat "$work/out" "$work/err")"; return $rc
}
for p in pa pb; do mkrepo "$work/$p"; DEV_NO_ATTACH=1 "$R/bin/dev" "$work/$p" > "$work/dev-$p" 2>&1; done
check "both leads run" eval 'tt_wait 20 lead_up pa && tt_wait 20 lead_up pb'
doc="$work/h.md"; print -r -- "# handoff" > "$doc"
# one of the two is not the server's default session, whichever that is
for p in pa pb; do
  old="$(lpane $p)"
  board engine pane swap "$old" --doc "$doc" --project $p; rc=$?
  check "$p: swap --doc queued (rc $rc: $out)" eval '(( rc == 0 )) && [[ "$out" == *"swap of $old queued from "* ]]'
  board engine pane restart "$old" --project $p; rc=$?
  last="${out##*$'\n'}"
  check "$p: restart exit 0 (rc $rc: $out)" test $rc -eq 0
  check "$p: the reply's last line is the engine's" eval '[[ "$last" == "restarted $old -> "* ]]'
  check "$p: a lead runs again" tt_wait 20 lead_up $p
done
tt_done
