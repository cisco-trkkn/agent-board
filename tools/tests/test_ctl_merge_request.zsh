source "${0:A:h}/lib.zsh"
# tmux-ctl discord merge-request: a fixture repo in a temp dir, scratch TC_STATE and engine dir. Desk off (lib.zsh): the request
# is a feed event that ends "answer at the terminal". Desk on: a row of the question table and the stored evidence.
C="${TC_CTL:-$TT_REPO/bin/tmux-ctl}"
export TC_TMUX="$TT_BIN"
tt_setup claude
S="${$(mktemp -d "${TMPDIR:-/tmp}/ttmr.XXXXXX"):A}"
mkdir -p "$S/home" "$S/cfg"
export HOME="$S/home" CLAUDE_CONFIG_DIR="$S/cfg"
E="$TC_STATE/discord/_shared/evidence"
N=0
cleanup() { rm -rf "$S" }
trap 'cleanup; tt_teardown' EXIT INT TERM
run() { (( N++ )); "$@" > "$S/out.$N" 2>&1; rc=$?; out="$(<$S/out.$N)" }

R="$S/repo"; mkdir -p $R
G() { git -C $R -c user.name=t -c user.email=t@t "$@" }
G init -q -b main; print x > $R/a; G add -A; G commit -qm base; G checkout -qb feat; print y > $R/b; G add -A; G commit -qm work
MR=(discord merge-request --project tt --task 7 --spec spec-x --branch feat --tests "12 passed" --verdict Approved --repo $R)
run $C $MR --finding "one finding"
check "merge-request: posted, rc 0" test $rc -eq 0 -a "$out" = "merge-request: posted spec-x @ $(G rev-parse feat)"
check "merge-request, desk off: nothing stored" test ! -e $TC_STATE/discord/_shared
check "merge-request: one merge_approval decision event in the project's feed" test "$(jq -rc '[.kind,.tier,.spec,.refs.task]' $TC_STATE/feed/tt.jsonl)" = '["merge_approval","decision","spec-x","7"]'
check "merge-request: the finding is in the post text" test -n "$(jq -r .text $TC_STATE/feed/tt.jsonl | grep -x 'one finding')"
check "merge-request, desk off: the text ends with the terminal line" test "$(jq -r .text $TC_STATE/feed/tt.jsonl | tail -1)" = "answer at the terminal"
rm -f $TC_STATE/feed/tt.jsonl
mkdir -p $TC_STATE/discord/tt; print -r -- '{"channel":"123"}' > $TC_STATE/discord/tt/bridge.json
run env TC_DESK=1 $C $MR
check "merge-request, desk on: asked, rc 0" test $rc -eq 0 -a -n "$(print -r -- "$out" | grep -x "merge-request: asked q1 for spec-x @ $(G rev-parse feat)")"
check "merge-request, desk on: evidence file in _shared/evidence, mode 600, sha = rev-parse" test "$(mode $E/tt-7.json)" = 600 -a "$(jq -r .sha $E/tt-7.json)" = "$(G rev-parse feat)"
check "merge-request, desk on: no feed event of kind merge_approval" test -z "$(cat $TC_STATE/feed/tt.jsonl 2>/dev/null | grep merge_approval)"
rm -f $TC_STATE/feed/tt.jsonl; rm -rf $TC_STATE/discord/_shared
run $C discord merge-request --project tt --task 7 --spec s --branch '-x' --tests t --verdict v --repo $R
check "merge-request: a branch starting with - exits 2, nothing written" test $rc -eq 2 -a ! -e $TC_STATE/feed/tt.jsonl -a ! -e $E
run $C discord merge-request --project tt --task 7 --spec s --branch "feat;touch $S/PWNED" --tests t --verdict v --repo $R
check "merge-request: a shell-looking branch exits 2 and runs nothing" test $rc -eq 2 -a ! -e $S/PWNED
run $C discord merge-request --project tt --task 7
check "merge-request: missing options exit 2" test $rc -eq 2
check "leak: merge-request wrote no real feed or evidence" test ! -e "$S/home/.local/state/agent-board"
check "help: lists merge-request" test -n "$($C help | grep 'discord merge-request')"
tt_done
