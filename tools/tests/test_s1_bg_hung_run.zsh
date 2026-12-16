#!/bin/zsh
# serial: its return-time bound (cap + 2 snapshots + 20 s) fails under the load of the parallel phase
# Real run (spec S1): a hung `tmux-ctl run` in a bg lane, on a scratch tmux server with a real engine. The engine's
# watchdog (rule 4) kills it after its cap, the caller's `run` returns 143, and the lane's owner is told in its own
# pane. A hung command typed into the bg `shell` window, with no run record, is left alone though it is past its cap.
# The lead and both teammates are fake claude TUIs; their aged records and transcripts come from fixtures/s1/aged_state.zsh.
source "${0:A:h}/lib.zsh"
source "${0:A:h}/fixtures/s1/aged_state.zsh"
zmodload zsh/datetime
R="$TT_REPO"; CTL="$R/bin/tmux-ctl"
unset -m 'ANTHROPIC_*'
unset ENGINE_JOB ENGINE_PROJECT ENGINE_DIR ENGINE_WORKTREE TC_ENGINE TC_PROJECT TC_AGENT_DRYRUN TC_TMUX_CTL   # a run inside an engine job has them
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null
export TC_TMUX="$TT_BIN"
[[ "${LC_ALL:-${LC_CTYPE:-$LANG}}" == *[Uu][Tt][Ff]* ]] || export LC_ALL=en_US.UTF-8   # the `✦ mate` window name
real_home="$HOME"
work="$(mktemp -d "${TMPDIR:-/tmp}/s1hung.XXXXXX")"; work="${work:A}"
export HOME="$work/home" TC_CLAUDE_JSON="$work/claude.json"; mkdir -p "$HOME" "$work/bin"
# nothing here may start a real claude (rule 6 restarts a lead with no transcript): a stub that only leaves a mark
print -r -- "#!/bin/sh
echo \"\$*\" >> ${(q)work}/real-claude-ran" > "$work/bin/claude"; chmod +x "$work/bin/claude"
export PATH="$work/bin:$PATH"

# every process of the scratch server (its panes, the engine, the runs), then the server itself: by PID only
typeset -a STARTED
tree() { ps -ax -o pid=,ppid= | awk -v root="$1" '{kid[$2]=kid[$2] " " $1} function walk(p, i, n, a) { print p; n=split(kid[p], a, " "); for (i=1; i<=n; i++) walk(a[i]) } END { walk(root) }' }
alive() { local p; for p in $STARTED; do kill -0 $p 2>/dev/null && return 0; done; return 1 }
none_alive() { ! alive }
stop_all() {
  [[ -n "$server" ]] || return 0
  kill -0 $server 2>/dev/null && STARTED=(${(u)STARTED} ${(f)"$(tree $server)"})
  STARTED=(${(u)STARTED})
  [[ -n "$engine" ]] && kill $engine 2>/dev/null      # first: the watchdog must not act on a server being torn down
  local p; for p in ${STARTED:#$server}; do kill $p 2>/dev/null; done
  kill $server 2>/dev/null
  tt_wait 10 none_alive || for p in $STARTED; do kill -9 $p 2>/dev/null; done
}
server= engine=
cleanup() { stop_all; tt_teardown; rm -rf "$work" }
trap cleanup EXIT INT TERM

tt_setup claude
server="$(tt display -p '#{pid}')"
tt set-environment -g PATH "$PATH"

repo="$work/repo"; mkdir -p "$repo/docs/superpowers"; git -C "$repo" init -qb main
git -C "$repo" -c user.email=t@e -c user.name=T commit -q --allow-empty -m init
print -r -- '{"watchdog": {"tick_s": 1, "r4_flat_s": 2}}' > "$repo/docs/superpowers/run-caps.json"
# default_s 5 too: the command with no record is past its cap, so only the missing record protects it
print -r -- '{"default_s": 5, "caps": [{"match": "sleep 100000", "cap_s": 5}]}' > "$work/run-caps.json"
export TC_RUN_CAPS="$work/run-caps.json"
tt set-environment -g TC_RUN_CAPS "$TC_RUN_CAPS"

ln -s "${commands[zsh]}" "$TT_DIR/claude"
fake="exec ${(q)TT_DIR}/claude -f ${(q)R}/tools/tests/fixtures/fake_claude_tui.zsh"
tt respawn-window -k -t '=tt:claude' "$fake lead"
lead="$(tt display -p -t '=tt:claude' '#{pane_id}')"
mate="$(tt new-window -d -P -F '#{pane_id}' -t '=tt:' -n '✦ mate' "$fake mate")"
mate2="$(tt new-window -d -P -F '#{pane_id}' -t '=tt:' -n '✦ mate2' "$fake mate2")"
up() { tt capture-pane -p -t "$1" 2>/dev/null | grep -q 'auto mode on' }
for p in $lead $mate $mate2; do check "fake claude up in $p" tt_wait 15 up $p; done
aged_state "$HOME" "$TC_STATE" "$server" "$lead" "$mate" "$mate2"
# everything the mate pane draws: its input line holds each line typed into it
tt pipe-pane -t "$mate" "cat >> ${(q)work}/mate.out"
tt pipe-pane -t "$lead" "cat >> ${(q)work}/lead.out"
# typed <file> <line>: the input line of that pane was exactly <line>
typed() { tr '\r' '\n' < "$1" 2>/dev/null | grep -qxF -- "❯ $2" }

# the bg session, and the mate's lane in it (what `run tests` opens for the mate while `tests` is busy)
( cd "$repo" && "$CTL" run tests true ) >/dev/null 2>&1
check "the bg session is up" tt has-session -t '=tt-bg'
tt new-window -d -t '=tt-bg:' -n 'tests·mate' -c "$repo"
tt set-option -w -t '=tt-bg:tests·mate' @tc_lane 1

# the engine, in a window of the scratch session; `exec` all the way, so the pane's PID is the engine's
engine="$(tt new-window -d -P -F '#{pane_pid}' -t '=tt:' -n eng -c "$repo" "exec ${(q)CTL} engine start --here > ${(q)work}/engine.log 2>&1")"
beat() { grep -q 'watchdog_beat' "$TC_STATE/feed/tt.jsonl" 2>/dev/null }
check "the engine's watchdog ticks" tt_wait 30 beat

# the command with no record, typed straight into the bg shell window, well before the run
tt send-keys -t '=tt-bg:shell' 'sleep 100001' Enter
shellpane="$(tt display -p -t '=tt-bg:shell' '#{pane_pid}')"
norec=
norec_up() { norec="$(pgrep -P $shellpane -f 'sleep 100001')"; [[ -n "$norec" ]] }
check "sleep 100001 runs in the bg shell window" tt_wait 10 norec_up

# the hung run, from the mate's pane
t0=$EPOCHREALTIME
( cd "$repo" && TMUX_PANE="$mate" "$CTL" run -t 90 'tests·mate' 'sleep 100000' > "$work/run.out" 2>&1; print $? > "$work/run.rc" ) &
runner=$!; STARTED+=($runner)

snap() { "$CTL" panes --json > "$work/snap.json" 2>/dev/null }
watched() { snap && jq -e '.runs[] | select(.cmd == "sleep 100000" and .candidate)' "$work/snap.json" >/dev/null }
check "the run is watched" tt_wait 15 watched
aged_touch "$TC_STATE"
want="$(jq -nc --arg l "$lead" --arg m "$mate" --arg m2 "$mate2" --args '[[$l,"lead",$ARGS.positional[0]],[$m,"teammate",$ARGS.positional[1]],[$m2,"teammate",$ARGS.positional[2]]] | sort' "${AGED_SIDS[@]}")"
got="$(jq -c '[.panes[] | [.pane, .role, .session_id]] | sort' "$work/snap.json")"
check "panes --json lists the 3 aged agents with their roles" test "$got" = "$want"
has() { jq -e "$1" "$work/snap.json" >/dev/null }
check "... each with its aged transcript" has '[.panes[] | select(.transcript_exists)] | length == 3'

# cap 5 s + 2 snapshots (tick_s 1) + 20 s
returned() { [[ -s "$work/run.rc" ]] }
tt_wait 40 returned
took=$(( EPOCHREALTIME - t0 ))
check "the caller's run returns" returned
check "... with 143" test "$(cat "$work/run.rc" 2>/dev/null)" = 143
check "... within cap + 2 snapshots + 20 s (took ${took%.*} s)" test $(( took <= 27 )) = 1
check "... not before its cap" test $(( took >= 5 )) = 1

line='[Engine] killed sleep 100000 after 0 min (cap 0 min) in ✦ mate: report to the lead'
check "the mate's pane gets the rule 4 line" tt_wait 10 typed "$work/mate.out" "$line"
check "the lead's pane gets no engine line" eval '! grep -qF "[Engine]" "$work/lead.out" 2>/dev/null'

kills="$TC_STATE/watch/kills.jsonl"
check "one kill line, for the mate's lane" test "$(jq -sc '[.[].bg_window]' "$kills" 2>/dev/null)" = '["tests·mate"]'

# the command with no record: past its cap in the snapshot, not a candidate, still alive, never logged
snap
check "sleep 100001 is past its cap and not a candidate" has '.runs[] | select(.cmd == "sleep 100001") | .candidate == false and .cap_s == 5'
older() { snap && jq -e '.runs[] | select(.cmd == "sleep 100001") | .elapsed_s >= 15' "$work/snap.json" >/dev/null }   # its cap, the flat stretch and ticks to spare
check "... for long enough to have been killed" tt_wait 30 older
check "sleep 100001 is still alive" kill -0 $norec
check "no kill line names it" eval '! grep -q "sleep 100001" "$kills" 2>/dev/null'
check "no real claude was started" test ! -e "$work/real-claude-ran"
check "the real engine dir has no tt database" test ! -e "$real_home/.local/state/agent-board/engine/tt.sqlite"

stop_all
check "no process the test started is left (ps)" eval '[[ -n "$STARTED" ]] && ! ps -p ${(j:,:)STARTED} -o pid= | grep -q .'
tt_done
