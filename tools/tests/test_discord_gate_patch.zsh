source "${0:A:h}/lib.zsh"
# Task 8: dc_ensure_gate_patch makes the lead's Discord plugin drop messages of idea threads (the keys of
# <DISCORD_STATE_DIR>/idea-threads.json) before the gate acknowledges them. Scratch only: a scratch CLAUDE_CONFIG_DIR
# holding a copy of the installed plugin's server.ts; the installed plugin is read, never written.
TT_NOTMUX=1
tt_setup claude
D="$TT_DIR"; CFG="$D/cfg"; mkdir -p "$CFG"
REAL="${REAL_CLAUDE_DIR:-$HOME/.claude}/plugins/cache/claude-plugins-official/discord/0.0.6/server.ts"
BASE="$CFG/plugins/cache/claude-plugins-official/discord"
ANCHOR='async function gate(msg: Message): Promise<GateResult> {'
source "$TT_REPO/tools/lib/discord-launch.zsh"
patch_run() { CLAUDE_CONFIG_DIR="$CFG" dc_ensure_gate_patch 2>&1 }
not() { ! "$@" }
has() { [[ "$1" == *"$2"* ]] }

# --- versions: 0.0.6 real copy (or a minimal stand-in), 0.0.7 without the anchor, 0.0.8 with it twice
mkdir -p "$BASE/0.0.6" "$BASE/0.0.7" "$BASE/0.0.8"
if [[ -f "$REAL" ]]; then cp "$REAL" "$BASE/0.0.6/server.ts"; HAVE_REAL=1; else HAVE_REAL=0
  printf '%s\n  return 1\n}\n' "$ANCHOR" > "$BASE/0.0.6/server.ts"; fi
sed -i.tmp '/agent-board idea-threads begin/,/agent-board idea-threads end/d' "$BASE/0.0.6/server.ts" && rm -f "$BASE/0.0.6/server.ts.tmp"   # the installed plugin may be patched already
print -r -- 'const x = 1' > "$BASE/0.0.7/server.ts"
printf '%s\n}\n%s\n}\n' "$ANCHOR" "$ANCHOR" > "$BASE/0.0.8/server.ts"
cp "$BASE/0.0.7/server.ts" "$D/s7"; cp "$BASE/0.0.8/server.ts" "$D/s8"; cp "$BASE/0.0.6/server.ts" "$D/s6"

OUT="$(patch_run)"
check "first run patches 0.0.6"            grep -q 'idea-threads.json' "$BASE/0.0.6/server.ts"
check "block follows the anchor line"      test "$(grep -A1 -xF "$ANCHOR" "$BASE/0.0.6/server.ts" | tail -1)" = "  $_DCL_GATE_MARK"
check "one backup of the stock file"       cmp -s "$D/s6" "$CFG"/plugin-backups/discord/0.0.6/server.ts.bak-$(date +%Y%m%d)
check "missing anchor: file untouched"     cmp -s "$D/s7" "$BASE/0.0.7/server.ts"
check "doubled anchor: file untouched"     cmp -s "$D/s8" "$BASE/0.0.8/server.ts"
check "warning names 0.0.7"                test "$(print -r -- "$OUT" | grep -c '0\.0\.7.*may answer idea threads')" = 1
check "warning names 0.0.8"                test "$(print -r -- "$OUT" | grep -c '0\.0\.8.*may answer idea threads')" = 1
check "no backup for an untouched version" not test -e "$CFG/plugin-backups/discord/0.0.7"
cp "$BASE/0.0.6/server.ts" "$D/p6"
rm -f "$BASE/0.0.7/server.ts" "$BASE/0.0.8/server.ts"; mkdir -p "$BASE/0.0.7"   # leave only the patched one
OUT2="$(patch_run)"
check "second run prints nothing"          test -z "$OUT2"
check "second run changes nothing"         cmp -s "$D/p6" "$BASE/0.0.6/server.ts"
check "marker appears once"                test "$(grep -c 'agent-board idea-threads begin' "$BASE/0.0.6/server.ts")" = 1

# --- off switch
cp "$D/s6" "$BASE/0.0.6/server.ts"
TC_DISCORD_LAUNCHER=0 patch_run >/dev/null
check "TC_DISCORD_LAUNCHER=0 leaves it alone" cmp -s "$D/s6" "$BASE/0.0.6/server.ts"
# --- no plugin installed: no output, rc 0
EMPTY="$D/empty"; mkdir -p "$EMPTY"
check "no plugin: silent rc 0"             test -z "$(CLAUDE_CONFIG_DIR="$EMPTY" dc_ensure_gate_patch 2>&1)"
patch_run >/dev/null

# --- behaviour: the patched gate itself, run by node
if (( ! HAVE_REAL )); then print "SKIP - no installed discord plugin 0.0.6: the patched gate was not run"
elif (( ! $+commands[node] )); then print "SKIP - no node"
else
  SD="$D/state"; mkdir -p "$SD"
  S="$BASE/0.0.6/server.ts"
  # the gate function, cut out of the patched file
  awk '/^async function gate\(/{p=1} p{print} p&&/^}$/{exit}' "$S" > "$D/gate.body.ts"
  {
    print -r -- "import { readFileSync } from 'fs'; import { join } from 'path'; import { randomBytes } from 'crypto'"
    print -r -- "type Message = any; type GateResult = any; type Access = any"
    print -r -- "const STATE_DIR = process.env.DISCORD_STATE_DIR as string; const ChannelType = { DM: 1 }"
    print -r -- "const loadAccess = () => ({ dmPolicy: 'pairing', allowFrom: [], pending: {}, groups: { HOME: { requireMention: false, allowFrom: [] } } })"
    print -r -- "const pruneExpired = () => false; const saveAccess = () => {}; const isMentioned = async () => true"
    cat "$D/gate.body.ts"
    print -r -- "const mk = (id: string, thread: boolean) => ({ author: { id: 'u' }, channelId: id, channel: { type: 0, parentId: 'HOME', isThread: () => thread } })"
    print -r -- "const act = async (id: string, th: boolean) => (await gate(mk(id, th))).action"
    print -r -- "const out: string[] = []"
    print -r -- "out.push('home=' + await act('HOME', false)); out.push('unlisted=' + await act('T9', true)); out.push('listed=' + await act('T1', true))"
    print -r -- "const { writeFileSync } = await import('fs'); writeFileSync(join(STATE_DIR, 'idea-threads.json'), JSON.stringify({ T1: 'idea:a', T2: 'idea:b' }))"
    print -r -- "out.push('later=' + await act('T2', true)); out.push('listed2=' + await act('T1', true))"
    print -r -- "writeFileSync(join(STATE_DIR, 'idea-threads.json'), '[\"T3\"]'); out.push('array=' + await act('T3', true))"
    print -r -- "writeFileSync(join(STATE_DIR, 'idea-threads.json'), '{bad'); out.push('bad=' + await act('T1', true))"
    print -r -- "writeFileSync(join(STATE_DIR, 'idea-threads.json'), '{}'); out.push('proto=' + await act('toString', true))"
    print -r -- "console.log(out.join(' '))"
  } > "$D/run.ts"
  print -r -- '{"T1":"idea:a"}' > "$SD/idea-threads.json"
  R="$(DISCORD_STATE_DIR="$SD" node --experimental-strip-types --no-warnings "$D/run.ts" 2>&1)"
  print -r -- "node: $R"
  check "home channel delivered"             has "$R" "home=deliver"
  check "unlisted thread delivered"          has "$R" "unlisted=deliver"
  check "listed thread dropped"              has "$R" "listed=drop"
  check "thread added later is dropped"      has "$R" "later=drop"
  check "earlier thread still dropped"       has "$R" "listed2=drop"
  check "a file that is no object drops nothing" has "$R" "array=deliver"
  check "unreadable file drops nothing"      has "$R" "bad=deliver"
  check "inherited key is not a thread"      has "$R" "proto=deliver"
fi
tt_done
