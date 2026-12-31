source "${0:A:h}/lib.zsh"
# The plugin's hooks in a thinker (AGENT_BOARD_THINKER=1, TC_THREAD=idea:<slug>; no AGENT_BOARD_LEAD).
# Each script runs itself, with a payload on stdin, as lead, as thinker and as neither. Each answer is asserted by content:
# the exit code plus a phrase of the text, or no output at all.
S=claude/plugin/scripts
tmp="$(mktemp -d "${TMPDIR:-/tmp}/thk.XXXXXX")"; tmp="${tmp:A}"
trap 'rm -rf "$tmp"' EXIT INT TERM
export TC_ENGINE_DIR="$tmp/engine"
export HOME="$tmp/home" TC_STATE="$tmp/state" TC_HANDOFFS_DIR="$tmp/handoffs"; mkdir -p "$HOME" "$TC_STATE" "$TC_HANDOFFS_DIR"
unset AGENT_BOARD AGENT_BOARD_LEAD AGENT_BOARD_THINKER TC_THREAD TC_ROLE TC_DESK_LEAD DISCORD_STATE_DIR TMUX TMUX_PANE CLAUDE_PID \
  TC_TEAMMATE_ARGS_FILE AGENT_NAME_GUARD CLAUDE_CONTEXT_WARN_TOKENS CLAUDE_CONTEXT_WARN_WINDOW_PCT
SLUG=mytopic

# run <mode: lead|thinker|neither> <script> <payload-file> [args]: output in $tmp/o $tmp/e, status in $rc
run() {
  local mode=$1 script=$2 pl=$3; shift 3
  local -a e=(env -u AGENT_BOARD_LEAD -u AGENT_BOARD_THINKER -u TC_THREAD)
  case $mode in
    lead)    e+=(AGENT_BOARD_LEAD=1) ;;
    thinker) e+=(AGENT_BOARD_THINKER=1 TC_THREAD=idea:$SLUG) ;;
  esac
  "${e[@]}" "$TT_REPO/$S/$script" "$@" < "$pl" > "$tmp/o" 2> "$tmp/e"; rc=$?
}
silent()  { [[ $rc == 0 && ! -s "$tmp/o" && ! -s "$tmp/e" ]] || { print -r -- "  rc=$rc out=$(<$tmp/o) err=$(<$tmp/e)"; return 1 } }
refused() { [[ $rc == 2 && ! -s "$tmp/o" && "$(<$tmp/e)" == *"$1"* ]] || { print -r -- "  rc=$rc out=$(<$tmp/o) err=$(<$tmp/e)"; return 1 } }
says()    { [[ $rc == 0 && "$(<$tmp/o)" == *"$1"* ]] || { print -r -- "  rc=$rc out=$(<$tmp/o) err=$(<$tmp/e)"; return 1 } }

# ---- agent-name-guard -------------------------------------------------------------------------------------------------
ang() { python3 -c 'import json,sys; print(json.dumps({"tool_name":"Agent","tool_input":json.loads(sys.argv[1])}))' "$1" > "$tmp/p"; }
ang '{"description":"x","prompt":"y"}'; cp "$tmp/p" "$tmp/ang-unnamed"
ang '{"description":"x","prompt":"y","name":"scout"}'; cp "$tmp/p" "$tmp/ang-scout"
ang "{\"description\":\"x\",\"prompt\":\"y\",\"name\":\"$SLUG-recon\"}"; cp "$tmp/p" "$tmp/ang-ok"
ang '{"description":"x","prompt":"y","name":"mytopic-x","subagent_type":"fork"}'; cp "$tmp/p" "$tmp/ang-fork"
for p in unnamed fork; do
  run lead agent-name-guard.sh "$tmp/ang-$p" --scoped
  check "agent-name-guard lead, $p: denied" refused "Give this agent a name"
done
for p in scout ok; do
  run lead agent-name-guard.sh "$tmp/ang-$p" --scoped
  check "agent-name-guard lead, $p: allowed" silent
done
for p in unnamed scout ok fork; do
  run neither agent-name-guard.sh "$tmp/ang-$p" --scoped
  check "agent-name-guard neither, $p: allowed" silent
done
run thinker agent-name-guard.sh "$tmp/ang-unnamed" --scoped
check "agent-name-guard thinker, unnamed: denied like a lead" refused "Give this agent a name"
run thinker agent-name-guard.sh "$tmp/ang-scout" --scoped
check "agent-name-guard thinker, name without the slug: denied" test $rc -eq 2
check "  and the message gives the form $SLUG-recon" grep -qF "$SLUG-recon" "$tmp/e"
run thinker agent-name-guard.sh "$tmp/ang-ok" --scoped
check "agent-name-guard thinker, $SLUG-recon: allowed" test $rc -eq 0 -a ! -s "$tmp/o" -a ! -s "$tmp/e"
run thinker agent-name-guard.sh "$tmp/ang-fork" --scoped
check "agent-name-guard thinker, a fork is denied as for a lead" test $rc -eq 2
# the name must start with "<slug>-": a longer word that begins with the slug is another thread's
for pair in "$SLUG ${SLUG}recon" "api apiary-recon"; do
  ang "{\"description\":\"x\",\"prompt\":\"y\",\"name\":\"${pair#* }\"}"
  SLUG=${pair% *} run thinker agent-name-guard.sh "$tmp/p" --scoped
  check "agent-name-guard thinker ${pair% *}, ${pair#* }: denied" refused "\"${pair% *}-recon\""
done
AGENT_NAME_GUARD=0 run thinker agent-name-guard.sh "$tmp/ang-scout" --scoped
check "agent-name-guard thinker, kill switch: allowed" test $rc -eq 0

# ---- remote-ask-guard -------------------------------------------------------------------------------------------------
python3 -c 'import json; print(json.dumps({"tool_name":"AskUserQuestion","session_id":"thk-sess","tool_input":{}}))' > "$tmp/ask"
python3 -c 'import json; print(json.dumps({"tool_name":"AskUserQuestion","session_id":"thk-sess","agent_id":"h1","tool_input":{}}))' > "$tmp/ask-helper"
export REMOTE_GUARD_ARGS=""   # the Claude process args: no --agent-id
for m in lead neither; do
  run $m remote-ask-guard.sh "$tmp/ask"
  check "remote-ask-guard $m, nobody remote: allowed" silent
  run $m remote-ask-guard.sh "$tmp/ask-helper"
  check "remote-ask-guard $m, helper: the teammate text" refused "ask the lead with SendMessage"
done
run thinker remote-ask-guard.sh "$tmp/ask"
check "remote-ask-guard thinker: refused with no marker" test $rc -eq 2
check "  and the text is the numbered list in the thread" grep -qxF "ask in the thread as a numbered list with tmux-ctl discord send, then end your turn" "$tmp/e"
ls "$TC_STATE/remote" >/dev/null 2>&1 && print -r -- "  a marker was written"
check "  and no marker is written" test ! -e "$TC_STATE/remote"
run thinker remote-ask-guard.sh "$tmp/ask-helper"
check "remote-ask-guard thinker's helper (payload agent_id): the teammate text" grep -qxF "ask the lead with SendMessage; the user is not at your window" "$tmp/e"
REMOTE_GUARD_ARGS="/x/claude --agent-id h@t" run thinker remote-ask-guard.sh "$tmp/ask"
check "remote-ask-guard thinker's helper (argv --agent-id): the teammate text" grep -qxF "ask the lead with SendMessage; the user is not at your window" "$tmp/e"
python3 -c 'import json; print(json.dumps({"tool_name":"Bash","session_id":"thk-sess","tool_input":{}}))' > "$tmp/bash"
run thinker remote-ask-guard.sh "$tmp/bash"
check "remote-ask-guard thinker, another tool: allowed" test $rc -eq 0 -a ! -s "$tmp/e"
unset REMOTE_GUARD_ARGS

# ---- teammate-remind --------------------------------------------------------------------------------------------------
: > "$tmp/args"; export TC_TEAMMATE_ARGS_FILE="$tmp/args"
python3 -c 'import json; print(json.dumps({"session_id":"thk-sess","hook_event_name":"Stop","transcript_path":"/nonexistent"}))' > "$tmp/stop"
seed='rm -rf "$TC_STATE/teammates"; mkdir -p "$TC_STATE/teammates/thk-sess"; print -r -- "{\"name\":\"scout\",\"ts\":1700000000,\"first_line\":\"done\"}" > "$TC_STATE/teammates/thk-sess/scout.json"'
eval "$seed"; run neither teammate-remind.sh "$tmp/stop" --scoped
check "teammate-remind neither: silent" silent
eval "$seed"; run lead teammate-remind.sh "$tmp/stop" --scoped; lead_out="$(<$tmp/o)"
check "teammate-remind lead: blocks" says '"decision": "block"'
check "  and names the stopped teammate" says "scout stopped at"
eval "$seed"; run thinker teammate-remind.sh "$tmp/stop" --scoped
check "teammate-remind thinker: the same block as a lead" test "$(<$tmp/o)" = "$lead_out"
eval "$seed"; print -r -- "/x/claude --agent-name h" > "$tmp/args"; run thinker teammate-remind.sh "$tmp/stop" --scoped
check "teammate-remind thinker's helper: silent" test ! -s "$tmp/o"
: > "$tmp/args"; unset TC_TEAMMATE_ARGS_FILE

# ---- discord-env-scrub ------------------------------------------------------------------------------------------------
: > "$tmp/empty"
envfile() { rm -f "$tmp/envfile"; export CLAUDE_ENV_FILE="$tmp/envfile" DISCORD_STATE_DIR="$tmp/dsd"; }
scrub() { envfile; run $1 discord-env-scrub.sh "$tmp/empty" --scoped; }
scrub lead
check "discord-env-scrub lead: appends the unset line" grep -qxF 'unset DISCORD_STATE_DIR DISCORD_BOT_TOKEN' "$tmp/envfile"
check "  and prints nothing" silent
scrub neither
check "discord-env-scrub neither: env file not written" test ! -e "$tmp/envfile"
check "  and prints nothing" silent
scrub thinker
check "discord-env-scrub thinker: appends the unset line as for a lead" grep -qxF 'unset DISCORD_STATE_DIR DISCORD_BOT_TOKEN' "$tmp/envfile"
run thinker discord-env-scrub.sh "$tmp/empty" --scoped
check "discord-env-scrub thinker: once" test "$(grep -c unset $tmp/envfile)" = 1
unset CLAUDE_ENV_FILE DISCORD_STATE_DIR

# ---- handoff-arm ------------------------------------------------------------------------------------------------------
SID=thk00000-1111-4222-8333-444444444444
python3 -c 'import json,sys; print(json.dumps({"session_id":sys.argv[1],"hook_event_name":"PostToolUse","tool_name":"Write","tool_input":{"file_path":sys.argv[2]}}))' "$SID" "$TC_HANDOFFS_DIR/doc.md" > "$tmp/write"
print -r -- "/x/claude --permission-mode default" > "$tmp/args"; export TC_TEAMMATE_ARGS_FILE="$tmp/args"
mark="$TC_STATE/handoff-pending/$SID"
hmark() { rm -rf "$TC_STATE/handoff-pending"; run $1 handoff-arm.sh "$tmp/write" --scoped; }
hmark lead;    check "handoff-arm lead: arms the mark (fixture is live)" test -e "$mark"
hmark neither; check "handoff-arm neither: no mark" test ! -e "$mark"
hmark thinker; check "handoff-arm thinker: no mark" test ! -e "$mark" -a ! -s "$tmp/o"
rm -rf "$TC_STATE/handoff-pending"; AGENT_BOARD_LEAD=1 run thinker handoff-arm.sh "$tmp/write" --scoped
check "handoff-arm thinker, even with the lead marker leaked in: no mark" test ! -e "$mark"
unset TC_TEAMMATE_ARGS_FILE

# ---- lead-stop-guard --------------------------------------------------------------------------------------------------
python3 -c 'import json,sys; print(json.dumps({"session_id":sys.argv[1],"hook_event_name":"Stop"}))' "$SID" > "$tmp/stopg"
export TMUX=/x,1,0 TMUX_PANE=%1
seed='rm -rf "$TC_STATE/stop-guard"; mkdir -p "$TC_STATE/handoff-pending"; : > "$TC_STATE/handoff-pending/'$SID'"'
eval "$seed"; run neither lead-stop-guard.sh "$tmp/stopg" --scoped
check "lead-stop-guard neither: nothing" silent
eval "$seed"; run lead lead-stop-guard.sh "$tmp/stopg" --scoped
check "lead-stop-guard lead: blocks" says '"decision":"block"'
eval "$seed"; run thinker lead-stop-guard.sh "$tmp/stopg" --scoped
check "lead-stop-guard thinker: nothing, exit 0" test $rc -eq 0 -a ! -s "$tmp/o"
eval "$seed"; AGENT_BOARD_LEAD=1 run thinker lead-stop-guard.sh "$tmp/stopg" --scoped
check "lead-stop-guard thinker, with the lead marker leaked in: nothing" test $rc -eq 0 -a ! -s "$tmp/o"
unset TMUX TMUX_PANE

# ---- revise-claude-md-nudge -------------------------------------------------------------------------------------------
for i in 1 2 3; do print -r -- '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Bash"}]}}'; done > "$tmp/tr.jsonl"
python3 -c 'import json,sys; print(json.dumps({"session_id":"thk-nudge","transcript_path":sys.argv[1],"hook_event_name":"Stop"}))' "$tmp/tr.jsonl" > "$tmp/nudge"
export CLAUDE_MD_REVISE_MIN_TOOL_USES=1 TC_TEAMMATE_ARGS_FILE="$tmp/args"
seed='rm -rf "$HOME/.claude/state/revise-claude-md"'
eval "$seed"; run neither revise-claude-md-nudge.py "$tmp/nudge" --scoped
check "revise-claude-md-nudge neither: nothing" silent
eval "$seed"; run lead revise-claude-md-nudge.py "$tmp/nudge" --scoped
check "revise-claude-md-nudge lead: blocks" says '"decision": "block"'
eval "$seed"; run thinker revise-claude-md-nudge.py "$tmp/nudge" --scoped
check "revise-claude-md-nudge thinker: nothing, no marker" test $rc -eq 0 -a ! -s "$tmp/o" -a ! -e "$HOME/.claude/state/revise-claude-md/thk-nudge"
eval "$seed"; AGENT_BOARD_LEAD=1 run thinker revise-claude-md-nudge.py "$tmp/nudge" --scoped
check "revise-claude-md-nudge thinker, with the lead marker leaked in: nothing" test $rc -eq 0 -a ! -s "$tmp/o"
unset CLAUDE_MD_REVISE_MIN_TOOL_USES TC_TEAMMATE_ARGS_FILE

# ---- context-size-guard -----------------------------------------------------------------------------------------------
python3 -c 'import json
print(json.dumps({"type":"assistant","message":{"role":"assistant","usage":{"input_tokens":1,"cache_read_input_tokens":400000,"cache_creation_input_tokens":0,"output_tokens":1}}}))' > "$tmp/ctx.jsonl"
export CLAUDE_CONTEXT_GUARD_STATE="$tmp/ctxstate" TC_STATE="$tmp/ctx-tc"
guard() { rm -rf "$CLAUDE_CONTEXT_GUARD_STATE"; run $1 context-size-guard.sh "$tmp/ctxp-$ev" --scoped; }
tail_text="If you are a teammate, tell the lead in your next message."
for ev in UserPromptSubmit PostToolUse Stop; do
  python3 -c 'import json,sys; print(json.dumps({"session_id":"thk-ctx","transcript_path":sys.argv[1],"hook_event_name":sys.argv[2]}))' "$tmp/ctx.jsonl" $ev > "$tmp/ctxp-$ev"
  for m in lead neither; do
    guard $m
    check "context-size-guard $m $ev: 400K, run /handoff" says "CONTEXT AT 400K TOKENS (limit 300000). Run /handoff"
    [[ $ev == Stop ]] || check "  and the model is told the same" says "run the agent-board:handoff skill"
    if [[ $ev == UserPromptSubmit ]]; then check "  with no teammate tail" test "$(grep -c "$tail_text" $tmp/o)" = 0
    else check "  with the teammate tail" says "$tail_text"; fi
  done
  plain="$(<$tmp/o)"
  guard thinker
  check "context-size-guard thinker $ev: warns" test -s "$tmp/o"
  check "  names the summary and tmux-ctl engine thread refresh" python3 -c 'import sys; t=open(sys.argv[1]).read(); assert "summary" in t and "tmux-ctl engine thread refresh" in t' "$tmp/o"
  check "  never names /handoff" test "$(grep -c '/handoff\|agent-board:handoff' $tmp/o)" = 0
  check "  the 400K size is still named" grep -q '400K' "$tmp/o"
  # a helper does not inherit the thinker variables (probe 2026-12-23); guard: if it did, it is still a teammate and must not refresh
  print -r -- "/x/claude --agent-name h" > "$tmp/args"; TC_TEAMMATE_ARGS_FILE="$tmp/args" guard thinker
  check "context-size-guard thinker's helper $ev (argv --agent-name): the teammate's text" test "$(<$tmp/o)" = "$plain"
done
# the same through the real ps call: the args of the process CLAUDE_PID names
python3 -c 'import time; time.sleep(60)' --agent-name h & helper=$!
tt_wait 5 eval 'ps -o args= -p $helper | grep -q -- --agent-name'
ev=PostToolUse; CLAUDE_PID=$helper guard thinker
check "context-size-guard thinker's helper (ps on CLAUDE_PID): the teammate's text" says "$tail_text"
check "  and no thread refresh" test "$(grep -c 'thread refresh' $tmp/o)" = 0
kill $helper; wait $helper 2>/dev/null
CLAUDE_PID=$$ guard thinker
check "context-size-guard thinker (ps on CLAUDE_PID, no --agent-name): the thinker's text" says "thread refresh"
tt_done
