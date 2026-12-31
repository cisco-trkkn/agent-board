#!/usr/bin/env zsh
# tmux-ctl context: add needs a source; recall, show --unsourced and lint pass through to board/context.py
source "${0:A:h}/lib.zsh"
tt_setup claude
export TC_CONTEXT_DIR="$TT_DIR/ctx"; mkdir -p "$TC_CONTEXT_DIR"
C="$TT_REPO/bin/tmux-ctl"
$C context add Map "unsourced fact" >/dev/null 2>"$TT_DIR/e"; rc=$?
check "add without --source is refused (rc 2)"      test $rc -eq 2
check "refusal lists the ref forms"                  grep -q 'commit:<sha>' "$TT_DIR/e"
check "refusal writes no file"                       test ! -e "$TC_CONTEXT_DIR/tt.md"
$C context add Map "unsourced fact" --internal >/dev/null 2>&1
check "--internal is not an option of tmux-ctl: still refused, no file"  test ! -e "$TC_CONTEXT_DIR/tt.md"
out="$($C context add Map "sourced fact (files: a)" --source user:2026-12-04 --words "keep main working")"; rc=$?
check "add with a user source exits 0"               test $rc -eq 0
id="$(grep -o 'src:[a-z2-7]\{6\}' "$TC_CONTEXT_DIR/tt.md" | head -1)"; id="${id#src:}"
check "entry carries src:<id>"                       test -n "$id"
check "recall prints the words"                      sh -c "'$C' context recall $id | grep -qx 'keep main working'"
$C context recall zzzzzz >/dev/null 2>&1; rc=$?
check "recall of an unknown id exits 1"              test $rc -eq 1
check "show --unsourced counts 0"                    sh -c "'$C' context show --unsourced | head -1 | grep -qx '0 unsourced entries'"
check "plain show prints the file"                   sh -c "'$C' context show | grep -q '^- sourced fact (files: a) · '"
check "lint is clean"                                sh -c "'$C' context lint | grep -q '^context lint: ok (1 ids cited, 1 records)'"
# dream-file takes a run: what an older night could not file (no dream.json here, so without a run it is unknown)
export TC_IDEAS_DIR="$TT_DIR/ideas"
run="$TC_CONTEXT_DIR/dream/tt/20260101-0300/out"; mkdir -p "$run"
print -r -- '{"proposals": [{"kind": "idea", "text": "an idea of an old night", "evidence": []}]}' > "$run/report.json"
out="$(HOME="$TT_DIR" $C context dream-file tt 20260101-0300)"
check "dream-file passes the run through"            test "$out" = "filed 1"
check "the old night's idea is in the ideas list"    grep -q 'an idea of an old night' "$TT_DIR/ideas/tt.md"
# the pair commands run outside tmux (the report and launchd side of the memory job)
out="$(env -u TMUX -u TMUX_PANE HOME="$TT_DIR" $C context dream-reopen tt zzzzzz 2>&1)"; rc=$?
check "dream-reopen of an unknown pair prints it, outside tmux"   test "$out" = "unknown pair"
check "dream-reopen of an unknown pair exits 1"      test $rc -eq 1
env -u TMUX -u TMUX_PANE HOME="$TT_DIR" $C context dream-answer tt zzzzzz maybe >/dev/null 2>&1; rc=$?
check "dream-answer refuses another choice (rc 2)"   test $rc -eq 2
env -u TMUX -u TMUX_PANE HOME="$TT_DIR" $C context dream-reopen a/b zzzzzz >/dev/null 2>&1; rc=$?
check "dream-reopen refuses a bad project name (rc 2)"  test $rc -eq 2
env -u TMUX -u TMUX_PANE HOME="$TT_DIR" $C context dream-answer a/b zzzzzz a >/dev/null 2>&1; rc=$?
check "dream-answer refuses a bad project name (rc 2)"  test $rc -eq 2
tt_done
