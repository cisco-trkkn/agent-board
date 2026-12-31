source "${0:A:h}/lib.zsh"
# PreToolUse(AskUserQuestion) guard by role. The transcript fixture holds rows in the shape of a real lead transcript
# (78659598, 2026-11-19), ids and text replaced; its last user row has origin {kind: channel, server: plugin:discord:discord}.
H="${TC_REMOTE_GUARD:-$TT_REPO/claude/plugin/scripts/remote-ask-guard.sh}"
FIX="$TT_REPO/tools/tests/fixtures/remote/transcript-channel.jsonl"
tt_setup shell
tmp="$(mktemp -d "${TMPDIR:-/tmp}/rag.XXXXXX")"
trap 'rm -rf "$tmp"; tt_teardown' EXIT INT TERM
# the hook process of this test run may itself sit in a teammate: never let the real environment decide a role
unset CLAUDE_PID TC_ROLE AGENT_BOARD_LEAD REMOTE_ASK_GUARD TC_DESK_LEAD
export REMOTE_GUARD_ARGS="claude --some-flag"
SID=sess-9; M="$TC_STATE/remote/$SID"; mkdir -p "$TC_STATE/remote"
TM='ask the lead with SendMessage; the user is not at your window'
LEAD='the user is remote: ask in Discord as a numbered list with the reply tool'
PEER='the user is remote: write the question as plain text and end your turn; it reaches Discord as a Needs you item'

# run <extra json keys as python dict literal> [tool]; env prefix via the variables set by the caller
payload() { python3 -c 'import json,sys; d={"session_id":"sess-9","hook_event_name":"PreToolUse","tool_name":sys.argv[2],"tool_input":{"questions":[{"question":"q?","header":"h","multiSelect":False,"options":[{"label":"A","description":"a"},{"label":"B","description":"b"}]}]}}; d.update(eval(sys.argv[1])); print(json.dumps(d))' "$1" "${2:-AskUserQuestion}"; }
run() { payload "$@" | "$H" --scoped >"$tmp/o" 2>"$tmp/e"; rc=$?; out="$(<$tmp/o)"; err="$(<$tmp/e)"; }
denies() { [[ $rc == 2 && -z "$out" && "$err" == "$1" ]]; }   # $(...) drops the trailing newline: exact text
silent() { [[ $rc == 0 && -z "$out" && -z "$err" ]]; }
setmark() { mkdir -p "$TC_STATE/remote"; : > "$M"; }
clr() { rm -f "$M"; }
# mk_tr <out> <uuid>: the fixture rows up to and including <uuid>, so that row is the last one; mk_tr_extra <out> <json row> appends a row to the first 4
mk_tr() { python3 -c 'import json,sys; rows=[]; [rows.append(json.loads(l)) for l in open(sys.argv[1])]; i=[r["uuid"] for r in rows].index(sys.argv[3]); open(sys.argv[2],"w").write("".join(json.dumps(r)+"\n" for r in rows[:i+1]))' "$FIX" "$1" "$2"; }
mk_tr_extra() { python3 -c 'import json,sys; rows=[json.loads(l) for l in open(sys.argv[1])][:4]; rows.append(json.loads(sys.argv[3])); open(sys.argv[2],"w").write("".join(json.dumps(r)+"\n" for r in rows))' "$FIX" "$1" "$2"; }

clr; export TC_ROLE=worker; run '{}'
check "worker, no marker: teammate/worker text"          denies "$TM"
setmark; run '{}'
check "worker, marker: same text"                         denies "$TM"
unset TC_ROLE; clr; run '{"agent_id":"a1"}'
check "payload agent_id: same text"                       denies "$TM"
REMOTE_GUARD_ARGS="x --agent-id a@b" run '{}'
check "teammate argv (--agent-id): same text"             denies "$TM"
export AGENT_BOARD_LEAD=1; clr; run '{"agent_id":"a1"}'
check "lead without marker + agent_id: teammate text (order)"   denies "$TM"   # mutation: lead branch before agent_id -> this fails
setmark; run '{}'
check "lead + marker: remote-lead text"                   denies "$LEAD"
clr; run '{}'
check "lead without marker: rc 0 silent"                  silent
clr; run "{\"transcript_path\":\"$FIX\"}"
check "lead, channel transcript: remote-lead text"        denies "$LEAD"
check "  ... and the marker is now written"               test -f "$M"
setmark; mk_tr "$tmp/typed.jsonl" u1; run "{\"transcript_path\":\"$tmp/typed.jsonl\"}"
check "lead, marker, last row origin human/typed: allowed"             silent
check "  ... and the marker is removed"                   test ! -e "$M"
setmark; mk_tr "$tmp/tm.jsonl" u3b; run "{\"transcript_path\":\"$tmp/tm.jsonl\"}"
# real shape: no origin, text "Another Claude session sent a message:\n<teammate-message" (17 of 17 such rows in the real lead transcript)
# mutation: clear on any row that does not start with <teammate-message (the old rule) -> this and the next fail
check "lead, marker, last row a real-shaped teammate message: remote text" denies "$LEAD"
check "  ... marker kept"                                 test -f "$M"
setmark; mk_tr "$tmp/tn.jsonl" u3c; run "{\"transcript_path\":\"$tmp/tn.jsonl\"}"
check "lead, marker, last row task-notification origin: remote text, marker kept"  denies "$LEAD"
setmark; mk_tr_extra "$tmp/plain.jsonl" '{"type":"user","isSidechain":false,"uuid":"x","message":{"role":"user","content":"no origin at all"}}'; run "{\"transcript_path\":\"$tmp/plain.jsonl\"}"
check "lead, marker, last row with no origin (not positively typed): marker kept"  denies "$LEAD"
setmark; run '{"transcript_path":"/nonexistent/t.jsonl"}'
check "lead, marker, missing transcript: marker decides"  denies "$LEAD"
# rule 2b: a lead with no marker is remote when the bridge saw the user within 12 h and no typed prompt is newer
# mkum <dir> <hours old> [raw]: <dir>/last-user-message.json in the bridge's shape (JS toISOString)
mkum() { mkdir -p "$1"; if [[ -n "$3" ]]; then print -r -- "$3" > "$1/last-user-message.json"; else python3 -c 'import json,sys; from datetime import datetime,timezone,timedelta; t=datetime.now(timezone.utc)-timedelta(hours=float(sys.argv[2])); json.dump({"ts":t.strftime("%Y-%m-%dT%H:%M:%S.000Z"),"message_id":"1234567890123456789"},open(sys.argv[1]+"/last-user-message.json","w"))' "$1" "$2"; fi }
# mktr_h <out> <minutes ago> <origin json>: a user row with that origin and age appended to the first 4 fixture rows
mktr_h() { local ts="$(python3 -c 'import sys; from datetime import datetime,timezone,timedelta; print((datetime.now(timezone.utc)-timedelta(minutes=float(sys.argv[1]))).strftime("%Y-%m-%dT%H:%M:%S.000Z"))' "$2")"
  mk_tr_extra "$1" "{\"type\":\"user\",\"isSidechain\":false,\"uuid\":\"h\",\"timestamp\":\"$ts\",\"origin\":$3,\"message\":{\"role\":\"user\",\"content\":\"typed\"}}"; }
DD="$tmp/discord"; export AGENT_BOARD_LEAD=1 DISCORD_STATE_DIR="$DD"; clr
mkum "$DD" 1; mktr_h "$tmp/t_old.jsonl" 120 '{"kind":"human"}'
run "{\"transcript_path\":\"$tmp/t_old.jsonl\"}"
check "2b: lead, no marker, Discord 1 h ago, typed prompt older: remote-lead text"   denies "$LEAD"
check "  ... and no marker is written"                    test ! -e "$M"
mktr_h "$tmp/t_new.jsonl" 5 '{"kind":"human"}'
run "{\"transcript_path\":\"$tmp/t_new.jsonl\"}"
check "2b: typed prompt newer than the Discord message: silent"   silent   # mutation: drop the newer-human check -> fails
mktr_h "$tmp/t_20h.jsonl" 1200 '{"kind":"human"}'   # older than the 13 h file: only the age test can make this silent
mkum "$DD" 13; run "{\"transcript_path\":\"$tmp/t_20h.jsonl\"}"
check "2b: Discord message 13 h ago: silent"              silent   # mutation: 86400 -> fails
rm -f "$DD/last-user-message.json"; run "{\"transcript_path\":\"$tmp/t_old.jsonl\"}"
check "2b: no file: silent"                               silent
mkum "$DD" 1 'not json{'; run "{\"transcript_path\":\"$tmp/t_old.jsonl\"}"
check "2b: unparsable file: silent (fails open)"          silent
mkum "$DD" 1 '{"ts":"yesterday","message_id":"1"}'; run "{\"transcript_path\":\"$tmp/t_old.jsonl\"}"
check "2b: unparsable ts: silent"                         silent
mkum "$DD" 1; run '{"transcript_path":"/nonexistent/t.jsonl"}'
check "2b: recent file, unreadable transcript: fails open, silent"   silent
mkum "$DD" 1; run "{\"transcript_path\":\"$tmp/t_old.jsonl\"}"
check "2b: marker still absent after a deny"              test ! -e "$M"
export TC_ROLE=worker; run "{\"transcript_path\":\"$tmp/t_old.jsonl\"}"; unset TC_ROLE
check "2b: worker order unchanged: teammate text"         denies "$TM"
# tmux fallback: no DISCORD_STATE_DIR -> $TC_STATE/discord/<session of TMUX_PANE> (the scratch session is "tt")
unset DISCORD_STATE_DIR; rm -rf "$DD"
run "{\"transcript_path\":\"$tmp/t_old.jsonl\"}"
check "2b: tmux fallback, no file under the session dir: silent"   silent
mkum "$TC_STATE/discord/tt" 1; run "{\"transcript_path\":\"$tmp/t_old.jsonl\"}"
check "2b: tmux fallback, TMUX_PANE session dir holds a recent file: remote-lead text"   denies "$LEAD"
tt rename-session -t '=tt' tt-bg; mkum "$TC_STATE/discord/tt" 1; run "{\"transcript_path\":\"$tmp/t_old.jsonl\"}"
check "2b: tmux fallback strips -bg from the session name"   denies "$LEAD"
tt rename-session -t '=tt-bg' tt
# the relay's startup prompt reaches the new lead as a row with origin human; it is not a typed prompt (final review I1).
# The text comes from sessions.prompt_for itself, so a change there breaks this test instead of drifting.
SP="$(cd "$TT_REPO" && python3 -c 'import sys; sys.path.insert(0,"board"); import sessions; print(sessions.prompt_for("/x/doc.md"))')"
agoz() { python3 -c 'import sys; from datetime import datetime,timezone,timedelta; print((datetime.now(timezone.utc)-timedelta(minutes=1)).strftime("%Y-%m-%dT%H:%M:%S.000Z"))'; }
mkrow() { python3 -c 'import json,sys; rows=[json.loads(l) for l in open(sys.argv[1])][:4]; rows.append({"type":"user","isSidechain":False,"uuid":"s","timestamp":sys.argv[4],"origin":{"kind":"human"},"message":{"role":"user","content":sys.argv[3]}}); open(sys.argv[2],"w").write("".join(json.dumps(r)+"\n" for r in rows))' "$FIX" "$1" "$2" "$3"; }
mkrow "$tmp/startup.jsonl" "$SP" "$(agoz)"
setmark; run "{\"transcript_path\":\"$tmp/startup.jsonl\"}"
check "I1: marker + only user row is the relay startup prompt: remote-lead text"   denies "$LEAD"
check "  ... and the marker is kept"                       test -f "$M"
clr; export DISCORD_STATE_DIR="$tmp/dd1"; mkum "$DISCORD_STATE_DIR" 0.0833
run "{\"transcript_path\":\"$tmp/startup.jsonl\"}"
check "I1: no marker, Discord 5 min ago, startup prompt newer: 2b still denies"   denies "$LEAD"
mkrow "$tmp/typed2.jsonl" "please look at the failing test" "$(agoz)"
run "{\"transcript_path\":\"$tmp/typed2.jsonl\"}"
check "I1 control: 2b, a different typed prompt newer than Discord: silent"   silent
setmark; run "{\"transcript_path\":\"$tmp/typed2.jsonl\"}"
check "I1 control: a different typed prompt clears the marker"   silent
check "  ... marker removed"                               test ! -e "$M"
unset DISCORD_STATE_DIR
# --- the engine desk (TC_DESK on unless 0): a resident lead keeps the Discord plugin, so it gets the reply-tool text whatever the
# desk says. Only the engine's on-demand lead (TC_DESK_LEAD set) asks through the engine.
DESK='the user is remote: ask with tmux-ctl engine ask --lead "<question>" --option <a> --option <b>'
# the desk is on only for a project whose bridge.json names a home channel: without one, today's text
setmark; unset TC_DESK; run '{}'
check "desk unset, no home channel, lead + marker: today's reply tool text" denies "$LEAD"
# the on-demand lead is denied whatever else says (desk spec §4: never), marker or no marker
clr; TC_DESK=1 TC_DESK_LEAD=L1 run "{\"transcript_path\":\"$tmp/typed2.jsonl\"}"
check "on-demand lead, no marker, no recent message: denied all the same"    denies "$DESK"
mkdir -p "$TC_STATE/discord/tt"; print -r -- '{"channel":"100000000000000001"}' > "$TC_STATE/discord/tt/bridge.json"
export TC_DESK_LEAD=L1
setmark; TC_DESK=1 run '{}'
check "desk on (TC_DESK=1), on-demand lead + marker: engine ask text"     denies "$DESK"
unset TC_DESK; setmark; run '{}'
check "desk on (TC_DESK unset), on-demand lead + marker: engine ask text" denies "$DESK"
clr; mkum "$TC_STATE/discord/tt" 1; export TC_DESK=1; run "{\"transcript_path\":\"$tmp/t_old.jsonl\"}"
check "desk on, on-demand lead, 2b (no marker, recent Discord message): engine ask text" denies "$DESK"
unset TC_DESK_LEAD
setmark; run '{}'
check "desk on (TC_DESK=1), resident lead + marker: reply tool text"     denies "$LEAD"
unset TC_DESK; setmark; run '{}'
check "desk on (TC_DESK unset), resident lead + marker: reply tool text" denies "$LEAD"
clr; run "{\"transcript_path\":\"$tmp/t_old.jsonl\"}"
check "desk on, resident lead, 2b: reply tool text"                      denies "$LEAD"
setmark; TC_DESK_LEAD= run '{}'
check "desk on, empty TC_DESK_LEAD counts as resident: reply tool text"  denies "$LEAD"
clr; run "{\"transcript_path\":\"$FIX\"}"
check "desk on, resident lead, channel transcript: reply tool text"      denies "$LEAD"
check "  ... and the transcript branch writes the marker"                test -f "$M"
export TC_DESK=0; setmark; run '{}'
check "TC_DESK=0, lead + marker: today's reply tool text"      denies "$LEAD"
clr; run "{\"transcript_path\":\"$tmp/t_old.jsonl\"}"
check "TC_DESK=0, 2b: today's reply tool text"                 denies "$LEAD"
setmark; TC_DESK_LEAD=L1 run '{}'
check "TC_DESK=0 with TC_DESK_LEAD set: today's reply tool text" denies "$LEAD"
# --- the guard's marker writes are the same with the desk on as off: only the transcript branch writes one (the lead has the
# plugin, so it answers with the reply tool; no deny writes or touches a marker)
fresh() { python3 -c 'import os,sys,time; sys.exit(0 if time.time()-os.path.getmtime(sys.argv[1])<60 else 1)' "$1"; }
no_markers() { [[ -z "$(ls -A "$TC_STATE/remote" 2>/dev/null)" ]]; }
OLD="{\"transcript_path\":\"$tmp/t_old.jsonl\"}"   # a typed prompt older than the Discord message: rule 2b applies
unset TC_DESK_LEAD; mkum "$TC_STATE/discord/tt" 1
export TC_DESK=1; rm -rf "$TC_STATE/remote"; run "$OLD"
check "desk on, resident lead, 2b: denies with the reply tool text"        denies "$LEAD"
check "  ... and writes no marker"                                         test ! -e "$M"
unset TC_DESK; clr; run "$OLD"
check "desk on (TC_DESK unset), resident lead, 2b: no marker written"      test ! -e "$M"
export TC_DESK=1
setmark; touch -t "$(date -v-13H +%Y%m%d%H%M)" "$M"; run '{}'
check "desk on, resident lead, own marker 13 h old: denies"                denies "$LEAD"
check "  ... and the marker is not touched"                                eval '[[ -f "$M" ]] && ! fresh "$M"'
setmark; run "{\"transcript_path\":\"$tmp/t_new.jsonl\"}"
check "desk on, resident lead, newer typed prompt: allowed"                silent
check "  ... and the marker is removed"                                    test ! -e "$M"
rm -rf "$TC_STATE/remote"; mkdir -p "$TC_STATE/remote"
run "{\"session_id\":\"../evil\",\"transcript_path\":\"$tmp/t_old.jsonl\"}"
check "desk on, resident lead, 2b, session id with a path: denies"         denies "$LEAD"
check "  ... and no marker is written"                                     eval 'no_markers && [[ ! -e "$TC_STATE/evil" ]]'
run "{\"session_id\":None,\"transcript_path\":\"$tmp/t_old.jsonl\"}"
check "desk on, resident lead, 2b, no session id: denies"                  denies "$LEAD"
check "  ... and no marker is written"                                     no_markers
rm -rf "$TC_STATE/remote"; : > "$TC_STATE/remote"; run '{}'
check "desk on, resident lead, remote dir unusable: still denies"          denies "$LEAD"
rm -f "$TC_STATE/remote"; mkdir -p "$TC_STATE/remote"
export TC_ROLE=worker; run "$OLD"; unset TC_ROLE
check "desk on, worker: teammate text"                                     denies "$TM"
check "  ... and no marker is written"                                     no_markers
export TC_DESK_LEAD=L1; run "$OLD"; unset TC_DESK_LEAD
check "desk on, on-demand lead, 2b: engine ask text"                       denies "$DESK"
check "  ... and no marker is written"                                     no_markers
export TC_DESK=0; run "$OLD"
check "TC_DESK=0, 2b: reply tool text"                                     denies "$LEAD"
check "  ... and no marker is written"                                     no_markers
setmark; touch -t "$(date -v-13H +%Y%m%d%H%M)" "$M"; run '{}'
check "TC_DESK=0, own marker 13 h old: denies, marker not touched"         eval 'denies "$LEAD" && ! fresh "$M"'
clr
unset AGENT_BOARD_LEAD
setmark; touch -t "$(date -v-1H +%Y%m%d%H%M)" "$M"; run '{}'
check "peer, marker 1 h old: peer text"                   denies "$PEER"
touch -t "$(date -v-13H +%Y%m%d%H%M)" "$M"; run '{}'
check "peer, marker 13 h old: allowed"                    silent   # mutation: drop the age test -> fails
clr; run '{}'
check "peer, no marker: allowed"                          silent
setmark; run '{}' Bash
check "other tool: allowed"                               silent
REMOTE_ASK_GUARD=0 run '{}'
check "REMOTE_ASK_GUARD=0 allows"                         silent
export TC_ROLE=worker; REMOTE_ASK_GUARD=0 run '{}'
check "REMOTE_ASK_GUARD=0 allows a worker too"            silent
unset TC_ROLE
# one real unpatched `ps -o args=` run: a live process whose argv holds --agent-id, named by CLAUDE_PID (no REMOTE_GUARD_ARGS seam)
clr; zsh -c "sleep 30; :" _ --agent-id real@probe & spid=$!; sleep 0.3
payload '{}' | env -u REMOTE_GUARD_ARGS CLAUDE_PID=$spid "$H" >"$tmp/o" 2>"$tmp/e"; rc=$?; out="$(<$tmp/o)"; err="$(<$tmp/e)"
kill $spid 2>/dev/null
check "real ps of CLAUDE_PID with --agent-id in argv: teammate text"  denies "$TM"
echo 'not json' | "$H" >"$tmp/o" 2>"$tmp/e"; rc=$?
check "malformed json: rc 0, no output"                   test $rc -eq 0 -a ! -s "$tmp/o" -a ! -s "$tmp/e"
# ---- S4 a: the Discord reply shape check (PreToolUse mcp__plugin_discord_discord__reply) ----
RT=mcp__plugin_discord_discord__reply
rpay() { python3 -c 'import json,sys; ti={"chat_id":"1","text":sys.argv[2]}; ti.update({"files":sys.argv[3:]} if len(sys.argv)>3 else {}); print(json.dumps({"session_id":"sess-9","hook_event_name":"PreToolUse","tool_name":sys.argv[1],"tool_input":ti}))' "$@"; }
rrun() { rpay "$RT" "$@" | "$H" --scoped >"$tmp/o" 2>"$tmp/e"; rc=$?; out="$(<$tmp/o)"; err="$(<$tmp/e)"; }
denied_with() { [[ $rc == 2 && -z "$out" && "$err" == *"$1"* ]]; }
BAD=$'Update\nThe engine finished three specs today and one more is queued for tonight.\n- a\n- b'
GOOD=$'✅ engine: three specs merged today\n- S1 a merged\n- S2 merged\n- one more queued for tonight'
unset TC_ROLE AGENT_BOARD_LEAD DISCORD_SHAPE_CHECK DISCORD_SHAPE_DIR; clr; rm -f "$TC_STATE/discord/sent-state.json"
rrun "queue paused"
check "reply: a short reply passes"                                   silent
rrun "$GOOD"
check "reply: a reply in shape passes"                                silent
rrun "$BAD"
check "reply: no icon on a long reply: denied with the icon fix"      denied_with "line 1 must start with a kind icon"
check "reply: the note states the shape"                              denied_with "The shape: line 1 = a kind icon"
check "reply: the refusal count is kept in <TC_STATE>/discord/sent-state.json"  test -s "$TC_STATE/discord/sent-state.json"
rrun "$BAD"
check "reply: the same text again: denied a second time"              denied_with "Discord reply not sent"
rrun "$BAD"
check "reply: the third send of the same text passes (forced)"        silent   # mutation: n >= 2 -> n >= 3 fails this
rrun "$BAD"
check "reply: after a forced pass the count starts over"              denied_with "Discord reply not sent"   # mutation: drop forget_refusals -> silent
rrun $'✅ report\n'"${(l:1300::x:)}"
check "reply: over 1200 characters: the length fix"                   denied_with "the cap is 1200"
rrun "" /tmp/detail.md
check "reply: an empty body with a file passes"                       silent
export TC_ROLE=worker; rrun "$BAD$BAD"
check "reply: a worker's reply is checked too (not the teammate text)" denied_with "Discord reply not sent"
unset TC_ROLE
DISCORD_SHAPE_CHECK=0 rrun "$BAD 2"
check "reply: DISCORD_SHAPE_CHECK=0 allows"                           silent
REMOTE_ASK_GUARD=0 rrun "$BAD 3"
check "reply: REMOTE_ASK_GUARD=0 allows"                              silent
DISCORD_SHAPE_DIR=/nonexistent rrun "$BAD 4"
check "reply: rules module missing: allowed (fails open)"             silent   # mutation: deny on an import error -> fails
setmark; export AGENT_BOARD_LEAD=1; run '{}'
check "AskUserQuestion still denied for a remote lead after the reply branch"  denies "$LEAD"
unset AGENT_BOARD_LEAD; clr
PG="$(rpay "$RT" "$GOOD")"   # built once: the timing covers the hook runs only
zmodload zsh/datetime
# run it until one takes under 200 ms, for 30 s at most: load slows many runs, but not all of them for 30 s; a slow hook slows every run
best=99 end=$(( EPOCHREALTIME + 30 ))
while (( best >= 0.2 && EPOCHREALTIME < end )); do t0=$EPOCHREALTIME; print -r -- "$PG" | "$H" --scoped >/dev/null 2>&1; dt=$(( EPOCHREALTIME - t0 )); (( dt < best )) && best=$dt; done
check "reply: a check takes under 200 ms (${best[1,5]} s)"  eval '(( best < 0.2 ))'   # mutation: `sleep 0.2` at the hook's top -> fails
# ---- S4 a: the sent-text log of replies (<TC_STATE>/discord/sent.jsonl) ----
unset AB_SENT_LOG
SL="$TC_STATE/discord/sent.jsonl"; rm -f "$SL" "$TC_STATE/discord/sent-state.json"
lastrow() { python3 -c 'import json,sys; r=json.loads(open(sys.argv[1]).read().splitlines()[-1]); print(" ".join(str(r[k]) for k in ("path","writer","passed","refusals","forced","headline")))' "$SL"; }
rrun "$GOOD"
check "sent log: a passed reply is one row (path reply, session writer, passed, 0 refusals)"  test "$(lastrow)" = "reply sess-9 True 0 False ✅ engine: three specs merged today"
check "sent log: the row never holds the text"                   test -z "$(grep -F 'S1 a merged' "$SL")"
rrun "$BAD 5"; rrun "$BAD 5"; rrun "$BAD 5"
check "sent log: a forced reply is logged with its 2 refusals"     test "$(lastrow)" = "reply sess-9 False 2 True Update"
check "sent log: refused sends write no row"                        test "$(wc -l < "$SL" | tr -d ' ')" = 2   # mutation: log before the refusal check -> 4 rows
tt_done
