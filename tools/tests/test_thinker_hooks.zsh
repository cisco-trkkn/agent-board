source "${0:A:h}/lib.zsh"
# The plugin's hooks in a thinker (AGENT_BOARD_THINKER=1, TC_THREAD=idea:<slug>; no AGENT_BOARD_LEAD).
# Each script runs itself, with a payload on stdin, as lead, as thinker and as neither. A lead and a neither session must
# answer byte for byte as the script did at BASE (0e8165ae); a thinker has the answer its header states.
BASE=0e8165ae
S=claude/plugin/scripts
tmp="$(mktemp -d "${TMPDIR:-/tmp}/thk.XXXXXX")"; tmp="${tmp:A}"
trap 'rm -rf "$tmp"' EXIT INT TERM
export HOME="$tmp/home" TC_STATE="$tmp/state" TC_HANDOFFS_DIR="$tmp/handoffs"; mkdir -p "$HOME" "$TC_STATE" "$TC_HANDOFFS_DIR"
unset AGENT_BOARD AGENT_BOARD_LEAD AGENT_BOARD_THINKER TC_THREAD TC_ROLE TC_DESK_LEAD DISCORD_STATE_DIR TMUX TMUX_PANE CLAUDE_PID
SLUG=mytopic

# the base copies sit in a tree shaped like the checkout, so the scripts that locate the repo from their own path still do
mkdir -p "$tmp/base/$S"
for f in agent-name-guard.sh remote-ask-guard.sh teammate-remind.sh discord-env-scrub.sh handoff-arm.sh lead-stop-guard.sh revise-claude-md-nudge.py context-size-guard.sh; do
  git -C "$TT_REPO" show "$BASE:$S/$f" > "$tmp/base/$S/$f" || { print -r -- "FAIL cannot read $f at $BASE"; exit 1 }
  chmod +x "$tmp/base/$S/$f"
done
for d in tools bin board; do ln -s "$TT_REPO/$d" "$tmp/base/$d"; done

# run <tree: new|base> <mode: lead|thinker|neither> <script> <payload-file> [args]: output in $tmp/o $tmp/e, status in $rc
run() {
  local tree=$1 mode=$2 script=$3 pl=$4; shift 4
  local root=$TT_REPO; [[ $tree == base ]] && root=$tmp/base
  local -a e=(env -u AGENT_BOARD_LEAD -u AGENT_BOARD_THINKER -u TC_THREAD)
  case $mode in
    lead)    e+=(AGENT_BOARD_LEAD=1) ;;
    thinker) e+=(AGENT_BOARD_THINKER=1 TC_THREAD=idea:$SLUG) ;;
  esac
  "${e[@]}" "$root/$S/$script" "$@" < "$pl" > "$tmp/o" 2> "$tmp/e"; rc=$?
}
# same <mode> <script> <payload-file> [args]: new and base give the same stdout, stderr and status
same() {
  local mode=$1; shift
  [[ -n "$PREP" ]] && eval "$PREP"
  run base $mode "$@"; local o="$(<$tmp/o)" e="$(<$tmp/e)" r=$rc
  [[ -n "$PREP" ]] && eval "$PREP"
  run new $mode "$@"
  [[ "$(<$tmp/o)" == "$o" && "$(<$tmp/e)" == "$e" && $rc == $r ]] || { print -r -- "  base: rc=$r out=$o err=$e"; print -r -- "  new:  rc=$rc out=$(<$tmp/o) err=$(<$tmp/e)"; return 1 }
}
PREP=

# ---- agent-name-guard -------------------------------------------------------------------------------------------------
ang() { python3 -c 'import json,sys; print(json.dumps({"tool_name":"Agent","tool_input":json.loads(sys.argv[1])}))' "$1" > "$tmp/p"; }
ang '{"description":"x","prompt":"y"}'; cp "$tmp/p" "$tmp/ang-unnamed"
ang '{"description":"x","prompt":"y","name":"scout"}'; cp "$tmp/p" "$tmp/ang-scout"
ang "{\"description\":\"x\",\"prompt\":\"y\",\"name\":\"$SLUG-recon\"}"; cp "$tmp/p" "$tmp/ang-ok"
ang '{"description":"x","prompt":"y","name":"mytopicrecon-x","subagent_type":"fork"}'; cp "$tmp/p" "$tmp/ang-fork"
for m in lead neither; do
  for p in unnamed scout ok fork; do check "agent-name-guard $m $p: as at base" same $m agent-name-guard.sh "$tmp/ang-$p" --scoped; done
done
run new thinker agent-name-guard.sh "$tmp/ang-unnamed" --scoped
check "agent-name-guard thinker, unnamed: denied like a lead" test $rc -eq 2 && [[ "$(<$tmp/e)" == *"Give this agent a name"* ]]
run new thinker agent-name-guard.sh "$tmp/ang-scout" --scoped
check "agent-name-guard thinker, name without the slug: denied" test $rc -eq 2
check "  and the message gives the form $SLUG-recon" grep -qF "$SLUG-recon" "$tmp/e"
run new thinker agent-name-guard.sh "$tmp/ang-ok" --scoped
check "agent-name-guard thinker, $SLUG-recon: allowed" test $rc -eq 0 -a ! -s "$tmp/o" -a ! -s "$tmp/e"
run new thinker agent-name-guard.sh "$tmp/ang-fork" --scoped
check "agent-name-guard thinker, a fork is denied as for a lead" test $rc -eq 2
AGENT_NAME_GUARD=0 run new thinker agent-name-guard.sh "$tmp/ang-scout" --scoped
check "agent-name-guard thinker, kill switch: allowed" test $rc -eq 0

# ---- remote-ask-guard -------------------------------------------------------------------------------------------------
python3 -c 'import json; print(json.dumps({"tool_name":"AskUserQuestion","session_id":"thk-sess","tool_input":{}}))' > "$tmp/ask"
python3 -c 'import json; print(json.dumps({"tool_name":"AskUserQuestion","session_id":"thk-sess","agent_id":"h1","tool_input":{}}))' > "$tmp/ask-helper"
export REMOTE_GUARD_ARGS=""   # the Claude process args: no --agent-id
for m in lead neither; do
  check "remote-ask-guard $m: as at base" same $m remote-ask-guard.sh "$tmp/ask"
  check "remote-ask-guard $m, helper: as at base" same $m remote-ask-guard.sh "$tmp/ask-helper"
done
run new thinker remote-ask-guard.sh "$tmp/ask"
check "remote-ask-guard thinker: refused with no marker" test $rc -eq 2
check "  and the text is the numbered list in the thread" grep -qxF "ask in the thread as a numbered list with tmux-ctl discord send, then end your turn" "$tmp/e"
ls "$TC_STATE/remote" >/dev/null 2>&1 && print -r -- "  a marker was written"
check "  and no marker is written" test ! -e "$TC_STATE/remote"
run new thinker remote-ask-guard.sh "$tmp/ask-helper"
check "remote-ask-guard thinker's helper (payload agent_id): the teammate text" grep -qxF "ask the lead with SendMessage; the user is not at your window" "$tmp/e"
REMOTE_GUARD_ARGS="/x/claude --agent-id h@t" run new thinker remote-ask-guard.sh "$tmp/ask"
check "remote-ask-guard thinker's helper (argv --agent-id): the teammate text" grep -qxF "ask the lead with SendMessage; the user is not at your window" "$tmp/e"
python3 -c 'import json; print(json.dumps({"tool_name":"Bash","session_id":"thk-sess","tool_input":{}}))' > "$tmp/bash"
run new thinker remote-ask-guard.sh "$tmp/bash"
check "remote-ask-guard thinker, another tool: allowed" test $rc -eq 0 -a ! -s "$tmp/e"
unset REMOTE_GUARD_ARGS

# ---- teammate-remind --------------------------------------------------------------------------------------------------
: > "$tmp/args"; export TC_TEAMMATE_ARGS_FILE="$tmp/args"
python3 -c 'import json; print(json.dumps({"session_id":"thk-sess","hook_event_name":"Stop","transcript_path":"/nonexistent"}))' > "$tmp/stop"
PREP='rm -rf "$TC_STATE/teammates"; mkdir -p "$TC_STATE/teammates/thk-sess"; print -r -- "{\"name\":\"scout\",\"ts\":1700000000,\"first_line\":\"done\"}" > "$TC_STATE/teammates/thk-sess/scout.json"'
for m in lead neither; do check "teammate-remind $m: as at base" same $m teammate-remind.sh "$tmp/stop" --scoped; done
eval "$PREP"; run new lead teammate-remind.sh "$tmp/stop" --scoped; lead_out="$(<$tmp/o)"
eval "$PREP"; run new thinker teammate-remind.sh "$tmp/stop" --scoped
check "teammate-remind: the lead is reminded (fixture is live)" test -n "$lead_out"
check "teammate-remind thinker: the same block as a lead" test "$(<$tmp/o)" = "$lead_out"
eval "$PREP"; print -r -- "/x/claude --agent-name h" > "$tmp/args"; run new thinker teammate-remind.sh "$tmp/stop" --scoped
check "teammate-remind thinker's helper: silent" test ! -s "$tmp/o"
: > "$tmp/args"; PREP=; unset TC_TEAMMATE_ARGS_FILE

# ---- discord-env-scrub ------------------------------------------------------------------------------------------------
: > "$tmp/empty"
envfile() { rm -f "$tmp/envfile"; export CLAUDE_ENV_FILE="$tmp/envfile" DISCORD_STATE_DIR="$tmp/dsd"; }
scrub() { envfile; run new $1 discord-env-scrub.sh "$tmp/empty" --scoped; }
for m in lead neither; do
  envfile; run base $m discord-env-scrub.sh "$tmp/empty" --scoped; b="$(cat $tmp/envfile 2>/dev/null)"
  scrub $m
  check "discord-env-scrub $m: as at base" test "$(cat $tmp/envfile 2>/dev/null)" = "$b" -a ! -s "$tmp/o"
done
scrub thinker
check "discord-env-scrub thinker: appends the unset line as for a lead" grep -qxF 'unset DISCORD_STATE_DIR DISCORD_BOT_TOKEN' "$tmp/envfile"
run new thinker discord-env-scrub.sh "$tmp/empty" --scoped
check "discord-env-scrub thinker: once" test "$(grep -c unset $tmp/envfile)" = 1
unset CLAUDE_ENV_FILE DISCORD_STATE_DIR

# ---- handoff-arm ------------------------------------------------------------------------------------------------------
SID=thk00000-1111-4222-8333-444444444444
python3 -c 'import json,sys; print(json.dumps({"session_id":sys.argv[1],"hook_event_name":"PostToolUse","tool_name":"Write","tool_input":{"file_path":sys.argv[2]}}))' "$SID" "$TC_HANDOFFS_DIR/doc.md" > "$tmp/write"
print -r -- "/x/claude --permission-mode default" > "$tmp/args"; export TC_TEAMMATE_ARGS_FILE="$tmp/args"
mark="$TC_STATE/handoff-pending/$SID"
hmark() { rm -rf "$TC_STATE/handoff-pending"; run new $1 handoff-arm.sh "$tmp/write" --scoped; }
hmark lead;    check "handoff-arm lead: arms the mark (fixture is live)" test -e "$mark"
hmark neither; check "handoff-arm neither: no mark" test ! -e "$mark"
hmark thinker; check "handoff-arm thinker: no mark" test ! -e "$mark" -a ! -s "$tmp/o"
rm -rf "$TC_STATE/handoff-pending"; AGENT_BOARD_LEAD=1 run new thinker handoff-arm.sh "$tmp/write" --scoped
check "handoff-arm thinker, even with the lead marker leaked in: no mark" test ! -e "$mark"
unset TC_TEAMMATE_ARGS_FILE

# ---- lead-stop-guard --------------------------------------------------------------------------------------------------
python3 -c 'import json,sys; print(json.dumps({"session_id":sys.argv[1],"hook_event_name":"Stop"}))' "$SID" > "$tmp/stopg"
export TMUX=/x,1,0 TMUX_PANE=%1
PREP='rm -rf "$TC_STATE/stop-guard"; mkdir -p "$TC_STATE/handoff-pending"; : > "$TC_STATE/handoff-pending/'$SID'"'
for m in lead neither; do check "lead-stop-guard $m: as at base" same $m lead-stop-guard.sh "$tmp/stopg" --scoped; done
eval "$PREP"; run new lead lead-stop-guard.sh "$tmp/stopg" --scoped
check "lead-stop-guard lead: blocks (fixture is live)" grep -q '"decision":"block"' "$tmp/o"
eval "$PREP"; run new thinker lead-stop-guard.sh "$tmp/stopg" --scoped
check "lead-stop-guard thinker: nothing, exit 0" test $rc -eq 0 -a ! -s "$tmp/o"
eval "$PREP"; AGENT_BOARD_LEAD=1 run new thinker lead-stop-guard.sh "$tmp/stopg" --scoped
check "lead-stop-guard thinker, with the lead marker leaked in: nothing" test $rc -eq 0 -a ! -s "$tmp/o"
PREP=; unset TMUX TMUX_PANE

# ---- revise-claude-md-nudge -------------------------------------------------------------------------------------------
for i in 1 2 3; do print -r -- '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Bash"}]}}'; done > "$tmp/tr.jsonl"
python3 -c 'import json,sys; print(json.dumps({"session_id":"thk-nudge","transcript_path":sys.argv[1],"hook_event_name":"Stop"}))' "$tmp/tr.jsonl" > "$tmp/nudge"
export CLAUDE_MD_REVISE_MIN_TOOL_USES=1 TC_TEAMMATE_ARGS_FILE="$tmp/args"
PREP='rm -rf "$HOME/.claude/state/revise-claude-md"'
for m in lead neither; do check "revise-claude-md-nudge $m: as at base" same $m revise-claude-md-nudge.py "$tmp/nudge" --scoped; done
eval "$PREP"; run new lead revise-claude-md-nudge.py "$tmp/nudge" --scoped
check "revise-claude-md-nudge lead: blocks (fixture is live)" grep -q '"decision": "block"' "$tmp/o"
eval "$PREP"; run new thinker revise-claude-md-nudge.py "$tmp/nudge" --scoped
check "revise-claude-md-nudge thinker: nothing, no marker" test $rc -eq 0 -a ! -s "$tmp/o" -a ! -e "$HOME/.claude/state/revise-claude-md/thk-nudge"
eval "$PREP"; AGENT_BOARD_LEAD=1 run new thinker revise-claude-md-nudge.py "$tmp/nudge" --scoped
check "revise-claude-md-nudge thinker, with the lead marker leaked in: nothing" test $rc -eq 0 -a ! -s "$tmp/o"
PREP=; unset CLAUDE_MD_REVISE_MIN_TOOL_USES TC_TEAMMATE_ARGS_FILE

# ---- context-size-guard -----------------------------------------------------------------------------------------------
python3 -c 'import json
print(json.dumps({"type":"assistant","message":{"role":"assistant","usage":{"input_tokens":1,"cache_read_input_tokens":400000,"cache_creation_input_tokens":0,"output_tokens":1}}}))' > "$tmp/ctx.jsonl"
export CLAUDE_CONTEXT_GUARD_STATE="$tmp/ctxstate" TC_STATE="$tmp/ctx-tc"
for ev in UserPromptSubmit PostToolUse Stop; do
  python3 -c 'import json,sys; print(json.dumps({"session_id":"thk-ctx","transcript_path":sys.argv[1],"hook_event_name":sys.argv[2]}))' "$tmp/ctx.jsonl" $ev > "$tmp/ctxp-$ev"
  PREP='rm -rf "$CLAUDE_CONTEXT_GUARD_STATE"'
  for m in lead neither; do check "context-size-guard $m $ev: as at base" same $m context-size-guard.sh "$tmp/ctxp-$ev" --scoped; done
  eval "$PREP"; run new thinker context-size-guard.sh "$tmp/ctxp-$ev" --scoped
  check "context-size-guard thinker $ev: warns" test -s "$tmp/o"
  check "  names the summary and tmux-ctl engine thread refresh" python3 -c 'import sys; t=open(sys.argv[1]).read(); assert "summary" in t and "tmux-ctl engine thread refresh" in t' "$tmp/o"
  check "  never names /handoff" test "$(grep -c '/handoff\|agent-board:handoff' $tmp/o)" = 0
  check "  the 400K size is still named" grep -q '400K' "$tmp/o"
done
PREP=
tt_done
