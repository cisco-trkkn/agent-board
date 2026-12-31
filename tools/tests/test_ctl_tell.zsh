#!/bin/zsh
# tmux-ctl tell: a bell left by a finished turn is no dialog; a dialog, typed text and copy mode still refuse.
source "${0:A:h}/lib.zsh"
C="${TC_CTL:-$TT_REPO/bin/tmux-ctl}"
FX="${0:A:h}/fixtures"
tt_setup claude shell
S="$TT_DIR"

# agent <window> <screen file> <bell 0|1>: a worker window that draws the screen and then records what is typed in it.
# `cat` stands for claude: not a shell, so the window does not count as exited.
agent() {
  tt new-window -d -t '=tt:' -n "$1" "printf '\\033[2J\\033[H'; cat ${(q)2}; $( (( $3 )) && print -rn -- "printf '\\a'; " )exec cat >> ${(q)S}/$1.got"
  tt set-option -w -t "=tt:$1" @tc_agent 1
  tt_wait 10 tt_pane_is "=tt:$1" cat || print -u2 "$1: the pane did not start"
}
bell() { tt display -p -t "=tt:$1" '#{window_bell_flag}' }
got() { grep -q -- "$2" "$S/$1.got" 2>/dev/null }
tell() { out="$($C tell "$1" "$2" 2>&1)"; rc=$? }

sed $'s/\e\\[2m//' $FX/tell/input-suggestion.txt > $S/typed.txt          # the suggestion as typed text
print -r -- 'some output, no input box' > $S/plain.txt

agent stale $FX/tell/input-suggestion.txt 1
check "the finished turn left a bell"        test "$(bell stale)" = 1
tell stale "approval c9 granted"
check "a stale bell does not refuse"         test $rc = 0
check "the line reached the worker"          tt_wait 5 got stale "approval c9 granted"

sed 's/^/Do you want to see this? /' <(print -r -- prose) | cat - $FX/tell/input-suggestion.txt > $S/quoted.txt
agent quoted $S/quoted.txt 0
tell quoted "approval c9 granted"
check "prompt words above the input box do not refuse" test $rc = 0

for bellv in 0 1; do
  agent dialog$bellv $FX/approve/bash-git.txt $bellv
  tell dialog$bellv "approval c9 granted"
  check "a permission dialog refuses (bell $bellv)"  test $rc != 0
  sleep 0.5
  check "and nothing is typed (bell $bellv)"         test ! -s $S/dialog$bellv.got
done

agent typed $S/typed.txt 0
tell typed "approval c9 granted"
check "typed text in the input box refuses"  test $rc != 0
check "it says why"                          zsh -c "print -r -- ${(q)out} | grep -q 'input box'"
sleep 0.5
check "and nothing is typed over it"         test ! -s $S/typed.got

agent placeholder $FX/tell/real-placeholder.txt 1
tell placeholder "approval c9 granted"
check "the dim Try placeholder does not refuse"  test $rc = 0

for draft in empty-first try multi; do
  agent $draft $FX/tell/real-draft-$draft.txt 1
  tell $draft "approval c9 granted"
  check "a draft refuses ($draft)"           test $rc != 0
  sleep 0.5
  check "and nothing is typed ($draft)"      test ! -s $S/$draft.got
done

# a dialog only the agent-status mod reports: the input box is still on screen
agent needsyou $FX/tell/input-suggestion.txt 0
mkdir -p $TC_STATE/agent-status
pane="$(tt display -p -t '=tt:needsyou' '#{pane_id}')"
print -r -- "{\"pane\":\"$pane\",\"state\":\"needs-you\",\"updatedAt\":$(date +%s)}" > $TC_STATE/agent-status/scratch.json
tell needsyou "approval c9 granted"
check "a needs-you state refuses with the box open"  test $rc != 0
sleep 0.5
check "and nothing is typed (needs-you)"     test ! -s $S/needsyou.got

agent unknown $S/plain.txt 1
tell unknown "approval c9 granted"
check "a bell with no input box refuses"     test $rc != 0

agent scrolled $FX/tell/input-suggestion.txt 0
tt copy-mode -t '=tt:scrolled'
tell scrolled "approval c9 granted"
check "copy mode refuses"                    test $rc != 0
tt_done
