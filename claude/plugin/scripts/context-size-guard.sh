#!/usr/bin/env bash
# UserPromptSubmit / Stop / PostToolUse hook: warn once the session's context passes a token threshold.
# The event is read from .hook_event_name (default UserPromptSubmit). UserPromptSubmit and PostToolUse emit
# systemMessage + hookSpecificOutput.additionalContext; Stop emits systemMessage only.
# Once per 50K band: band = tokens / 50000; the hook warns only when the band is above the one stored in
# ${CLAUDE_CONTEXT_GUARD_STATE:-$HOME/.local/state/agent-board/context-guard}/<session_id>.band.
# Stop warns (user-visible systemMessage) but never records the band: the model does not see it.
# Without a session_id (or with an unwritable state dir) it warns every time and stores nothing.
# A run below the threshold deletes the band file, so after /compact the next crossing warns again.
# Threshold override: export CLAUDE_CONTEXT_WARN_TOKENS=400000
# Window sources, in order: the input's .context_window.context_window_size (PostToolUse, Stop), the fresh tap's, none.
# Window cap: the threshold is at most CLAUDE_CONTEXT_WARN_WINDOW_PCT (default 75; 0 = no cap) % of a known window.
# Thinker (AGENT_BOARD_THINKER=1): the text tells it to write its summary and run `tmux-ctl engine thread refresh` (the engine
# then starts it again from the summary), and never names /handoff; every other session's text is unchanged.
# A thinker's helper does not inherit those variables (probe 2026-12-23). Kept as a guard: a teammate, a process started
# with --agent-name (the Claude process args, as teammate-remind.sh reads them), gets the ordinary text.
# Seam: TC_TEAMMATE_ARGS_FILE (args line instead of ps).
# --scoped (the plugin registration, hook-router.py) always runs. The legacy global registration (no --scoped) defers
# to it in an agent-board session (AGENT_BOARD=1) and runs in every other session.
[[ "$1" == --scoped || "$AGENT_BOARD" != 1 ]] || exit 0
THRESHOLD="${CLAUDE_CONTEXT_WARN_TOKENS:-300000}"
case "$THRESHOLD" in *[!0-9]*) THRESHOLD=300000 ;; esac

input=$(cat)
transcript=$(printf '%s' "$input" | jq -r '.transcript_path // empty')
sid=$(printf '%s' "$input" | jq -r '.session_id // empty')
event=$(printf '%s' "$input" | jq -r '.hook_event_name // "UserPromptSubmit"')
win=$(printf '%s' "$input" | jq -r '.context_window.context_window_size? | numbers | floor' 2>/dev/null)
case "$win" in ''|*[!0-9]*|0|???????????*) win= ;; esac
[ -n "$transcript" ] && [ -f "$transcript" ] || exit 0

# Context size = everything sent as input on the latest main-thread assistant turn. board/ctxsize.py holds the rule;
# CLAUDE_CTXSIZE_PY points at another reader (tests). This file is reached through a symlink, hence realpath.
self=$(realpath "$0" 2>/dev/null || printf '%s' "$0")
reader="${CLAUDE_CTXSIZE_PY:-$(dirname "$self")/../../../board/ctxsize.py}"
tokens=$(python3 -I "$reader" last "$transcript" 2>/dev/null)
case "$tokens" in ''|*[!0-9]*) exit 0 ;; esac
sdir="${CLAUDE_CONTEXT_GUARD_STATE:-$HOME/.local/state/agent-board/context-guard}"

# The statusLine tap (claude/statusline/agent-board-statusline) for this session: $TC_STATE, else
# ${TMPDIR:-/tmp}/tmux-ctl-<uid> (tc_env.state_dir's rule), then statusline/<sid>.json. Read only when it is this
# session's and received within 600 s. One jq call, two lines, each validated on its own: Claude Code's used
# percentage (rounded; shown in the texts) and the window size (floored; used when the input has none).
pct= twin=
case "$sid" in
  ''|*[!A-Za-z0-9-]*) ;;
  *)
    tdir="${TMPDIR:-/tmp}"
    tap="${TC_STATE:-${tdir%/}/tmux-ctl-$(id -u)}/statusline/$sid.json"
    tapv=$(jq -r --arg sid "$sid" --argjson now "$(date +%s)" \
      'select(.session_id == $sid) | (.received_at | numbers) as $r | select($now - $r <= 600)
       | ((.context_window.used_percentage? | numbers | round) // ""),
         ((.context_window.context_window_size? | numbers | floor) // "")' "$tap" 2>/dev/null)
    { IFS= read -r pct; IFS= read -r twin; } <<< "$tapv"
    case "$pct" in ''|*[!0-9]*) pct= ;; esac
    case "$twin" in ''|*[!0-9]*|0|???????????*) twin= ;; esac
    ;;
esac
[ -n "$win" ] || win=$twin

# Effective threshold: the smaller of THRESHOLD and wpct% of the window; capped=1 when the window decided it.
wpct="${CLAUDE_CONTEXT_WARN_WINDOW_PCT:-75}"
case "$wpct" in ''|*[!0-9]*|????*) wpct=75 ;; esac
wpct=$((10#$wpct))
[ "$wpct" -le 100 ] || wpct=75
eff=$THRESHOLD capped=
if [ -n "$win" ] && [ "$wpct" -gt 0 ] && [ $((win * wpct / 100)) -lt "$THRESHOLD" ]; then
  eff=$((win * wpct / 100)) capped=1
fi

if [ "$tokens" -lt "$eff" ]; then
  # Below the threshold (e.g. after /compact): forget the band so the next crossing warns again.
  # With no known window (UserPromptSubmit, no fresh tap) the 300K threshold may be above the window-capped one that
  # PostToolUse used, so forget the band only when the size really fell below the stored band (compact).
  if [ -n "$sid" ]; then
    if [ -z "$win" ]; then
      stored=$(cat "$sdir/$sid.band" 2>/dev/null)
      case "$stored" in ''|*[!0-9]*) ;; *) [ $((tokens / 50000)) -lt "$stored" ] && rm -f "$sdir/$sid.band" 2>/dev/null ;; esac
    else
      rm -f "$sdir/$sid.band" 2>/dev/null
    fi
  fi
  exit 0
fi

band=$((tokens / 50000))
if [ -n "$sid" ]; then
  last=$(cat "$sdir/$sid.band" 2>/dev/null || echo -1)
  [ "$band" -gt "$last" ] || exit 0
  # Stop's systemMessage never reaches the model, so Stop warns but leaves the band alone: only
  # UserPromptSubmit and PostToolUse record it. An unwritable state dir is silent: warn as if no session_id.
  if [ "$event" != "Stop" ]; then
    { mkdir -p "$sdir" && printf '%s\n' "$band" > "$sdir/$sid.band"; } 2>/dev/null
  fi
fi

k=$((tokens / 1000))
lim=$eff budget="past the user's ${eff}-token budget"
if [ -n "$capped" ]; then
  wk=$((win / 1000))
  lim="${eff}, ${wpct}% of the ${wk}K window"
  budget="$budget (${wpct}% of this session's ${wk}K window)"
fi
pct_msg= pct_ctx=
if [ -n "$pct" ]; then
  pct_msg=", ${pct}% OF CLAUDE CODE'S LIMIT"
  pct_ctx=" (${pct}% of Claude Code's limit)"
fi
msg="🛑 CONTEXT AT ${k}K TOKENS${pct_msg} (limit ${lim}). Run /handoff: it checkpoints the team, writes a handoff doc and asks before switching this window to a fresh orchestrator. Or /compact to stay here. (The lead may hand off on its own.)"
ctx="IMPORTANT: This session's context is ${k}K tokens${pct_ctx}, ${budget}. If you are the agent-board lead (the orchestrator in a tmux dev session's claude window), run the agent-board:handoff skill yourself at the next safe point, with a one-line argument naming the next session's focus. Otherwise begin your reply with one short, prominent line strongly recommending the user run /handoff (it checkpoints the team, writes the doc, and asks before relaying to a fresh orchestrator in this window). Suggest a one-line /handoff argument describing what the next session should focus on. Then answer their message normally."
thinker=
if [ "$AGENT_BOARD_THINKER" = 1 ]; then
  args=
  if [ -n "$TC_TEAMMATE_ARGS_FILE" ]; then
    args=$(cat "$TC_TEAMMATE_ARGS_FILE" 2>/dev/null)
  elif [ -n "$CLAUDE_PID" ]; then
    args=$(ps -o args= -p "$CLAUDE_PID" 2>/dev/null)
  fi
  case " $args " in *" --agent-name "*) ;; *) thinker=1 ;; esac
fi
if [ -n "$thinker" ]; then
  msg="🛑 CONTEXT AT ${k}K TOKENS${pct_msg} (limit ${lim}). Write your thread summary now, then run tmux-ctl engine thread refresh: the engine starts you again from the summary."
  ctx="IMPORTANT: This session's context is ${k}K tokens${pct_ctx}, ${budget}. You are a thinker: at the next safe point write your thread summary (summary.md in the thread folder), then run tmux-ctl engine thread refresh and end your turn. Do not hand off and do not run /compact."
fi
if [ "$event" != "UserPromptSubmit" ] && [ -z "$thinker" ]; then
  msg="$msg If you are a teammate, tell the lead in your next message."
  ctx="$ctx If you are a teammate, tell the lead in your next message."
fi

if [ "$event" = "Stop" ]; then
  jq -n --arg msg "$msg" '{systemMessage: $msg}'
else
  jq -n --arg msg "$msg" --arg ctx "$ctx" --arg ev "$event" \
    '{systemMessage: $msg, hookSpecificOutput: {hookEventName: $ev, additionalContext: $ctx}}'
fi
