source "${0:A:h}/lib.zsh"
# long: about 7 minutes; all.zsh starts it first where it has no timings (CI)
# Idea threads end to end (spec 2026-12-22-s3b-threads): the real engine with its watchdog and thread loop, the real
# bridge on the fake Discord client, the board's feed pass, real tmux windows on a scratch server, and scripted sessions
# (fixtures/fake_thinker.zsh) for the thinkers, the lead and their helpers. No network, no Claude, no live state.
unset -m 'ANTHROPIC_*'
unset ENGINE_JOB ENGINE_PROJECT ENGINE_DIR ENGINE_WORKTREE TC_AGENT_DRYRUN AGENT_BOARD_THINKER TC_THREAD TC_CONTEXT
zmodload zsh/datetime
P="tte2e$$"
FIX="${0:A:h}/fixtures"
STARTED=$EPOCHSECONDS
export TC_TMUX="$TT_BIN"
# No pane may find a real `claude`: a watchdog restart of the scripted lead would start one. Every PATH entry that holds
# one is dropped (node, python3, jq and git may live there too: linked back), and each launch seam names the scripted
# session, so nothing falls through to the install's own launchers.
BINS="$(mktemp -d "${TMPDIR:-/tmp}/tte2e-bin.XXXXXX")"; BINS="${BINS:A}"
for tool in node python3 jq git; do ln -s "${commands[$tool]:A}" "$BINS/$tool"; done
ln -s "${commands[zsh]}" "$BINS/claude"
ln -s "$TT_BIN" "$BINS/tmux"   # the engine calls tmux by name; its folder may be one of those dropped
keep=(); for d in $path; do [[ -x "$d/claude" ]] || keep+=("$d"); done
path=("$BINS" $keep); rehash
export E2E_CLAUDE="$BINS/claude" E2E_FAKE="$FIX/fake_thinker.zsh"
export TC_THINKER_CMD="${(q)E2E_CLAUDE} -f ${(q)E2E_FAKE} thinker" TC_LEAD_CMD="${(q)E2E_CLAUDE} -f ${(q)E2E_FAKE} lead"
export TC_AGENT_CMD="false"
tt_setup claude
ENGINE_PID=; BRIDGE_PID=
cleanup() {
  local rc=$? p
  [[ -n "$E2E_KEEP" ]] && { print "kept: $TT_DIR (socket $TT_SOCK_NAME)"; }
  for p in $ENGINE_PID $BRIDGE_PID; do kill $p 2>/dev/null; done
  # wait for both: one still writing would make the temp dir again after it was removed
  for p in $ENGINE_PID $BRIDGE_PID; do tt_wait 10 gone_pid $p; done
  [[ -n "$E2E_KEEP" ]] || { tt_teardown; rm -rf "$BINS" }
}
trap cleanup EXIT
trap 'exit 130' INT TERM

REAL_HOME="$HOME"
export HOME="$TT_DIR/home"; mkdir -p "$HOME" "$TC_STATE/fake" "$TC_STATE/bridge-cmd"
export GIT_CONFIG_GLOBAL="$TT_DIR/gitconfig" GIT_CONFIG_SYSTEM=/dev/null
print -r -- $'[user]\n\tname = T\n\temail = t@example.invalid\n[init]\n\tdefaultBranch = main' > "$GIT_CONFIG_GLOBAL"
export E2E_REPO="$TT_REPO" E2E_PROJECT="$P" E2E_GIT="$TT_DIR/repo"
export TC_DESK=1 TC_DESK_LINGER_S=5 TC_PROJECT="$P" TC_SESSION="$P" TC_NOTIFY=0 TC_IMPROVE_TICK=0
for v in HOME GIT_CONFIG_GLOBAL GIT_CONFIG_SYSTEM E2E_REPO E2E_PROJECT E2E_GIT E2E_CLAUDE E2E_FAKE TC_TMUX TC_DESK TC_THINKER_CMD TC_LEAD_CMD TC_AGENT_CMD PATH; do
  tt set-environment -g $v "${(P)v}"
done

# ---- the scratch project ----
G="$E2E_GIT"
mkdir -p "$G/docs/superpowers" && cd "$G" || { print -u2 "no scratch repo"; exit 1 }
git init -q
print -r -- $'.superpowers/\n.claude/' > .gitignore
print -r -- '{"test":"true"}' > docs/superpowers/engine.json
print -r -- '{"watchdog":{"tick_s":1,"t_deliver_s":5,"t_summary_s":20,"t_start_s":30,"t_lead_gone_s":900,"t_plan_s":900}}' > docs/superpowers/run-caps.json
git add -A && git commit -qm init

# The engine as `engine start --backend fake` runs it, with two changes: the watchdog is on (a fake backend has none, and
# without it there is no pane snapshot and so no thread loop), and a scripted implement job commits its task's file.
# E2E_AGE_S sets the engine's clock back that many seconds (the aged state).
cat > "$TT_DIR/engine_run.js" <<'JS'
const fs = require('node:fs'); const path = require('node:path'); const cp = require('node:child_process');
const L = `${process.env.E2E_REPO}/engine/lib/engine`;
const core = require(`${L}/core`); const fake = require(`${L}/backend/fake`);
const age = Number(process.env.E2E_AGE_S || 0);
const start = core.start;
core.start = (o) => start({ ...o, watchdog: true, ...(age ? { now: () => Date.now() / 1000 - age } : {}) });
const mk = fake.createBackend;
fake.createBackend = (opts) => {
  const b = mk(opts); const jobs = new Map(); const st = b.start; const poll = b.poll;
  b.start = async (job) => { if (job.kind === 'implement') jobs.set(job.id, job); return st(job); };
  b.poll = () => poll().map((ev) => {
    const job = ev.type === 'report' && jobs.get(ev.handle.job);
    if (job) {
      jobs.delete(job.id);
      const git = (...a) => cp.execFileSync('git', a, { cwd: job.worktree });
      fs.writeFileSync(path.join(job.worktree, `f${job.task}.txt`), `task ${job.task}\n`);
      git('add', '-A'); git('commit', '-qm', `feat: task ${job.task}`);
    }
    return ev;
  });
  return b;
};
require(`${L}/cli`).main(process.argv.slice(2)).then((rc) => { process.exitCode = rc; });
JS
python3 - "$TT_DIR/script.json" <<'PY'
import json, sys
report = lambda o: "notes\n\n```json:status\n" + json.dumps(o) + "\n```\n"
def worker(text): return [{"status": "busy", "at": 0.2}, {"report": text, "at": 0.4}, {"status": "ready", "at": 0.6}, {"tokens": 100}]
done = report({"status": "done", "commits": ["abc1234"], "concerns": []})
ok = report({"verdict": "pass", "findings": []})
s = {"final_review": worker(ok)}
for i in (1, 2):
    s["implement%d" % i] = worker(done); s["review%d" % i] = worker(ok)
json.dump(s, open(sys.argv[1], "w"))
PY

# ---- the sessions ----
tt new-session -d -s "$P" -n claude -c "$G" -x 200 -y 50 "exec ${(q)E2E_CLAUDE} -f ${(q)E2E_FAKE} lead"

engine_up()   { grep -q "$1" "$TT_DIR/engine.log" 2>/dev/null }
engine_start() {   # engine_start [age in seconds]
  ( cd "$G" && E2E_AGE_S="${1:-}" exec node "$TT_DIR/engine_run.js" start --here --backend fake --script "$TT_DIR/script.json" --project "$P" ) >> "$TT_DIR/engine.log" 2>&1 &
  ENGINE_PID=$!
}
gone_pid()    { ! kill -0 $1 2>/dev/null }
rebuild_clean() { ( cd "$G" && "$TT_REPO/bin/tmux-ctl" engine rebuild --check >"$TT_DIR/rebuild.out" 2>&1 ) || { cat "$TT_DIR/rebuild.out"; return 1 } }
# The engine goes down as with a crash or a Mac shutting down. (`engine stop` would not do: it waits while a thread is open.)
engine_down() { kill $ENGINE_PID 2>/dev/null; tt_wait 30 gone_pid $ENGINE_PID }
node "$FIX/threads_bridge.js" "$P" >> "$TT_DIR/bridge.log" 2>&1 &
BRIDGE_PID=$!

# ---- what the test reads and writes ----
CMD_N=0
cmd() {   # cmd <json>: one command for the bridge process, waited for
  (( CMD_N++ )); local f="$TC_STATE/bridge-cmd/${(l:5::0:)CMD_N}.json"
  print -r -- "$1" > "$f.tmp" && mv "$f.tmp" "$f"
  tt_wait 20 test -e "$f.done" || print -u2 "bridge command not run: $1"
}
say()  { cmd "$(python3 -c 'import json,sys; print(json.dumps({"do":"msg","chan":sys.argv[1],"text":sys.argv[2],"files":sys.argv[3:]}))' "$@")" }
tap()  { cmd "$(python3 -c 'import json,sys; print(json.dumps({"do":"tap","chan":sys.argv[1],"label":sys.argv[2]}))' "$@")" }
# calls <chan> <regex> -> how many sends and edits in that channel match (chan: home, a thread key, or `any`)
calls() { python3 -c 'import json,re,sys
n=0
try:
    for l in open(sys.argv[1]):
        c=json.loads(l)
        if sys.argv[2] in ("any",c["chan"]) and re.search(sys.argv[3], c["text"]): n+=1
except FileNotFoundError: pass
print(n)' "$TC_STATE/calls.jsonl" "$1" "$2" }
said()     { (( $(calls "$1" "$2") >= ${3:-1} )) }
has_btn()  { python3 -c 'import json,sys
sys.exit(0 if any(json.loads(l)["chan"]==sys.argv[2] and sys.argv[3] in json.loads(l)["buttons"] for l in open(sys.argv[1])) else 1)' "$TC_STATE/calls.jsonl" "$1" "$2" 2>/dev/null }
sql() { node -e 'const {DatabaseSync}=require("node:sqlite"); const d=new DatabaseSync(process.argv[1],{readOnly:true}); console.log(d.prepare(process.argv[2]).all().map((r)=>Object.values(r).join("|")).join("\n"))' "$TC_ENGINE_DIR/$P.sqlite" "$1" 2>/dev/null }
state()    { sql "SELECT state FROM threads WHERE key='idea:$1'" }
is_state() { [[ "$(state $1)" == "$2" ]] }
delivered() { [[ "$(sql "SELECT COUNT(*) FROM thread_messages WHERE key='idea:$1' AND state != 'delivered'")" == 0 ]] }
got()      { grep -q -- "$2" "$TC_STATE/fake/$1.got" 2>/dev/null }
lines()    { cat "$TC_STATE/fake/$1.lines" 2>/dev/null }
folder()   { print -r -- "$TC_STATE/threads/$P/$1" }
windows()  { tt list-windows -t "=$P" -F '#{window_name}' }
has_win()  { windows | grep -qxF -- "$1" }
no_win()   { ! has_win "$1" }
note()     { print -r -- "# ${(l:4:)$(( EPOCHSECONDS - STARTED ))}s $1" }
open_thread() {   # open_thread <slug> <idea>: `think` in the home channel, until its session is active
  say home "think $2"; tt_wait 40 is_state "$1" active
}
park_thread() { say "idea:$1" park; tt_wait 40 is_state "$1" parked }
not() { ! "$@" }
fakepid()  { cat "$TC_STATE/fake/$1.pid" 2>/dev/null }
# The pane snapshot's file keeps each pane's {state, since, window, role, name} and is rewritten by every snapshot.
snap_ts()  { python3 -c 'import os,sys; print(os.stat(sys.argv[1]).st_mtime_ns)' "$TC_STATE/panes-$P.json" 2>/dev/null }
snaps() {   # snaps <n>: until the watchdog has taken n more pane snapshots (the thread loop runs once on each)
  local n=$1 last="$(snap_ts)"
  while (( n > 0 )); do tt_wait 20 snap_moved "$last" || return 1; last="$(snap_ts)"; (( n-- )); done
}
snap_moved() { [[ "$(snap_ts)" != "$1" ]] }
# the pane of a thread's thinker in the newest snapshot
thinker_pane() { python3 -c 'import json,sys
print(next((k for k,p in json.load(open(sys.argv[1])).items() if p["role"]=="thinker" and p["window"]=="idea-"+sys.argv[2]), ""))' "$TC_STATE/panes-$P.json" "$1" 2>/dev/null }
shows()     { [[ -n "$(thinker_pane $1)" ]] }
pane_state() { python3 -c 'import json,sys
print(json.load(open(sys.argv[1])).get(sys.argv[2], {}).get("state", "gone"))' "$TC_STATE/panes-$P.json" "$1" 2>/dev/null }
pane_is_state() { [[ "$(pane_state $1)" == "$2" ]] }
# limit_hold is not kept in that file: one snapshot of the test's own, as the engine takes it
limit_hold() { python3 "$TT_REPO/board/panes.py" --project "$P" --json 2>/dev/null | python3 -c 'import json,sys; sys.exit(0 if json.load(sys.stdin)["limit_hold"] else 1)' }
count_got() { grep -c -- "$2" "$TC_STATE/fake/$1.got" 2>/dev/null || true }

# ======== aged state: a database and thread folders of two days ago ========
AGE=$(( 2 * 86400 ))
engine_start $AGE
check "aged: an engine whose clock is two days back"  tt_wait 30 engine_up 'engine started'
check "aged: a first thread opens"                    open_thread oldpark oldpark
check "aged: and is parked with its summary"          park_thread oldpark
check "aged: a second one is active"                  open_thread oldlive oldlive
engine_down
tt kill-window -t "=${P}:idea-oldlive"   # the Mac went down with this thread's session
two_days="$(strftime '%Y%m%d%H%M' $(( EPOCHSECONDS - AGE )))"
find "$TC_STATE/threads" -exec touch -t "$two_days" {} +
check "aged: the database is two days old"            test "$(sql "SELECT COUNT(*) FROM events WHERE ts < $(( EPOCHSECONDS - AGE + 3600 ))")" -gt 5
: > "$TT_DIR/engine.log"
engine_start
check "aged: the engine starts on it"                 tt_wait 30 engine_up 'engine started'
check "aged: the thread whose pane is gone crashed"   tt_wait 40 said idea:oldlive 'ended unexpectedly'
check "aged: and is parked"                           is_state oldlive parked
say idea:oldpark "are you still there"
check "aged: a reply reopens the first one"           tt_wait 40 is_state oldpark active
check "aged: with the reply"                          tt_wait 30 got oldpark 'are you still there'
check "aged: and the two-day-old summary in the brief" grep -qF -- "- Summary: $(folder oldpark)/summary.md" "$(folder oldpark)/brief.md"
check "aged: the reopened thread is parked again"     park_thread oldpark

# ======== the story ========
check "story: think opens a thread with a session"    open_thread demo "demo"
check "story: the home channel says which"            said home 'Opened the thread "demo"'
check "story: the session got its brief"              grep -q '^Brief: ' "$TC_STATE/fake/demo.brief."*(N)
say idea:demo "please ask me something"
check "story: the thinker's question is in the thread" tt_wait 30 said idea:demo 'which colour'
say idea:demo "this colour, see the picture" shot.png
check "story: the reply is delivered"                 tt_wait 30 got demo 'this colour'
image_stored() { local f=("$(folder demo)"/files/*shot.png(N)); (( $#f == 1 )) && [[ -s $f[1] ]] }
check "story: the image lies in the thread's files"   image_stored
check "story: the session was given its path"         got demo "^file: $(folder demo)/files/.*shot.png"
say idea:demo park
check "story: park ends the session"                  tt_wait 40 is_state demo parked
check "story: the thread says parked"                 tt_wait 10 said idea:demo 'parked; reply to reopen'
check "story: the summary was written"                grep -qx 'Thread: idea:demo' "$(folder demo)/summary.md"
say idea:demo "one more thought"
check "story: a plain reply reopens"                  tt_wait 40 is_state demo active
check "story: and is delivered"                       tt_wait 30 got demo 'one more thought'
check "story: the new brief names the summary"        grep -qF -- "- Summary: $(folder demo)/summary.md" "$(folder demo)/brief.md"
say idea:demo "now queue the spec"
check "story: the spec is queued from the thread"     tt_wait 40 said idea:demo 'Spec queued'
check "story: and the thread is parked"               tt_wait 40 is_state demo parked
SPEC="docs/superpowers/specs/2026-01-01-demo-design.md"
WT="$G/.claude/worktrees/demo"
plan_asked() { grep -qF "[Engine] plan wanted: $SPEC" "$TC_ENGINE_DIR/$P.lead.jsonl" 2>/dev/null }
check "story: the lead is asked for the plan"         tt_wait 30 plan_asked
check "story: the thread says the lead writes it"     tt_wait 20 said idea:demo 'The lead is writing the plan'

# the scripted lead: a two-task plan in the spec's worktree, committed, then plan-ready
hand_back_plan() (
  cd "$WT" && mkdir -p docs/superpowers/plans || return 1
  local plan=docs/superpowers/plans/2026-01-01-demo.md
  local manifest="{\"spec\":\"$SPEC\",\"base\":\"$(git rev-parse HEAD)\",\"writes\":[{\"path\":\"f1.txt\",\"mode\":\"create\"},{\"path\":\"f2.txt\",\"mode\":\"create\"}]}"
  print -r -- $'# Plan\n\n**Spec:** '"$SPEC"$'\n\n```json:manifest\n'"$manifest"$'\n```\n\n### Task 1: T1\n\n### Task 2: T2\n' > $plan
  python3 -c 'import json,sys
meta=lambda i: "Do T%d.\n\n```json:metadata\n%s\n```" % (i, json.dumps({"verifyCommand":"true","modelTier":"standard","files":["f%d.txt"%i]}))
json.dump({"tasks":[{"subject":"T%d"%i,"description":meta(i)} for i in (1,2)]}, open(sys.argv[1],"w"))' $plan.tasks.json
  git add $plan $plan.tasks.json && git commit -qm "docs(plan): demo" && "$TT_REPO/bin/tmux-ctl" engine plan-ready "$SPEC"
)
check "story: plan-ready takes the plan"              hand_back_plan
check "story: the thread says the run started"        tt_wait 40 said idea:demo 'Started, 2 tasks'
spec_state() { sql "SELECT state FROM specs WHERE id='$SPEC'" }
spec_done()  { [[ "$(spec_state)" == done ]] }
check "story: a budget card appears in the thread"    tt_wait 60 has_btn idea:demo '+50%'
# one attempt is the whole budget, so later steps raise a card again: each is tapped in the thread until the spec ends
for i in {1..8}; do
  spec_done && break
  tap idea:demo '+50%' 2>/dev/null
  tt_wait 15 spec_done || true
done
check "story: the spec is done"                       spec_done
check "story: its outcome is a merge"                 test "${$(sql "SELECT outcome FROM specs WHERE id='$SPEC'")%% *}" = merged
check "story: the tasks' files are on main"           test -f "$G/f1.txt" -a -f "$G/f2.txt"
check "story: the thread has the merged line"         tt_wait 30 said idea:demo 'merged'

# Posts of the spec in the home channel: the pinned board and the queue report are the only ones allowed
spec_posts() {   # spec_posts <chan>: the posts there that speak of the spec
  python3 -c 'import json,re,sys
bad=[]
for l in open(sys.argv[1]):
    c=json.loads(l); t=c["text"]
    if c["chan"]!=sys.argv[2] or t.startswith(("Needs you","Nothing needs you","# Queue report","Queue report")): continue
    if re.search(r"2026-01-01-demo|budget reached|implement[12]|review[12]|Spec queued|Started, \d+ task|writing the plan|merged", t): bad.append(t.split("\n")[0][:160])
print("\n".join(bad))' "$TC_STATE/calls.jsonl" "$1" }
no_home_leak() { local x="$(spec_posts home)"; [[ -z "$x" ]] || { print -r -- "$x"; return 1 } }
check "story: that pattern does find the spec's posts, in its thread" test -n "$(spec_posts idea:demo)"
check "story: no post of the spec in the home channel" no_home_leak
check "story: the thread was opened in Discord with its ids listed" grep -q '"idea:demo"' "$TC_STATE/discord/$P/idea-threads.json"
check "story: the thinker ran under this project's name (FEEDKEY)" said idea:demo 'which colour'
note "story done"

# ======== a fourth think ========
check "slots: three threads open"                     open_thread alpha alpha
check "slots: and the second"                         open_thread beta beta
check "slots: and the third"                          open_thread gamma gamma
two_snaps() {   # the new thinker pane is a thinker of its thread within two snapshots of its window
  tt_wait 30 has_win idea-delta || return 1
  local n=0 last="$(snap_ts)"
  while (( n <= 2 )); do shows delta && return 0; tt_wait 20 snap_moved "$last" || return 1; last="$(snap_ts)"; (( n++ )); done
  return 1
}
say home "think delta"
check "slots: a fourth think asks which to park"      tt_wait 30 said home 'Which one should park'
check "slots: it does not open before the answer"     not is_state delta active
tap home alpha
check "slots: the snapshot names the new thinker within two snapshots" two_snaps
check "slots: after the answer the fourth opens"      tt_wait 40 is_state delta active
check "slots: and the chosen one parked"              is_state alpha parked

# ======== two threads with a helper each, and a lead with its own ========
say idea:beta "start a helper"
say idea:gamma "start a helper"
check "helpers: beta has its helper"                  tt_wait 30 has_win "✦ beta-recon"
check "helpers: gamma has its helper"                 tt_wait 30 has_win "✦ gamma-recon"
LEAD_HELPER="$(tt new-window -d -P -F '#{pane_id}' -t "=${P}:" -n "✦ lead-recon" "exec ${(q)E2E_CLAUDE} -f ${(q)E2E_FAKE} helper lead-recon")"
mkdir -p "$HOME/.claude/teams/lead"
print -r -- "{\"leadSessionId\":\"fake-lead-$(fakepid lead)\",\"members\":[{\"name\":\"lead-recon\",\"tmuxPaneId\":\"$LEAD_HELPER\"}]}" > "$HOME/.claude/teams/lead/config.json"
check "helpers: the lead has one too"                 tt_wait 20 test -s "$TC_STATE/fake/lead-recon.pid"
opt() { tt show-options -wqv -t "$1" @tc_thread }
tagged() { [[ "$(opt "✦ $1-recon")" == "idea:$1" ]] }
window_id() { tt list-windows -t "=${P}" -F '#{window_name}|#{window_id}' | awk -F'|' -v n="$1" '$1==n{print $2}' }
tag_of() { [[ "$(opt "$(window_id "✦ $1-recon")")" == "$2" ]] }
check "helpers: beta's window carries its thread"     tt_wait 20 tag_of beta idea:beta
check "helpers: gamma's window carries its thread"    tt_wait 20 tag_of gamma idea:gamma
check "helpers: the lead's carries none"              tag_of lead ""
say idea:beta "for beta only"
say idea:gamma "for gamma only"
say idea:delta "for delta only"
check "routing: beta's line reaches beta"             tt_wait 30 got beta 'for beta only'
check "routing: gamma's line reaches gamma"           tt_wait 30 got gamma 'for gamma only'
check "routing: delta's line reaches delta"           tt_wait 30 got delta 'for delta only'
only_own() { local x y; for x in beta gamma delta; do for y in beta gamma delta; do [[ $x == $y ]] && continue; got $x "for $y only" && return 1; done; done; return 0 }
no_desk_lines() { local x; for x in lead lead-recon beta-recon gamma-recon; do grep -q '^\[Desk\]' "$TC_STATE/fake/$x.lines" 2>/dev/null && return 1; done; return 0 }
check "routing: no thinker got another's line"        only_own
check "routing: the lead and the helpers got none"    no_desk_lines
check "helpers: parking beta ends beta's session"     park_thread beta
check "helpers: and beta's helper"                    tt_wait 30 no_win "✦ beta-recon"
check "helpers: gamma's helper stays"                 has_win "✦ gamma-recon"
check "helpers: the lead's helper stays"              has_win "✦ lead-recon"

# ======== Discord: the same message twice, delete, archive, restart ========
ID="$(python3 -c 'import time; print((int(time.time()*1000) - 1420070400000) << 22)')"
cmd "{\"do\":\"msg\",\"chan\":\"idea:delta\",\"text\":\"said once\",\"id\":\"$ID\"}"
check "failure/same message twice: the first copy arrives" tt_wait 30 got delta 'said once'
cmd "{\"do\":\"msg\",\"chan\":\"idea:delta\",\"text\":\"said once\",\"id\":\"$ID\"}"
say idea:delta "after the repeat"
check "failure/same message twice: a later one arrives" tt_wait 30 got delta 'after the repeat'
check "failure/same message twice: one delivery"      test "$(count_got delta '^text: said once')" = 1

cmd '{"do":"delete","key":"idea:gamma"}'
check "failure/thread deleted: the home channel gets one line" tt_wait 30 said home 'thread "gamma" was deleted'
check "failure/thread deleted: the record is kept as parked" tt_wait 60 is_state gamma parked
check "failure/thread deleted: the thinker was asked for a summary" grep -q '^\[Desk\] park: write your summary' "$TC_STATE/fake/gamma.lines"
check "failure/thread deleted: the summary was written" test -s "$(folder gamma)/summary.md"
check "failure/thread deleted: its session is closed"  tt_wait 30 no_win idea-gamma
check "failure/thread deleted: one home line only"     test "$(calls home 'thread "gamma" was deleted')" = 1

cmd '{"do":"archive","key":"idea:delta"}'
say idea:delta "after the archive"
check "failure/archived: a reply still works"          tt_wait 30 got delta 'after the archive'
say idea:delta "please ask me something"
check "failure/archived: and the thinker's post lands" tt_wait 30 said idea:delta 'which colour'

cmd '{"do":"restart","missed":[{"chan":"idea:delta","text":"written while the bridge was down"}]}'
check "failure/bridge restart: the missed message is fetched and delivered" tt_wait 40 got delta 'written while the bridge was down'
say idea:delta "after the restart"
check "failure/bridge restart: the thread ids survive" tt_wait 30 got delta 'after the restart'

# ======== a permission dialog is open ========
DPANE="$(thinker_pane delta)"
print -r -- dialog > "$TC_STATE/fake/delta.cmd"
check "failure/dialog: the snapshot sees it"           tt_wait 20 pane_is_state "$DPANE" permission
say idea:delta "while you are asked"
check "failure/dialog: the loop had its turns"         snaps 4
check "failure/dialog: the message waits"              not got delta 'while you are asked'
check "failure/dialog: nothing was typed into the dialog" test ! -s "$TC_STATE/fake/delta.dialog-keys"
print -r -- clear > "$TC_STATE/fake/delta.cmd"
check "failure/dialog: it is delivered once the dialog is gone" tt_wait 40 got delta 'while you are asked'

# ======== the engine is stopped, then started ========
crashes() { calls any 'ended unexpectedly' }
before=$(crashes)
engine_down
say idea:delta "are you there while stopped"
check "engine stopped: the thread says the message waits" tt_wait 30 said idea:delta 'engine is stopped'
say idea:delta "second while stopped"
inbox_has() { [[ "$(sql "SELECT COUNT(*) FROM inbox WHERE payload LIKE '%$1%'")" -ge 1 ]] }
check "engine stopped: the second is taken"            tt_wait 20 inbox_has 'second while stopped'
: > "$TT_DIR/engine.log"
engine_start
check "engine stopped: the engine starts"              tt_wait 30 engine_up 'engine started'
check "engine stopped: the first message is delivered"  tt_wait 40 got delta 'are you there while stopped'
check "engine stopped: and the second"                  tt_wait 30 got delta 'second while stopped'
check "engine stopped: the waiting line was said once" test "$(calls idea:delta 'engine is stopped')" = 1
check "failure/engine restart: the live thinker is matched, no crash" test "$(crashes)" = "$before"
check "failure/engine restart: the thread is still active" is_state delta active

# ======== a thinker killed by PID ========
say idea:oldpark "back again"
check "crash: a parked thread with a summary reopens"  tt_wait 40 is_state oldpark active
say idea:oldpark "please ask me something"
check "crash: it has a log entry of its own"           tt_wait 30 said idea:oldpark 'which colour'
kill "$(fakepid oldpark)"
check "crash: the thread gets the crash line"          tt_wait 40 said idea:oldpark 'ended unexpectedly'
check "crash: and is parked"                           is_state oldpark parked
say idea:oldpark "after the crash"
check "crash: a reply starts a new session"            tt_wait 40 got oldpark 'after the crash'
check "crash: its brief names the summary"             grep -qF -- "- Summary: $(folder oldpark)/summary.md" "$(folder oldpark)/brief.md"
check "crash: and the log since it"                    grep -qE -- "- Log: $(folder oldpark)/log.md, the entries from [0-9T:-]+Z on" "$(folder oldpark)/brief.md"

# ======== the thinker asks for a fresh session: `engine thread refresh` from the real CLI ========
OLD=$(fakepid oldpark)
say idea:oldpark "refresh yourself"
check "refresh: the thread says fresh session"         tt_wait 40 said idea:oldpark 'Fresh session, same thread'
check "refresh: a new session is active"               tt_wait 40 is_state oldpark active
check "refresh: with a new pid"                        test "$(fakepid oldpark)" != "$OLD"

# ======== a thinker at its usage limit ========
# The reset on the fake's limit line is what `.cmd` says. A real line names a time still ahead when it appears, so both
# cases do: the first stays ahead for the whole case, the second is reached while the test waits, with the line left on
# the screen as a real Claude leaves it.
limit_at() {   # limit_at <thread> <seconds ahead>: the line shows a reset that far ahead (to the minute)
  local at="$(export TZ=America/New_York; strftime '%-I:%M%p' $(( (EPOCHSECONDS + $2) / 60 * 60 )))"
  print -r -- "limit ${at:l}" > "$TC_STATE/fake/$1.cmd"
}
PAUSED='Paused: usage limit until [0-9]{1,2}:[0-9]{2}.*I.ll pick this up after the reset'
paused_posts() { calls "idea:$1" "$PAUSED" }
on_screen()    { tt capture-pane -p -t "$(thinker_pane $1)" | grep -q "hit your session limit" }
typed_count()  { grep -c . "$TC_STATE/fake/$1.lines" 2>/dev/null || true }

# a reset minutes ahead: the hold stays, nothing is typed, the thread is told once
limit_at delta 300
check "usage limit, reset ahead: the snapshot holds"       tt_wait 20 limit_hold
TYPED=$(typed_count delta)
say idea:delta "while the limit lasts"
check "usage limit, reset ahead: the thread is told"       tt_wait 30 said idea:delta "$PAUSED"
check "usage limit, reset ahead: the loop had its turns"   snaps 6
check "usage limit, reset ahead: it still holds"           limit_hold
check "usage limit, reset ahead: the message waits"        not got delta 'while the limit lasts'
check "usage limit, reset ahead: nothing was typed"        test "$(typed_count delta)" = "$TYPED"
check "usage limit, reset ahead: told once"                test "$(paused_posts delta)" = 1
print -r -- clear > "$TC_STATE/fake/delta.cmd"
check "usage limit, reset ahead: delivered once the line is gone" tt_wait 40 got delta 'while the limit lasts'

# the reset is reached: (1) one line in the thread, then (2) the waiting message, the limit line still on the screen
limit_at oldpark 150
check "usage limit, reset reached: the snapshot holds"     tt_wait 20 limit_hold
say idea:oldpark "after the reset"
check "usage limit, reset reached: 1. the thread is told"  tt_wait 30 said idea:oldpark "$PAUSED"
check "usage limit, reset reached: and the message waits until then" not got oldpark 'after the reset'
check "usage limit, reset reached: 2. the message is delivered after the reset" tt_wait 200 got oldpark 'after the reset'
check "usage limit, reset reached: its row says delivered"  tt_wait 20 delivered oldpark
check "usage limit, reset reached: the limit line was never cleared" on_screen oldpark
check "usage limit, reset reached: the loop had its turns" snaps 4
check "usage limit, reset reached: told once"              test "$(paused_posts oldpark)" = 1

# ======== nothing is left behind ========
engine_down
check "end: engine rebuild --check is clean"           rebuild_clean
kill $BRIDGE_PID 2>/dev/null
check "end: the bridge is gone"                        tt_wait 10 gone_pid $BRIDGE_PID
tt kill-server 2>/dev/null
left() { ps -axo pid=,command= | grep -E "$BINS|$TT_DIR|threads_bridge.js $P" | grep -v -e grep -e test_threads_e2e }
none_left() { [[ -z "$(left)" ]] }
check "end: no process left"                           tt_wait 15 none_left
outside() {   # what this run would have left in the real state; (N): a pattern with no match is empty, not an error
  local ab="$REAL_HOME/.local/state/agent-board"
  print -rl -- $ab/threads/$P(N) $ab/discord/$P(N) $ab/engine/$P.*(N) $ab/panes-$P.json(N) $REAL_HOME/.claude/projects/fake(N)
}
none_outside() { [[ -z "$(outside)" ]] }
check "end: no file of this run outside the temp dir"  none_outside
check "end: the checkout under test gained no worktree" test "$(git -C "$TT_REPO" worktree list | grep -c "$TT_DIR")" = 0
note "done"
tt_done
