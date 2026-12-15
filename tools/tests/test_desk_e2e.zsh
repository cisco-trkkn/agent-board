source "${0:A:h}/lib.zsh"
# The engine desk end to end on a scratch tmux server (-f /dev/null), as production runs it (TC_DESK_LEADS unset): free
# text and two command words written through `engine inbox-add` with no engine running, `engine start`, a status reply,
# a Confirm tap, and the engine's own exit. The free text is the resident lead's: no desk reply, no card, no reading, no
# lead ask, no model call, nothing typed into window claude. Then one read-only check against the real engine database.
# Spec 2026-12-01-ab-s0-quick-fixes-design.md.
unset -m 'ANTHROPIC_*'   # before the server starts: its panes inherit nothing that points a stray Claude at an account
unset TC_DESK_LEADS
tt_setup claude
# the engine takes the caller's git checkout as the project's repo: an empty scratch one, never a live checkout
git init -q "$TT_DIR/repo" && cd "$TT_DIR/repo" || { print -u2 "test_desk_e2e: no scratch repo"; exit 1 }
CTL="$TT_REPO/bin/tmux-ctl"
# stand-ins for the on-demand lead and the model: neither may run; each leaves a mark if it does, and no real claude starts
export TC_DESK=1 TC_ENGINE_DIR="$TT_DIR/engine" TC_DESK_LINGER_S=5 TC_DESK_LEAD_CMD="$TT_DIR/fake-lead" TC_DESK_CLAUDE="$TT_DIR/fake-model"
for v in TC_DESK TC_ENGINE_DIR TC_DESK_LINGER_S TC_DESK_LEAD_CMD TC_DESK_CLAUDE; do tt set-environment -g $v "${(P)v}"; done   # the server is already up: new windows read these
FEED="$TC_STATE/feed/tt.jsonl"
# the desk is on for a project only when its bridge.json names a home channel: a scratch one
mkdir -p "$TC_STATE/discord/tt" && print -r -- '{"channel":"100000000000000001"}' > "$TC_STATE/discord/tt/bridge.json"
for stub in lead model; do
  print -r -- "#!/bin/sh
: > '$TT_DIR/fake-$stub.ran'
exit 1" > "$TT_DIR/fake-$stub"
  chmod +x "$TT_DIR/fake-$stub"
done

wait_for() { local n=$1; shift; for (( i = 0; i < n * 2; i++ )); do "$@" && return 0; sleep 0.5; done; return 1 }
card() { python3 -c 'import json,sys
cs=[json.loads(l)["card"] for l in open(sys.argv[1]) if "\"kind\": \"card\"" in l or "\"kind\":\"card\"" in l]
cs=[c for c in cs if c["type"]==sys.argv[2]]
print(cs[-1]["buttons"][int(sys.argv[3])]["custom_id"] if cs else "")' "$FEED" "$1" "$2" 2>/dev/null }
has_card() { [[ -n "$(card $1 0)" ]] }
# every card's type and first line, in feed order
cards() { python3 -c 'import json,sys
for l in open(sys.argv[1]):
    o=json.loads(l)
    if o.get("kind")=="card": print(o["card"]["type"] + "|" + o["card"]["text"].split("\n")[0])' "$FEED" 2>/dev/null }
sql() { node -e 'const {DatabaseSync}=require("node:sqlite"); const d=new DatabaseSync(process.argv[1],{readOnly:true}); const r=d.prepare(process.argv[2]).get(); console.log(r?Object.values(r).join("|"):"")' "$TC_ENGINE_DIR/tt.sqlite" "$1" 2>/dev/null }
# the desk steps of one inbox row, in order, by its source id
steps() { sql "SELECT group_concat(json_extract(detail, '\$.step'), ' ') FROM (SELECT detail FROM events WHERE kind='desk' AND json_extract(detail, '\$.row') = (SELECT id FROM inbox WHERE source_id='$1') ORDER BY seq)" }
paused() { [[ "$(sql "SELECT value FROM desk_state WHERE key='paused'")" == 1 ]] }
at_shell() { [[ "$(tt display -p -t '=tt:claude' '#{pane_current_command}')" == zsh ]] }
# a crashed engine's window goes too: the log says how it ended
engine_done() { ! tt list-windows -t "=tt-bg:" -F '#{window_name}' 2>/dev/null | grep -qx engine && grep -qx 'engine exited rc=0' "$TC_ENGINE_DIR/tt.log" }
tap() { print -r -- "{\"custom_id\":\"$1\",\"message_id\":\"9\",\"author_id\":\"1\"}" | "$CTL" engine inbox-add --project tt --source button --source-id "$2" }
say() { print -r -- "{\"text\":\"$1\",\"message_id\":\"$2\",\"author_id\":\"1\",\"reply_card\":null}" | "$CTL" engine inbox-add --project tt --source user --source-id "$2" }

out="$(say 'lead plan the policies spec' 1000000001)"
check "inbox-add with no engine: added, engine not running" test "$out" = $'added\nengine not running'
say status 1000000002 >/dev/null
say pause 1000000003 >/dev/null
check "engine start: a desk row is work"   "$CTL" engine start
check "a command word gets a Confirm card" wait_for 30 has_card confirm
tap "$(card confirm 0)" 2000000001 >/dev/null
check "its tap acts: dispatch is paused"   wait_for 30 paused
# the engine stays up with nothing left: once the free text is handled, `engine stop` ends it
handled() { [[ "$(sql "SELECT state FROM inbox WHERE source_id='1000000001'")" == done ]] }
check "the free text is handled" wait_for 30 handled
"$CTL" engine stop >/dev/null
check "engine stop ends it" wait_for 60 engine_done
check "status was answered at once"        test "$(steps 1000000002)" = "message action"
check "the status reply is the first card" test "$(cards | head -1)" = "reply|0 specs"
check "free text: only its message event"  test "$(steps 1000000001)" = message
check "free text: its row was handled"     test "$(sql "SELECT state FROM inbox WHERE source_id='1000000001'")" = done
check "free text: no card beside the command words' three" test "$(cards | wc -l | tr -d ' ')" = 3
check "free text: no lead ask, no reading" test "$(sql "SELECT (SELECT COUNT(*) FROM lead_asks), (SELECT COUNT(*) FROM desk_reads)")" = "0|0"
check "no on-demand lead and no model call" test ! -e "$TT_DIR/fake-lead.ran" -a ! -e "$TT_DIR/fake-model.ran"
check "window claude is at its shell"      at_shell
check "leak check: no tt database in the real engine dir" test ! -e "$HOME/.local/state/agent-board/engine/tt.sqlite"
check "replay matches the live tables"     env TC_PROJECT=tt "$CTL" engine rebuild --check --project tt

# real state, read-only: a VACUUM INTO copy of the live engine database. The desk's status text accounts for each spec in
# it: every spec not done has its own line, at most 5 done ones do, and "… and N more done" counts the rest.
REAL="$HOME/.local/state/agent-board/engine/agent-board.sqlite"
if [[ -f "$REAL" ]]; then
  res="$(node -e '
const {DatabaseSync}=require("node:sqlite"); const [src, dst, lib, paths] = process.argv.slice(1);
new DatabaseSync(src, {readOnly: true}).exec(`VACUUM INTO '"'"'${dst}'"'"'`);
const db = new DatabaseSync(dst); const specs = db.prepare("SELECT id, state FROM specs").all();
for (const t of ["desk_cards","desk_reads","desk_state","lead_asks"]) db.exec(`CREATE TABLE IF NOT EXISTS ${t}(id TEXT, key TEXT, value TEXT, state TEXT, ask TEXT, created_at REAL)`);
const lines = require(lib).statusText(db).split("\n"); const {specSlug} = require(paths);
const head = new RegExp(`^(paused · )?${specs.length} specs?$`).test(lines[0]);
const rest = lines.slice(1).filter((l) => !/^(running: |next: |on-demand lead: )/.test(l));
const more = Number((rest.map((l) => /^… and (\d+) more done$/.exec(l)).find(Boolean) || [0, 0])[1]);
const left = rest.filter((l) => !/^… and \d+ more done$/.test(l));
const take = (s) => { const i = left.findIndex((l) => l.startsWith(`${specSlug(s.id)}  ${s.state}  `)); if (i >= 0) left.splice(i, 1); return i >= 0; };
const open = specs.filter((s) => s.state !== "done"); const done = specs.filter((s) => s.state === "done");
const o = open.filter(take).length; const d = done.filter(take).length;
const ok = head && o === open.length && d <= 5 && d + more === done.length && left.length === 0;
console.log(`${specs.length} specs: ${ok ? "ok" : `header ${head}, open ${o}/${open.length}, done ${d}+${more}/${done.length}, stray lines ${left.length}`}`);
' "$REAL" "$TT_DIR/real-copy.sqlite" "$TT_REPO/engine/lib/desk/actions.js" "$TT_REPO/engine/lib/engine/paths.js" 2>/dev/null)"
  check "real engine db: status lists or counts each spec ($res)" test "${res#*: }" = ok
else
  print "SKIP real engine db: $REAL not found"
fi
tt_done
