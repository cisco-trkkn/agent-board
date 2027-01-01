#!/bin/zsh
# tmux-ctl handoff-state (spec 2026-12-04-context-provenance goal 6): a handoff doc's factual sections, from live state.
source "${0:A:h}/lib.zsh"
tt_setup claude
tt new-window -d -t '=tt:' -n '✦ impl1' -c "$TT_DIR"

repo="$TT_DIR/repo"; mkdir -p "$repo"
git -C "$repo" init -q
git -C "$repo" -c user.name=t -c user.email=t@example.com commit -q --allow-empty -m one
led="$repo/.claude/worktrees/ctx/.superpowers/sdd/2026-12-04-ctx"; mkdir -p "$led"
for i in {1..12}; do print -r -- "L$i"; done > "$led/progress.md"
: > "$repo/dirty.txt"

cat > "$TT_DIR/fakectl" <<'EOF'
#!/bin/zsh
case "$*" in
  "engine status --unfinished") [[ -n "$FAKE_ENGINE" ]] && { print -r -- spec-a; exit 0 }; exit 1 ;;
  "engine status --waiting") print -r -- "nothing is waiting" ;;
  "engine status") print -r -- "spec-a  running  -  lead" ;;
  "awake status") print -r -- "on since 2026-12-04T01:00:00Z (queue, lid)"; print -r -- "queue: on" ;;
  *) exit 2 ;;
esac
EOF
chmod +x "$TT_DIR/fakectl"

pane="$(tt display -p -t '=tt:claude' '#{window_id}.#{pane_id}')"
lead="$(tt display -p -t '=tt:claude' '#{pane_pid}')"
tasks="$CLAUDE_CONFIG_DIR/tasks/session-abcdef12"; mkdir -p "$CLAUDE_CONFIG_DIR/sessions" "$tasks"
print -r -- "{\"sessionId\":\"abcdef12-0000\",\"pid\":$lead,\"startedAt\":0,\"updatedAt\":1,\"tmux\":\"$pane\"}" > "$CLAUDE_CONFIG_DIR/sessions/1.json"
cat > "$tasks/1.json" <<'EOF'
{"id":"1","subject":"Plan & run: docs/superpowers/specs/a-design.md","status":"in_progress","metadata":{"queue":{"batch":"b1","position":1},"worktree":".claude/worktrees/ctx","branch":"ctx","plan":"docs/superpowers/plans/2026-12-04-ctx.md"}}
EOF
cat > "$tasks/2.json" <<'EOF'
{"id":"2","subject":"Plan & run: docs/superpowers/specs/b-design.md","status":"pending","metadata":{"queue":{"batch":"b1","position":2}}}
EOF
cat > "$tasks/3.json" <<'EOF'
{"id":"3","subject":"Task 1: redact","status":"in_progress","owner":"impl1","description":"Redact.\n\n```json:metadata\n{\"modelTier\": \"mechanical\"}\n```"}
EOF
cat > "$tasks/4.json" <<'EOF'
{"id":"4","subject":"Task 0: done","status":"completed"}
EOF

hs() { (cd "$repo" && TC_TMUX_CTL="$TT_DIR/fakectl" "$TT_REPO/bin/tmux-ctl" handoff-state "$@" 2>&1) }
has()   { print -r -- "$out" | grep -qxF -- "$1" }
hasnt() { ! has "$1" }
lineno() { print -r -- "$out" | grep -nxF -- "$1" | head -1 | cut -d: -f1 }
# after <heading> <line>: <line> is the line right after <heading>
after() { [[ "$(print -r -- "$out" | grep -A1 -xF -- "$1" | sed -n 2p)" == "$2" ]] }

out="$(FAKE_ENGINE=1 hs)"; rc=$?
check "full: exit 0" test $rc -eq 0
check "full: first line is State of the work" test "${out%%$'\n'*}" = "## State of the work"
check "full: queue mode" has "Queue mode: on"
check "full: awake is the first status line only" has "Awake: on since 2026-12-04T01:00:00Z (queue, lid)"
check "full: no further awake lines" hasnt "queue: on"
check "full: engine running" has "Engine: running"
check "full: engine status pasted" has "spec-a  running  -  lead"
check "full: queue line" has '- #1 Plan & run: docs/superpowers/specs/a-design.md: in_progress; queue {"batch":"b1","position":1}; worktree .claude/worktrees/ctx; branch ctx; plan docs/superpowers/plans/2026-12-04-ctx.md; outcome -'
check "full: queue line with missing values" has '- #2 Plan & run: docs/superpowers/specs/b-design.md: pending; queue {"batch":"b1","position":2}; worktree -; branch -; plan -; outcome -'
check "full: open task line" has "- #3 [in_progress] Task 1: redact (owner impl1, tier mechanical)"
check "full: completed task left out" test -z "$(print -r -- "$out" | grep -F 'Task 0: done')"
check "full: ledger heading" has "#### 2026-12-04-ctx"
check "full: ledger last line" has "L12"
check "full: ledger tenth-last line" has "L3"
check "full: ledger stops at 10 lines" hasnt "L2"
check "full: teammate listed" after "### Live teammates" "- impl1"
a=$(lineno "### Queue"); b=$(lineno "### Open tasks"); c=$(lineno "### Ledgers"); d=$(lineno "### Live teammates")
check "full: section order" eval '[[ -n "$a" && -n "$b" && -n "$c" && -n "$d" ]] && (( a < b && b < c && c < d ))'

out="$(hs)"
check "engine off: not running" has "Engine: not running"
check "engine off: no status pasted" hasnt "spec-a  running  -  lead"

rm "$led/progress.md"
out="$(hs)"
check "no ledger: names the path" has "no ledger at $led/progress.md"
mkdir -p "$repo/.superpowers/sdd/2026-12-04-ctx"; print -r -- "ROOTLEDGER" > "$repo/.superpowers/sdd/2026-12-04-ctx/progress.md"
out="$(hs)"
check "ledger: falls back to the main checkout" has "ROOTLEDGER"

out="$(hs --boundary)"; rc=$?
check "boundary: exit 0" test $rc -eq 0
check "boundary: Queue state" has "## Queue state"
check "boundary: Live state" has "## Live state"
check "boundary: queue mode" has "Queue mode: on"
check "boundary: batch" has "Batch: b1"
check "boundary: next spec" has "Next spec: docs/superpowers/specs/b-design.md"
check "boundary: queue line" has '- #2 Plan & run: docs/superpowers/specs/b-design.md: pending; queue {"batch":"b1","position":2}; worktree -; branch -; plan -; outcome -'
check "boundary: uncommitted file" after "Uncommitted files (main checkout):" "- ?? .superpowers/"
check "boundary: dirty.txt" has "- ?? dirty.txt"
check "boundary: worktrees" eval 'print -r -- "$out" | grep -A1 -xF "Worktrees:" | grep -qF -- "- $repo "'
check "boundary: waiting" has "nothing is waiting"
check "boundary: teammates" after "Live teammates:" "- impl1"
check "boundary: no full doc heading" hasnt "## State of the work"

# from inside a worktree, git state and ledgers still come from the main checkout
git -C "$repo" worktree add -q "$TT_DIR/wt" -b side
out="$(cd "$TT_DIR/wt" && TC_TMUX_CTL="$TT_DIR/fakectl" "$TT_REPO/bin/tmux-ctl" handoff-state --boundary 2>&1)"
check "boundary from a worktree: main checkout's files" has "- ?? dirty.txt"

tt kill-window -t '=tt:✦ impl1'
mkdir -p "$TT_DIR/plain"
out="$(cd "$TT_DIR/plain" && CLAUDE_CONFIG_DIR="$TT_DIR/empty" TC_TMUX_CTL=/usr/bin/false "$TT_REPO/bin/tmux-ctl" handoff-state 2>&1)"; rc=$?
empty_ok() {
  (( rc == 0 )) && has "Engine: not running" && after "### Queue" none && after "### Open tasks" none \
    && after "### Ledgers" none && after "### Live teammates" none && hasnt "Queue mode: on"
}
check "empty state: all sections, exit 0" empty_ok
out="$(cd "$TT_DIR/plain" && CLAUDE_CONFIG_DIR="$TT_DIR/empty" TC_TMUX_CTL=/usr/bin/false "$TT_REPO/bin/tmux-ctl" handoff-state --boundary 2>&1)"; rc=$?
empty_boundary_ok() {
  (( rc == 0 )) && has "Engine: not running" && has "Batch: none" && has "Next spec: none" \
    && after "Uncommitted files (main checkout):" none && after "Worktrees:" none \
    && after "Waiting on the user:" none && after "Live teammates:" none
}
check "empty state: boundary, exit 0" empty_boundary_ok

hs --bogus >/dev/null; rc=$?
check "unknown flag: usage error" test $rc -eq 2

tt_done
