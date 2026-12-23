# A scripted stand-in for a Claude session of test_threads_e2e.zsh: a thinker, the lead or a helper. It draws the screen
# the pane snapshot reads, keeps an agent-status record and (a thinker) a transcript, logs every line it is given, and
# does what the user's messages ask. Run through a symlink named claude to zsh, so ps calls it claude:
#   claude -f fake_thinker.zsh thinker|lead|helper [name]
# Needs E2E_REPO (the checkout under test), TC_TMUX, TC_STATE, HOME, and for a thinker TC_THREAD.
# Files under $TC_STATE/fake/<id>.*:  .lines every submitted line  .got each message and file read  .pid
#   .cmd (written by the test: dialog | limit <reset time> | clear)  .dialog-keys (keys that reached an open dialog: none expected)
#   .env the launch environment of a thinker or helper (AGENT_BOARD_THINKER, TC_THREAD, FEEDKEY)
zmodload zsh/datetime
emulate -L zsh
setopt no_nomatch
role="$1"; name="$2"
case "$role" in
  thinker) id="${TC_THREAD#idea:}" ;;
  lead) id=lead ;;
  *) id="$name" ;;
esac
dir="$TC_STATE/fake"; mkdir -p "$dir" "$TC_STATE/agent-status" "$HOME/.claude/projects/fake"
sid="fake-$id-$$"
transcript="$HOME/.claude/projects/fake/$sid.jsonl"
status_file="$TC_STATE/agent-status/$sid.json"
ctl="$E2E_REPO/bin/tmux-ctl"
RULE='────────────────────────────────────────────────────────────'
mode=ready; buf=; last=
# tmux moves a cleared screen into its history, which the pane snapshot reads: \e[3J wipes that too, or an answered
# dialog would stay open
CLEAR=$'\e[2J\e[3J\e[H\n'
print -r -- "$$" > "$dir/$id.pid"
print -r -- "AGENT_BOARD_THINKER=$AGENT_BOARD_THINKER"$'\n'"TC_THREAD=$TC_THREAD" > "$dir/$id.env"
trap 'rm -f "$status_file"' EXIT
trap 'exit 0' HUP TERM

beat() {
  local s=ready; [[ "$mode" == dialog ]] && s=needs-you; [[ "$mode" == busy ]] && s=busy
  print -r -- "{\"pane\":\"$TMUX_PANE\",\"state\":\"$s\",\"updatedAt\":$EPOCHSECONDS,\"session_id\":\"$sid\"}" > "$status_file.tmp"
  mv -f "$status_file.tmp" "$status_file"
}
draw() {
  local top=
  [[ "$mode" == limit ]] && top="  ⎿  You've hit your session limit · resets $reset (America/New_York)"
  if [[ "$mode" == dialog ]]; then   # as Claude Code draws it: in place of the input box
    print -rn -- "$CLEAR""$RULE"$'\n Bash command\n   rm -rf build\n\n Do you want to proceed?\n ❯ 1. Yes\n   2. No\n\n Esc to cancel'
    return
  fi
  print -rn -- "$CLEAR""$top"$'\n'"$RULE"$'\n'"❯ $buf"$'\n'"$RULE"$'\n  auto mode on\n'"${last:+  ⎿  $last}"
}
row() { python3 -c 'import json,sys; print(json.dumps({"type":"user","message":{"role":"user","content":sys.argv[1]}}))' "$1" >> "$transcript" }

start_helper() {   # a window of this session's own helper, listed in its team file
  local n="$1" pane
  pane="$($TC_TMUX new-window -d -P -F '#{pane_id}' -n "✦ $n" "exec ${(q)E2E_CLAUDE} -f ${(q)E2E_FAKE} helper ${(q)n}")" || return
  mkdir -p "$HOME/.claude/teams/$id"
  print -r -- "{\"leadSessionId\":\"$sid\",\"members\":[{\"name\":\"$n\",\"tmuxPaneId\":\"$pane\"}]}" > "$HOME/.claude/teams/$id/config.json"
}

enqueue_spec() {   # as the thinker rules say: a worktree off main, the spec committed there, then the enqueue
  local wt=".claude/worktrees/$id" spec="docs/superpowers/specs/2026-01-01-$id-design.md"
  git worktree add -q "$wt" -b "spec-$id" main >> "$dir/$id.enqueue" 2>&1 || return
  ( cd "$wt" && mkdir -p "${spec:h}" && print -r -- $'# Demo\n\n## Decisions\n\n- D1: keep it small.\n\n## Design\n\nbody' > "$spec" &&
    git add "$spec" && git commit -qm "docs(spec): $id" &&
    "$ctl" engine enqueue "$spec" --runner engine --integration merge --batch b1 --budget-attempts 1 ) >> "$dir/$id.enqueue" 2>&1
}

act() {   # the text of one message
  case "$1" in
    *'ask me something'*) "$ctl" discord send -m "⏸ $id: which colour should it be?" >> "$dir/$id.send" 2>&1 ;;
    *'start a helper'*)   start_helper "$id-recon" ;;
    *'queue the spec'*)   enqueue_spec ;;
    *'refresh yourself'*) "$ctl" engine thread refresh >> "$dir/$id.refresh" 2>&1 ;;
  esac
}

read_batch() {   # every message of one batch file: log it, then act on it
  local file="$1" line text= body=0
  [[ -r "$file" ]] || { print -r -- "unreadable $file" >> "$dir/$id.got"; return }
  while IFS= read -r line || [[ -n "$line" ]]; do
    case "$line" in
      '## message '*) [[ -n "$text" ]] && act "$text"; text=; body=0; print -r -- "${line#\#\# }" >> "$dir/$id.got" ;;
      'file: '*) print -r -- "$line" >> "$dir/$id.got" ;;
      '') body=1 ;;
      *) (( body )) && { text+="$line"; print -r -- "text: $line" >> "$dir/$id.got" } ;;
    esac
  done < "$file"
  [[ -n "$text" ]] && act "$text"
}

take() {   # one submitted line
  print -r -- "$1" >> "$dir/$id.lines"
  [[ "$1" == /exit ]] && exit 0
  [[ "$role" == thinker ]] || return 0
  row "$1"
  case "$1" in
    '[Desk] message: read '*) read_batch "${1#\[Desk\] message: read }" ;;
    '[Desk] park: write your summary to '*)
      local f="${1#\[Desk\] park: write your summary to }"; f="${f%% now, *}"
      print -r -- "Project: $PWD"$'\n'"Thread: $TC_THREAD"$'\n'"Focus: $id"$'\n'"Next step: wait for the user" > "$f" ;;
  esac
}

beat
if [[ "$role" == thinker ]]; then
  brief="$TC_STATE/threads/$E2E_PROJECT/$id/brief.md"
  cp "$brief" "$dir/$id.brief.$$"
  row "$(<$brief)"
  batch="$(sed -n 's/^- Messages not handled yet: //p' "$brief")"
fi
draw
[[ -n "$batch" ]] && read_batch "$batch"
while true; do
  if read -rsk1 -t 0.3 c; then
    if [[ "$mode" == dialog ]]; then print -rn -- "$c" >> "$dir/$id.dialog-keys"; continue; fi
    if [[ "$c" == $'\r' || "$c" == $'\n' ]]; then
      line="$buf"; buf=
      [[ -n "$line" ]] && take "$line"
      draw
    elif [[ "$c" == $'\x15' ]]; then buf=
    else buf+="$c"
    fi
  else
    if [[ -r "$dir/$id.cmd" ]]; then
      mode="$(<"$dir/$id.cmd")"; rm -f "$dir/$id.cmd"; [[ "$mode" == clear ]] && mode=ready
      [[ "$mode" == 'limit '* ]] && { reset="${mode#limit }"; mode=limit }
      beat; draw
    fi
    (( EPOCHSECONDS % 3 == 0 )) && beat
  fi
done
