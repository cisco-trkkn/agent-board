# One watchdog tick with its default seams on a scratch server: snapshot.read spawns the real `tmux-ctl panes --json`
# and the keys go through the real tmux. A fake Claude TUI in `claude` (the lead) and in `✦ mate` (a teammate).
source "${0:A:h}/lib.zsh"
C="${TC_CTL:-$TT_REPO/bin/tmux-ctl}"
tt_setup claude "✦ mate" shell
export TC_ENGINE_DIR="$TT_DIR/engine"   # the driver's engine db and feed: never the live engine dir
ln -s "${commands[zsh]}" "$TT_DIR/claude"
FAKE="$TT_REPO/tools/tests/fixtures/fake_claude_tui.zsh"
for w in claude "✦ mate"; do
  tt send-keys -t "=tt:$w" -l -- "exec $TT_DIR/claude -f $FAKE m1"
  tt send-keys -t "=tt:$w" Enter
done
rows_ok() { local j; j="$($C panes --json 2>/dev/null)" || return 1; print -r -- "$j" | jq -e '(.panes|length)==2 and all(.panes[]; .state=="prompt")' >/dev/null; }
tt_wait 20 rows_ok
out="$($C panes --json 2>/dev/null)"
snap_has() { print -r -- "$out" | jq -e "$1" >/dev/null }
# the Pane keys of the snapshot contract (docs/superpowers/plans/2026-12-04-s1-engine-owns-panes.md, Global Constraints)
KEYS='["pane","session","window","role","name","session_id","transcript","transcript_exists","state","since","asked","output_tokens","context_tokens","tokens_src","teammates","pid","cwd","procs","mcp_discord"]'
check "two claude rows"                snap_has '.panes|length==2'
check "roles lead, teammate"           snap_has '[.panes[].role]|sort==["lead","teammate"]'
check "both at a prompt"               snap_has 'all(.panes[]; .state=="prompt")'
check "every contract key on each row" snap_has ".panes|length>0 and all(.[]; . as \$p | all(${KEYS}[];. as \$k | \$p|has(\$k)))"

cat > "$TT_DIR/tick.js" <<'JS'
const R = process.argv[2];
const wd = require(R + "/engine/lib/engine/watchdog");
const edb = require(R + "/engine/lib/engine/db");
const caps = require(R + "/engine/lib/engine/watch_caps");
const db = edb.open("tt");
const rule = { n: 4, check: (snap) => [
  ...snap.panes.filter((p) => p.role === "lead").map((p) => ({ subject: p.pane, cond: "probe", kind: "type", target: p.pane, text: "/mcp reconnect plugin:discord:discord" })),
  { subject: "%99", cond: "probe", kind: "type", target: "%99", text: "nothing" }] };
wd.tick({ db, project: "tt", caps: { ...caps.DEFAULTS }, rules: [rule], swap: false }, Date.now() / 1000).then((r) => {
  console.log(JSON.stringify(r));
  for (const e of db.prepare("SELECT detail FROM events WHERE kind=? ORDER BY seq").all("watchdog")) console.log(e.detail);
});
JS
lead="$(tt display -p -t '=tt:claude' '#{pane_id}')"
res="$(node "$TT_DIR/tick.js" "$TT_REPO" 2>"$TT_DIR/tick.err")"
lines=("${(@f)res}")
events() { print -rl -- "${(@)lines[2,-1]}" }
check "tick result: 2 panes, 2 actions" test "$lines[1]" = '{"tick":1,"panes":2,"actions":2}'
lead_ok()     { events | jq -se --arg p "$lead" 'map(select(.pane==$p))|length==1 and .[0].ok==true' >/dev/null }
outside_no()  { events | jq -se 'map(select(.pane=="%99"))|length==1 and .[0].skipped=="%99 is not in this project'\''s snapshot"' >/dev/null }
check "the lead's type event is ok"    lead_ok
check "%99 is refused: not in the snapshot" outside_no
reconnected() { tt capture-pane -p -t "$lead" | grep -q 'Successfully reconnected' }
check "the keys and Enter reached the lead pane" tt_wait 10 reconnected
(( TT_FAILS )) && { print -r -- "driver output:"; print -r -- "$res"; cat "$TT_DIR/tick.err"; }
tt_done
