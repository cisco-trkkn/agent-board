source "${0:A:h}/lib.zsh"
# The engine desk end to end on a scratch tmux server (-f /dev/null), as production runs it: free
# text and two command words written through `engine inbox-add` with no engine running, `engine start`, a board repost for `status`,
# a Confirm tap, and `engine stop`. The free text is the resident lead's: no desk reply, no card, no reading, no
# lead ask, nothing typed into window claude. Then one read-only check against the real engine database.
# Spec 2026-12-01-ab-s0-quick-fixes-design.md.
unset -m 'ANTHROPIC_*'   # before the server starts: its panes inherit nothing that points a stray Claude at an account
tt_setup claude
# the engine takes the caller's git checkout as the project's repo: an empty scratch one, never a live checkout
git init -q "$TT_DIR/repo" && cd "$TT_DIR/repo" || { print -u2 "test_desk_e2e: no scratch repo"; exit 1 }
CTL="$TT_REPO/bin/tmux-ctl"
export TC_DESK=1 TC_ENGINE_DIR="$TT_DIR/engine" TC_DESK_LINGER_S=5
for v in TC_DESK TC_ENGINE_DIR TC_DESK_LINGER_S; do tt set-environment -g $v "${(P)v}"; done   # the server is already up: new windows read these
FEED="$TC_STATE/feed/tt.jsonl"
# the desk is on for a project only when its bridge.json names a home channel: a scratch one
mkdir -p "$TC_STATE/discord/tt" && print -r -- '{"channel":"100000000000000001"}' > "$TC_STATE/discord/tt/bridge.json"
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
# how many board ops in the scratch project's outbox are reposts (what a `status` leaves there)
reposts() { python3 -c 'import glob,json,sys
print(sum(1 for f in glob.glob(sys.argv[1] + "/*.json") for o in [json.load(open(f))] if o.get("op") == "needs_you" and o.get("repost") is True))' "$TC_STATE/discord/tt/outbox" 2>/dev/null }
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
check "status reposted the board"          test "$(reposts)" = 1
check "status posted no card: the pause Confirm is the first" test "${$(cards | head -1)%%|*}" = confirm
check "free text: only its message event"  test "$(steps 1000000001)" = message
check "free text: its row was handled"     test "$(sql "SELECT state FROM inbox WHERE source_id='1000000001'")" = done
check "free text: no card beside the pause word's three" test "$(cards | cut -d'|' -f1 | paste -sd ' ' -)" = "confirm confirm reply"   # the card, its edit on the tap, the reply
check "free text: no lead ask, no reading" test "$(sql "SELECT (SELECT COUNT(*) FROM lead_asks), (SELECT COUNT(*) FROM desk_reads)")" = "0|0"
check "window claude is at its shell"      at_shell
check "leak check: no tt database in the real engine dir" test ! -e "$HOME/.local/state/agent-board/engine/tt.sqlite"
check "replay matches the live tables"     env TC_PROJECT=tt "$CTL" engine rebuild --check --project tt

# real state, read-only: a VACUUM INTO copy of the live engine database. The board `status` reposts accounts for each
# spec in it: a queued spec is a line in Next, a spec at work (or holding the queue) has its line in Doing, and Done counts
# the ended specs that have an end event, showing at most 6.
REAL="$HOME/.local/state/agent-board/engine/agent-board.sqlite"
if [[ -f "$REAL" ]]; then
  res="$(node -e '
const {DatabaseSync}=require("node:sqlite"); const [src, lib] = process.argv.slice(1);
const dbm = require(`${lib}/engine/db`); const paths = require(`${lib}/engine/paths`); const queue = require(`${lib}/engine/queue`);
const board = require(`${lib}/desk/board`); const {textLength} = require(`${lib}/questions/text`);
new DatabaseSync(src, {readOnly: true}).exec(`VACUUM INTO '"'"'${paths.dbPath("real-copy")}'"'"'`);
const db = dbm.open("real-copy"); const specs = db.prepare("SELECT * FROM specs ORDER BY position, created_at").all();
const now = Date.now() / 1000; const data = board.gather(db, now, {config: {}, lead: null, seenAt: 0});
const left = [...data.doing];
const take = (s) => { const i = left.findIndex((l) => l.startsWith(`${paths.specSlug(s.id)}: `)); if (i >= 0) left.splice(i, 1); return i >= 0; };
const open = specs.filter((s) => s.state !== "queued" && s.state !== "done" && (s.state !== "awaiting_you" || queue.graceOf(db, s)));
const o = open.filter(take).length;
const queued = specs.filter((s) => s.state === "queued").map((s, i) => `${i + 1}. ${paths.specSlug(s.id)}`);
const q = queued.filter((l) => data.next.includes(l)).length;
const ended = db.prepare("SELECT COUNT(DISTINCT spec) AS n FROM events WHERE kind IN (\x27spec_done\x27,\x27fail_spec\x27,\x27spec_dropped\x27) AND spec IN (SELECT id FROM specs WHERE state=\x27done\x27) AND ts > 0").get().n;
const fits = textLength(board.render(data, {updated: now}).text) <= 1900;
const ok = o === open.length && q === queued.length && data.done.total === ended && data.done.items.length === Math.min(6, ended) && fits;
console.log(`${specs.length} specs: ${ok ? "ok" : `open ${o}/${open.length}, queued ${q}/${queued.length}, done ${data.done.items.length} of ${data.done.total}/${ended}, fits ${fits}`}`);
' "$REAL" "$TT_REPO/engine/lib" 2>/dev/null)"
  check "real engine db: the board accounts for each spec ($res)" test "${res#*: }" = ok
else
  print "SKIP real engine db: $REAL not found"
fi
tt_done
