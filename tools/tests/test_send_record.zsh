# `tmux-ctl send` run records (kind send): written at once, closed by the typed line itself when the command ends.
source "${0:A:h}/lib.zsh"
C="${TC_CTL:-$TT_REPO/bin/tmux-ctl}"      # the checkout under test, not the live install
tt_setup
cd "$TT_DIR"
runs() { print -r -- $TC_STATE/runs-*.jsonl(N[1]) }
# newest send record's id; q <id> <filter>: that id's latest line through jq; n <id>: its line count
sid() { local f="$(runs)"; [[ -n "$f" ]] && jq -r 'select(.kind=="send") | .id' "$f" | tail -1 }
q() { jq -c --arg id "$1" 'select(.id==$id)' "$(runs)" | tail -1 | jq -r "$2" }
n() { jq -r --arg id "$1" 'select(.id==$id) | .id' "$(runs)" | grep -c . }
closed() { [[ -n "$1" && "$(q "$1" .exit)" != null ]] }
idle() { tt_pane_is '=tt-bg:tests' zsh && ! pgrep -P "$(tt display -p -t '=tt-bg:tests' '#{pane_pid}')" >/dev/null }
# snd <cmd>: wait for an idle tests window, send, set $id to the new record
snd() { tt_wait 15 idle; $C send -C "$TT_DIR" tests "$1" >/dev/null 2>&1; id="$(sid)" }
# typed <cmd>: type into the window by hand, as a user would, and wait until it has run
typed() { tt_wait 15 idle; rm -f "$TT_DIR/typed"; tt send-keys -t '=tt-bg:tests' -l -- "$1; : > ${(q)TT_DIR}/typed"; tt send-keys -t '=tt-bg:tests' Enter; tt_wait 15 test -e "$TT_DIR/typed" }
$C run -t 60 -C "$TT_DIR" tests true >/dev/null 2>&1      # makes the bg session and waits for its shells

zmodload zsh/datetime
snd 'sleep 2; true'; t1=$EPOCHREALTIME
check "send: record written"                 test -n "$id"
check "send: returned before the command ended" test "$(q "$id" .exit)" = null
check "send: kind, window, bg session"       test "$(q "$id" '[.kind,.win,.session]|join("|")')" = "send|tests|tt-bg"
check "send: caller's pane, cwd, command"    test "$(q "$id" '[.pane,.cwd,.cmd]|join("|")')" = "$TMUX_PANE|$TT_DIR|sleep 2; true"
tt_wait 15 closed "$id"
check "send: closed within run time + 5s"    test $(( EPOCHREALTIME - t1 < 7 )) = 1
check "send: closes with exit 0"             test "$(q "$id" .exit)" = 0
check "send: closing line has a duration"    test "$(q "$id" '.duration >= 1')" = true
check "send: closing line keeps the fields"  test "$(q "$id" '[.kind,.win,.session,.pane,.cmd,.summary]|join("|")')" = "send|tests|tt-bg|$TMUX_PANE|sleep 2; true|"
check "send: two lines for the id"           test "$(n "$id")" = 2

snd 'false'; tt_wait 15 closed "$id"
check "failing send: exit 1"                 test "$(q "$id" .exit)" = 1
typed 'true'
check "failing send: later typing not claimed" test "$(q "$id" .exit)|$(n "$id")" = "1|2"

snd 'false | tail -1'; tt_wait 15 closed "$id"
check "send: pipe whose first stage fails -> exit 1" test "$(q "$id" .exit)" = 1
typed "[[ -o pipefail ]] && : > ${(q)TT_DIR}/pf"
check "send: the pane's shell is not left with pipefail" test ! -e "$TT_DIR/pf"

# a command that never ends by itself, or never parses, must still close its record: an open one would claim
# whatever is typed in the window next
snd 'sleep 60'; tt_wait 15 tt_pane_is '=tt-bg:tests' sleep
$C keys tests C-c
tt_wait 15 closed "$id"
check "interrupted send: record closes"      test "$(q "$id" '.exit != null and .exit != 0')" = true
snd 'echo )'; tt_wait 15 closed "$id"
check "send that does not parse: record closes non-zero" test "$(q "$id" '.exit != null and .exit != 0')" = true

snd "export SENDV='a b'"; tt_wait 15 closed "$id"
out="$($C run -t 30 -C "$TT_DIR" tests 'print -r -- $SENDV' 2>/dev/null)"
check "send: export persists in the window"  test "$(print -r -- "$out" | head -1)" = "a b"

snd 'echo GITHUB_TOKEN=x'; tt_wait 15 closed "$id"
check "send: command redacted"               test "$(q "$id" .cmd)" = "echo GITHUB_TOKEN=***"
check "send: no line holds the value"        test "$(grep -c 'GITHUB_TOKEN=x' "$(runs)")" = 0

# -C elsewhere, into a lane because the base window is busy
mkdir -p "$TT_DIR/other dir"
snd 'sleep 30'; busy="$id"; tt_wait 15 tt_pane_is '=tt-bg:tests' sleep
$C send -C "$TT_DIR/other dir" tests "pwd > ${(q)TT_DIR}/where; false" >/dev/null 2>&1; id="$(sid)"
tt_wait 20 closed "$id"
check "lane send with -C: ran there"         test "$(<"$TT_DIR/where")" = "$TT_DIR/other dir"
check "lane send with -C: lane, exit 1"      test "$(q "$id" '[.win,.cwd,(.exit|tostring)]|join("|")')" = "tests·claude|$TT_DIR/other dir|1"
check "lane send: busy base record still open" test "$(q "$busy" .exit)" = null
$C keys tests C-c; tt_wait 15 closed "$busy"
tt_done
