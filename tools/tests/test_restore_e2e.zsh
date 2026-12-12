# test_restore_e2e.zsh — `agent-board restore tick` after a (faked) reboot recreates two projects on a scratch tmux server.
# Isolation: a scratch tmux server (lib.zsh, -f /dev/null), TC_STATE in the scratch dir, TMUX_DASH_TMUX_ARGS pointing every
# tmux call at the scratch socket, a stub script for tmux-ctl/agent-board (it logs argv: the lead's `engine pane start`
# among them, so no lead is started here; test_pane_start_launchers.zsh runs that call for real), the layout child and
# `route` replaced by /usr/bin/true. The user's own tmux server, ~/.local/state and claude are never touched.
source "${0:A:h}/lib.zsh"
# reboot auto-restore reads kern.boottime (sysctl) and runs from a LaunchAgent: macOS only, board/restore.py has no Linux boot time
[[ "$OSTYPE" == darwin* ]] || { print -r -- "skip - restore e2e: macOS only (kern.boottime, launchd)"; print "ALL PASS"; exit 0 }
tt_setup claude
R="$TT_REPO"
export TMUX_DASH_TMUX_ARGS="-L $TT_SOCK_NAME"
unset TMUX TMUX_PANE
S() { "$TT_BIN" -L "$TT_SOCK_NAME" "$@" }   # the scratch server by socket name ($TMUX is unset: the restore must not rely on it)
export TC_LAYOUT=/usr/bin/true TC_RESTORE_ROUTE=/usr/bin/true
STUBS="$TT_DIR/stubs"; mkdir -p "$STUBS"
export CTL_LOG="$TT_DIR/ctl.log" LEAD_SRV="$TT_DIR/lead.srv"
# `engine status --unfinished` is a question, not an action: it is not logged, and answers 1 (no unfinished queue) unless the
# file $TT_DIR/unfinished-<project> exists (then 0, as the real command does for an unfinished queue). Every other call is logged.
print -r -- "#!/bin/zsh
if [[ \"\$1 \$2 \$3\" == 'engine status --unfinished' ]]; then
  [[ -e ${(q)TT_DIR}/unfinished-\${@[-1]} ]] && exit 0
  exit 1
fi
# the lead's start: the server it is pointed at, and whether it runs outside tmux
[[ \"\$1 \$2 \$3\" == 'engine pane start' ]] && print -r -- \"\${TMUX_DASH_TMUX_ARGS} TMUX=\${TMUX:-unset}\" > ${(q)LEAD_SRV}
print -r -- \"\$*\" >> ${(q)CTL_LOG}" > "$STUBS/ctl-stub"
chmod +x "$STUBS"/*
export TC_RESTORE_CTL="$STUBS/ctl-stub"
# a `claude` that only leaves a mark, first on the scratch server's PATH: a restore that still typed claude-orchestrator
# into a pane would run it, never the real claude
mkdir -p "$TT_DIR/stubbin"
print -r -- "#!/bin/sh
echo \"\$*\" >> ${(q)TT_DIR}/real-claude-ran" > "$TT_DIR/stubbin/claude"; chmod +x "$TT_DIR/stubbin/claude"
# a pane started by a command-line tmux client gets that client's PATH, not the server's: the stub goes first on both
export PATH="$TT_DIR/stubbin:$PATH"
S set-environment -g PATH "$PATH"
mkdir -p "$TT_DIR/projA" "$TT_DIR/projB" "$TC_STATE/restore" "$TC_STATE/discord/projA"
print -r -- $$ > "$TC_STATE/discord/projA/bridge.pid"    # a live pid: the bridge counts as up
python3 - "$TT_DIR" "$TC_STATE/restore/snapshot.json" <<'PY'
import json, sys
d, out = sys.argv[1:3]
json.dump({"boot": 1, "saved_at": 1.0, "restored": False, "awake": None, "projects": [
    {"name": "projA", "path": f"{d}/projA", "bridge": True,
     "lead": {"session_id": "11112222-aaaa-bbbb-cccc-ddddeeeeffff", "model": "opus", "discord": True}},
    {"name": "projB", "path": f"{d}/projB", "bridge": False, "lead": None}]}, open(out, "w"))
PY
cp "$TC_STATE/restore/snapshot.json" "$TT_DIR/seed.json"

python3 "$R/board/restore.py" tick; rc=$?
check "tick exits 0" test $rc -eq 0
check "session projA exists" S has-session -t "=projA"
check "session projB exists" S has-session -t "=projB"
check "lead A: started through engine pane start, with its model, resume sid and the prompt as its brief" grep -qxF -- "engine pane start --role lead --session projA --project projA --dir $TT_DIR/projA --model opus --resume 11112222-aaaa-bbbb-cccc-ddddeeeeffff --brief $TC_STATE/restore/resume-prompt.md" "$CTL_LOG"
check "lead A: one lead start"           test "$(grep -c '^engine pane start ' "$CTL_LOG")" = 1
check "lead A: the brief is the reboot prompt" grep -q '^The Mac was rebooted .*awake status\.$' "$TC_STATE/restore/resume-prompt.md"
check "lead A: the start names the session's server and runs outside tmux" test "$(<"$LEAD_SRV")" = "-S $(S display -p '#{socket_path}') TMUX=unset"
for pr in projA projB; do   # nothing is typed into a pane: the lead is the engine's to start
  pane="$(S capture-pane -J -p -t "=${pr}:claude")"; rc_p=$?
  check "pane $pr is readable and has no typed lead command" test $rc_p -eq 0 -a -z "$(grep -F claude-orchestrator <<<"$pane")"
done
check "ctl log: dash start" grep -qx 'dash start' "$CTL_LOG"
check "ctl log: bridge start for A" grep -qx 'discord bridge start --project projA' "$CTL_LOG"
check "ctl log: send -m for A" grep -q '^discord send --project projA -m Mac restarted at .*lead resumed (11112222) · bridge · keep-awake none' "$CTL_LOG"
check "ctl log: nothing for B" test -z "$(grep -F projB "$CTL_LOG")"
check "snapshot marked restored with results" python3 -c '
import json, sys
s = json.load(open(sys.argv[1]))
assert s["restored"] is True and "restored_at" in s and s["results"]["projA"]["status"] == "restored", s' "$TC_STATE/restore/snapshot.json"

n_before="$(wc -l < "$CTL_LOG" | tr -d ' ')"
python3 "$R/board/restore.py" tick
check "second tick: no new ctl calls (no second restore)" test "$(wc -l < "$CTL_LOG" | tr -d ' ')" = "$n_before"
check "second tick: one dash start in total" test "$(grep -cx 'dash start' "$CTL_LOG")" = 1

# --- the same restore under the LaunchAgent's environment: nothing but HOME, the plist PATH and the seams, /usr/bin/python3
# (3.9 on this Mac). Real /sbin/route, no TC_RESTORE_ROUTE: it proves sysctl and route resolve there. Skipped where there is no
# default route to find (a runner without network would sit in the 300 s wait).
if [[ "$OSTYPE" == darwin* ]] && /sbin/route -n get default >/dev/null 2>&1; then
  S kill-session -t "=projA"; S kill-session -t "=projB"
  rm -f "$CTL_LOG"
  : > "$TT_DIR/unfinished-projA"   # projA has an unfinished engine queue: the restore starts its engine (spec section 11)
  git -C "$TT_DIR/projA" init -q   # an engine starts only in a folder that is its own git toplevel; projB stays a plain folder
  cp "$TT_DIR/seed.json" "$TC_STATE/restore/snapshot.json"   # the seeded older-boot snapshot again (the second tick above replaced it)
  check "launchd env: snapshot reset has two projects" test "$(python3 -c 'import json,sys; print(len(json.load(open(sys.argv[1]))["projects"]))' "$TC_STATE/restore/snapshot.json")" = 2
  # TMUX_TMPDIR (and the real one all.zsh records) must survive env -i, and every tmux call names the scratch socket by path
  # with -f /dev/null: a server started by mistake would otherwise load ~/.tmux.conf (continuum, resurrect) and outlive the run.
  scratch_sock="$(S display -p '#{socket_path}')"
  # (the claude stub's folder leads the plist PATH: a pane takes its PATH from the client that creates it)
  env -i HOME="$HOME" PATH="$TT_DIR/stubbin:$HOME/.local/bin:/opt/homebrew/bin:$HOME/.bun/bin:/usr/bin:/bin" TC_STATE="$TC_STATE" \
    ${TMUX_TMPDIR:+TMUX_TMPDIR=$TMUX_TMPDIR} ${TC_REAL_TMUX_TMPDIR:+TC_REAL_TMUX_TMPDIR=$TC_REAL_TMUX_TMPDIR} \
    TMUX_DASH_TMUX_ARGS="-S $scratch_sock -f /dev/null" TC_RESTORE_CTL="$TC_RESTORE_CTL" \
    TC_LAYOUT=/usr/bin/true /usr/bin/python3 "$R/board/restore.py" tick
  check "launchd env: tick exits 0" test $? -eq 0
  check "launchd env: both sessions recreated" test "$(S has-session -t "=projA" 2>&1 && S has-session -t "=projB" 2>&1; print $?)" = 0
  check "launchd env: ctl log has dash start and bridge start" test "$(grep -cE '^(dash start|discord bridge start --project projA)$' "$CTL_LOG")" = 2
  check "launchd env: lead A started through engine pane start" test "$(grep -c "^engine pane start --role lead --session projA --project projA --dir $TT_DIR/projA --model opus --resume 11112222-aaaa-bbbb-cccc-ddddeeeeffff --brief " "$CTL_LOG")" = 1
  check "launchd env: unfinished engine queue of A: engine start, none for B" test "$(grep -cE '^engine start --session projA$' "$CTL_LOG")" = 1 -a -z "$(grep -F projB "$CTL_LOG")"
  check "launchd env: snapshot marked restored" python3 -c 'import json,sys; assert json.load(open(sys.argv[1]))["restored"] is True' "$TC_STATE/restore/snapshot.json"
else
  print -r -- "skip - launchd env case: needs macOS and a default route"
fi
check "no restore reached the real claude" test ! -e "$TT_DIR/real-claude-ran"
tt_done
