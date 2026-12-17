#!/bin/zsh
# tmux-ctl relay is the alias of `engine pane swap <own pane> --doc <doc>` (a stub `node` first on PATH records its argv;
# scratch tmux server, nothing real runs). Lead-only check, claude-next rename and the handoff marks stay as before.
source "${0:A:h}/lib.zsh"
C="${TC_CTL:-$TT_REPO/bin/tmux-ctl}"
STUB="$(mktemp -d "${TMPDIR:-/tmp}/ttstub.XXXXXX")"; STUB="${STUB:A}"
trap 'rm -rf "$STUB"; tt_teardown' EXIT INT TERM
nodelog="$STUB/node.log"
mkdir -p "$STUB/bin"
cat > "$STUB/bin/node" <<EOF
#!/bin/sh
echo "ARGV \$*" >> "$nodelog"
echo "swap of stub queued"
EOF
chmod +x "$STUB/bin/node"
export PATH="$STUB/bin:$PATH" TC_ENGINE_DIR="$STUB/eng"
tt_setup claude worker
doc="$TT_DIR/h.md"; print "# handoff" > "$doc"
lead="$TMUX_PANE"; worker="$(tt display -p -t '=tt:worker' '#{pane_id}')"
mkdir -p "$TC_STATE/handoff-pending"; : > "$TC_STATE/handoff-pending/old1"; : > "$TC_STATE/handoff-pending/abc"
lrun() { env AGENT_BOARD_LEAD=1 CLAUDE_CODE_SESSION_ID=abc TMUX_PANE="$1" "$C" relay "${@:2}" 2>&1 }

# a missing doc
out="$(lrun "$lead" "$TT_DIR/none.md")"; rc=$?
check "missing doc: exits 2"       test $rc -eq 2
check "missing doc: says so"       grep -qF "tmux-ctl: no handoff doc '$TT_DIR/none.md'" <<< "$out"
check "missing doc: no engine"     test ! -e "$nodelog"

# a non-lead window: refused, manual start line, no engine
out="$(lrun "$worker" "$doc" --old-session old1)"; rc=$?
check "worker: exits 2"            test $rc -eq 2
check "worker: lead-only refusal"  grep -qi 'only the lead' <<< "$out"
check "worker: manual start line"  grep -qF "claude-orchestrator 'Read $doc and continue from where the previous session left off.'" <<< "$out"
check "worker: no engine"          test ! -e "$nodelog"
check "worker: marks kept"         test -e "$TC_STATE/handoff-pending/old1"

# the lead: swap its own pane
out="$(lrun "$lead" "$doc" --old-session old1)"; rc=$?
check "lead: exits 0"              test $rc -eq 0
check "lead: prints the engine's line" grep -qF 'swap of stub queued' <<< "$out"
check "lead: engine pane swap <own pane> --doc <doc>" grep -qF "pane swap $lead --doc $doc" "$nodelog"
check "lead: old mark cleared"     test ! -e "$TC_STATE/handoff-pending/old1"
check "lead: own mark cleared"     test ! -e "$TC_STATE/handoff-pending/abc"

# claude-next: renamed claude, then swapped; a claude window already there refuses
: > "$nodelog"
tt rename-window -t "$lead" claude-next
tt new-window -d -t '=tt:' -n claude
out="$(lrun "$lead" "$doc")"; rc=$?
check "claude window exists: exits 2"  test $rc -eq 2
check "claude window exists: says so"  grep -qF 'a claude window already exists' <<< "$out"
check "claude window exists: no engine" test ! -s "$nodelog"
tt kill-window -t '=tt:claude'
out="$(lrun "$lead" "$doc")"; rc=$?
check "claude-next: exits 0"       test $rc -eq 0
check "claude-next: renamed claude" test "$(tt display -p -t "$lead" '#{window_name}')" = claude
check "claude-next: swapped"       grep -qF "pane swap $lead --doc $doc" "$nodelog"

# the real engine CLI with no engine running: refused, nothing queued, the mark stays, the manual start line
rm -f "$STUB/bin/node"; rehash; : > "$TC_STATE/handoff-pending/abc"
out="$(lrun "$lead" "$doc")"; rc=$?
check "no engine: exits 1 (rc $rc: $out)" test $rc -eq 1
check "no engine: says so"         grep -qF 'no engine is running for tt: nothing queued' <<< "$out"
check "no engine: nothing reported queued" eval '! grep -q "swap of %" <<< "$out"'
check "no engine: manual start line" grep -qF "claude-orchestrator 'Read $doc and continue" <<< "$out"
check "no engine: the mark is kept" test -e "$TC_STATE/handoff-pending/abc"

tt_done
