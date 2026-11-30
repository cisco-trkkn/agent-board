source "${0:A:h}/lib.zsh"
# The engine desk end to end on a scratch tmux server (-f /dev/null): a `lead <ask>` message written through
# `engine inbox-add` with no engine running, `engine start`, the Confirm tap, an on-demand lead (a stand-in for
# claude-orchestrator) typed into window claude, its question answered by a tap, its note, its close after idle, and the
# engine's own exit. Then one read-only check against the real engine database. Spec 2026-11-25-engine-desk-design.md §7.
unset -m 'ANTHROPIC_*'   # before the server starts: its panes inherit nothing that points a stray Claude at an account
tt_setup claude
# the engine takes the caller's git checkout as the project's repo: an empty scratch one, never a live checkout
git init -q "$TT_DIR/repo" && cd "$TT_DIR/repo" || { print -u2 "test_desk_e2e: no scratch repo"; exit 1 }
CTL="$TT_REPO/bin/tmux-ctl"
export TC_DESK=1 TC_ENGINE_DIR="$TT_DIR/engine" TC_DESK_IDLE_S=2 TC_DESK_NOTE_S=60 TC_DESK_LINGER_S=5 TC_DESK_LEAD_CMD="$TT_DIR/fake-lead"
export TC_DESK_CLAUDE=/usr/bin/false   # no real model call: a message the command matcher missed would be read by `claude -p`
for v in TC_DESK TC_ENGINE_DIR TC_DESK_IDLE_S TC_DESK_NOTE_S TC_DESK_LINGER_S TC_DESK_LEAD_CMD TC_DESK_CLAUDE; do tt set-environment -g $v "${(P)v}"; done   # the server is already up: new windows read these
FEED="$TC_STATE/feed/tt.jsonl"; LEADF="$TC_ENGINE_DIR/tt.lead.jsonl"
# the desk is on for a project only when its bridge.json names a home channel: a scratch one
mkdir -p "$TC_STATE/discord/tt" && print -r -- '{"channel":"100000000000000001"}' > "$TC_STATE/discord/tt/bridge.json"

# The stand-in is a python process, not a shell script: the desk takes a typed pane whose current command is a shell for
# a lead that exited. Its note answers the wrap-up line: the desk counts no note written before that line.
cat > "$TT_DIR/fake-lead" <<FAKE
#!/usr/bin/env python3
# a stand-in on-demand lead: a status record, one question, its answer line, its done --lead, the wrap-up line, the
# note that line asks for, then idle at "the prompt" until /exit
import json, os, re, subprocess, sys, time
ctl, here = "$CTL", "$TT_DIR"
lead = os.environ["TC_DESK_LEAD"]
lead_lines = os.path.join(os.environ["TC_ENGINE_DIR"], "tt.lead.jsonl")
status = os.path.join(os.environ["TC_STATE"], "agent-status", "fake-" + lead + ".json")
os.makedirs(os.path.dirname(status), exist_ok=True)

def rec(state):
    now = int(time.time())
    with open(status + ".tmp", "w") as f:
        json.dump({"session_id": "fake-" + lead, "pane": os.environ["TMUX_PANE"], "server": os.environ["TMUX"].split(",")[-2], "state": state, "since": now, "updatedAt": now}, f)
    os.replace(status + ".tmp", status)

def heard(pattern):
    for _ in range(120):
        try:
            with open(lead_lines) as f:
                for line in f:
                    m = re.search(pattern, json.loads(line)["text"])
                    if m:
                        return m
        except (OSError, ValueError):
            pass  # not written yet, or half a line
        time.sleep(0.5)
    sys.exit("fake lead: no lead line like " + pattern)

def engine(*args):
    subprocess.run([ctl, "engine", *args, "--project", "tt"], check=True)

rec("busy")
with open(os.path.join(here, "fake-lead.argv"), "w") as f:
    print(sys.argv[1], file=f)
engine("ask", "--lead", "one spec or two?", "--option", "one", "--option", "two", "--recommend", "two")
heard(r"^\[Desk\] answer: two")
engine("done", "--lead")
rec("ready")
note = heard(r"^\[Desk\] wrap up: .* to (.+?), run tmux-ctl engine note --file").group(1)
rec("busy")
with open(note, "w") as f:
    print("fake note for " + lead, file=f)
engine("note", "--file", note)
rec("ready")
for line in sys.stdin:
    if line.strip() == "/exit":
        open(os.path.join(here, "fake-lead.exit"), "w").close()
        break
FAKE
chmod +x "$TT_DIR/fake-lead"

wait_for() { local n=$1; shift; for (( i = 0; i < n * 2; i++ )); do "$@" && return 0; sleep 0.5; done; return 1 }
card() { python3 -c 'import json,sys
cs=[json.loads(l)["card"] for l in open(sys.argv[1]) if "\"kind\": \"card\"" in l or "\"kind\":\"card\"" in l]
cs=[c for c in cs if c["type"]==sys.argv[2]]
print(cs[-1]["buttons"][int(sys.argv[3])]["custom_id"] if cs else "")' "$FEED" "$1" "$2" 2>/dev/null }
has_card() { [[ -n "$(card $1 0)" ]] }
sql() { node -e 'const {DatabaseSync}=require("node:sqlite"); const d=new DatabaseSync(process.argv[1],{readOnly:true}); const r=d.prepare(process.argv[2]).get(); console.log(r?Object.values(r).join("|"):"")' "$TC_ENGINE_DIR/tt.sqlite" "$1" 2>/dev/null }
# re-read on every try (wait_for runs it again). Done sooner than NOTE_S after the wrap-up: closed on the note, not for want of it
ask_done() { [[ "$(sql "SELECT state || ' ' || (ended_at - note_asked_at < $TC_DESK_NOTE_S) FROM lead_asks WHERE id='L1'")" == "done 1" ]] }
at_shell() { [[ "$(tt display -p -t '=tt:claude' '#{pane_current_command}')" == zsh ]] }
left_by_exit() { at_shell && [[ -f "$TT_DIR/fake-lead.exit" ]] }   # /exit reached it: a respawned pane is at a shell too
# a crashed engine's window goes too: the log says how it ended
engine_done() { ! tt list-windows -t "=tt-bg:" -F '#{window_name}' 2>/dev/null | grep -qx engine && grep -qx 'engine exited rc=0' "$TC_ENGINE_DIR/tt.log" }
tap() { print -r -- "{\"custom_id\":\"$1\",\"message_id\":\"9\",\"author_id\":\"1\"}" | "$CTL" engine inbox-add --project tt --source button --source-id "$2" }

out="$(print -r -- '{"text":"lead plan the policies spec","message_id":"100001","author_id":"1","reply_card":null}' | "$CTL" engine inbox-add --project tt --source user --source-id 1000000001)"
check "inbox-add with no engine: added, engine not running" test "$out" = $'added\nengine not running'
check "engine start: a desk row is work"   "$CTL" engine start
check "the lead ask gets a Confirm card"   wait_for 30 has_card confirm
tap "$(card confirm 0)" 2000000001 >/dev/null
check "the on-demand lead starts in window claude, typed into its shell" wait_for 30 test -s "$TT_DIR/fake-lead.argv"
check "its argument names its brief"       grep -q '^Read .*/desk/tt/lead-L1.md and follow it\.$' "$TT_DIR/fake-lead.argv"
check "its question is a card with its options" wait_for 30 has_card question
check "the recommended option is green"    test "$(python3 -c 'import json,sys
c=[json.loads(l)["card"] for l in open(sys.argv[1]) if "desk" in l and "\"question\"" in l][-1]; print([b["style"] for b in c["buttons"]])' "$FEED")" = "[2, 3]"
tap "$(card question 1)" 2000000002 >/dev/null
check "the tap reaches the lead as [Desk] answer: two" wait_for 30 grep -qs 'Desk. answer: two' "$LEADF"
check "idle with its note, the ask ends"   wait_for 60 ask_done
check "the note is stored"                 test "$(sql "SELECT note FROM lead_asks WHERE id='L1'")" = "fake note for L1"
check "window claude is back at its shell" wait_for 20 left_by_exit
check "a done card was posted"             wait_for 10 grep -q 'on-demand lead done: plan the policies spec' "$FEED"
check "with nothing left the engine exits" wait_for 60 engine_done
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
