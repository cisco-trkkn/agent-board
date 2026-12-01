# tmux-ctl agent --trust: the worker's repo root is trusted before its window starts claude (spec
# 2026-11-25-engine-worker-trust D3, A2). Windows run on the scratch server; TC_AGENT_CMD replaces claude in every
# launch; HOME and TC_CLAUDE_JSON are scratch paths, so the real ~/.claude.json is never read or written.
source "${0:A:h}/lib.zsh"
R="${0:A:h:h:h}"
export TC_TMUX="$TT_BIN"      # the scratch HOME below has no .local/bin/tmux
tt_setup shell
work="$(mktemp -d "${TMPDIR:-/tmp}/agtrust.XXXXXX")"; work="${work:A}"; trap 'rm -rf "$work"; tt_teardown' EXIT INT TERM
export HOME="$work/home" GIT_CONFIG_NOSYSTEM=1; mkdir -p "$HOME"
export TC_CLAUDE_JSON="$work/unset.json"                    # each case below names its own file
export TC_AGENT_CMD="print refused-real-claude"             # no call in this file can start a real claude
unset TC_TRUST_LOG TC_TRUST_TRACE ENGINE_JOB
repo="$work/my repo"; mkdir -p "$repo"; git -C "$repo" init -q
git -C "$repo" -c user.email=t@e -c user.name=T commit -q --allow-empty -m init
git -C "$repo" worktree add -q "$work/wt" -b wtb
brief="$work/brief.md"; print -r -- "Goal: do the thing." > "$brief"

# stub <case>: the "claude" of that launch keeps what the trust file held when it ran, then logs itself
stub() { print -r -- "cat ${(q)work}/$1.json > ${(q)work}/$1.seen 2>/dev/null; print claude >> ${(q)work}/$1.order" }
# launch <case> <agent args...>: from inside the repo; stdout in <case>.out, stderr in <case>.err
launch() {
  local c="$1"; shift
  ( cd "$repo" && TC_SESSION=tt TC_CLAUDE_JSON="$work/$c.json" TC_TRUST_LOG="$work/$c.order" TC_AGENT_CMD="$(stub $c)" \
      "$R/bin/tmux-ctl" agent "$@" ) > "$work/$c.out" 2> "$work/$c.err"
}
ran()     { tt_wait 10 grep -qx claude "$work/$1.order" 2>/dev/null }
order()   { print -r -- "${(j:,:)${(f)$(cat "$work/$1.order" 2>/dev/null)}}" }
trusted() { python3 -I -c 'import json, sys
sys.exit(0 if json.load(open(sys.argv[1]))["projects"][sys.argv[2]]["hasTrustDialogAccepted"] is True else 1)' "$1" "$2" 2>/dev/null }
has_win() { tt list-windows -t '=tt' -F '#{window_name}' | grep -qxF -- "$1" }

# 1. --trust --dir: the entry is on disk before claude starts
launch on trustw1 --dir "$repo" --trust --brief "$brief"; rc=$?
check "--trust: agent exits 0"                      test $rc -eq 0
check "--trust: reports started"                    grep -q "started worker 'trustw1'" "$work/on.out"
check "--trust: prints the trust line"              grep -qxF "trusted $repo" "$work/on.out"
check "--trust: claude ran"                         ran on
check "--trust: order log is trust, then claude"    test "$(order on)" = trust,claude
check "--trust: the file holds the entry"           trusted "$work/on.json" "$repo"
check "--trust: claude already saw the entry"       trusted "$work/on.seen" "$repo"

# 2. --trust --dir <worktree> and --trust without --dir: the main checkout's root
launch wtc trustw2 --trust --dir "$work/wt" --brief "$brief"; rc=$?
check "--trust --dir worktree: exits 0, claude ran" eval '(( rc == 0 )) && ran wtc'
check "--trust --dir worktree: main root trusted"   trusted "$work/wtc.seen" "$repo"
launch nodir trustw3 --trust --brief "$brief"; rc=$?
check "--trust without --dir: exits 0, claude ran"  eval '(( rc == 0 )) && ran nodir'
check "--trust without --dir: repo root trusted"    trusted "$work/nodir.seen" "$repo"

# 3. without --trust nothing is written
launch off trustw4 --dir "$repo" --brief "$brief"; rc=$?
check "no --trust: exits 0, claude ran"             eval '(( rc == 0 )) && ran off'
check "no --trust: trust never called"              test "$(order off)" = claude
check "no --trust: no claude.json written"          test ! -e "$work/off.json"

# 4. a failed trust is printed and the launch goes on (D3)
print -rn -- '{"projects": ' > "$work/bad.json"; cp "$work/bad.json" "$work/bad.orig"
launch bad trustw5 --dir "$repo" --trust --brief "$brief"; rc=$?
check "failed trust: agent exits 0"                 test $rc -eq 0
check "failed trust: the reason is on stderr"       grep -qxF '~/.claude.json does not parse: not touched' "$work/bad.err"
check "failed trust: says the launch goes on"       grep -qxF "tmux-ctl: agent: trust failed for $repo: launch goes on" "$work/bad.err"
check "failed trust: reports started"               grep -q "started worker 'trustw5'" "$work/bad.out"
check "failed trust: the window exists"             has_win trustw5
check "failed trust: claude still ran"              ran bad
check "failed trust: file byte-identical"           cmp -s "$work/bad.json" "$work/bad.orig"

# 5. refused before any window: nothing is trusted
tt new-window -d -t '=tt:' -n trustw6 -c "$repo"
launch dup trustw6 --dir "$repo" --trust --brief "$brief"; rc=$?
check "existing window: refused"                    test $rc -ne 0
check "existing window: nothing written or logged"  test ! -e "$work/dup.json" -a ! -e "$work/dup.order"

# 6. dry run
out="$(TC_AGENT_DRYRUN=1 launch dry trustw7 --dir "$work/wt" --trust --brief "$brief"; print "rc=$?"; cat "$work/dry.out")"
check "DRYRUN --trust: exits 0"                     grep -qx 'rc=0' <<< "$out"
check "DRYRUN --trust: prints the trust root"       grep -qxF "DRYRUN trust: $work/wt" <<< "$out"
check "DRYRUN --trust: writes nothing"              test ! -e "$work/dry.json" -a ! -e "$work/dry.order"
check "DRYRUN --trust: no window"                   eval '! has_win trustw7'
TC_AGENT_DRYRUN=1 launch dryoff trustw8 --dir "$repo" --brief "$brief"
check "DRYRUN without --trust: no trust line"       eval 'grep -q "^DRYRUN line:" "$work/dryoff.out" && ! grep -q "^DRYRUN trust" "$work/dryoff.out"'

check "no launch in this file fell back to the default stub" eval '! grep -rqs refused-real-claude "$TC_STATE/agents"'
tt_done
