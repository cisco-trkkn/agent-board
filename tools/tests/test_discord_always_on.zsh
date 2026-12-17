source "${0:A:h}/lib.zsh"
# Discord always-on: part 2 (the launcher clears the stale MCP failure) and part 3 (removing the legacy watchdog's launchd job).
# Everything runs against scratch dirs: CLAUDE_CONFIG_DIR, TC_STATE and HOME are temp; `claude` and `launchctl` are stubs.
export TC_TMUX="$TT_BIN"
tt_setup claude
REAL_PLISTS="$(ls ~/Library/LaunchAgents 2>/dev/null | grep -c com.user.agent-board-discord-watch.plist)"
RT="$TT_DIR/home"; mkdir -p "$RT"
CFG="$TT_DIR/cfg"; mkdir -p "$CFG"
STUB="$TT_DIR/stub"; S="$TT_DIR/out"; mkdir -p "$STUB" "$S"
cat > "$STUB/claude" <<STUBEOF
#!/bin/zsh
print -rl -- "\$@" > $S/argv
STUBEOF
chmod +x "$STUB/claude"
not() { ! "$@" }
ORIG_PATH="$PATH"
CACHE="$CFG/mcp-needs-auth-cache.json"
KEY='plugin:discord:discord'
seed() { print -r -- '{"plugin:gitlab:gitlab":{"timestamp":1},"plugin:discord:discord":{"timestamp":2,"id":"abc"}}' > "$CACHE" }
haskey() { jq -e --arg k "$1" 'has($k)' "$CACHE" >/dev/null 2>&1 }

# --- part 2b: the launcher calls it, only for a lead with a token
DCD="$TC_STATE/discord/tt"
L="$TT_REPO/bin/claude-orchestrator"
run() { rm -f $S/argv; env HOME="$RT" CLAUDE_CONFIG_DIR="$CFG" PATH="$STUB:$ORIG_PATH" "$@" >/dev/null 2>&1 }
rm -rf "$DCD"; seed
run "$L"
check "launcher: no token: cache untouched"  haskey "$KEY"
mkdir -p "$DCD"; print -r -- "DISCORD_BOT_TOKEN=1:x" > "$DCD/.env"; seed
run "$L"
check "launcher: token: claude still started" test -s $S/argv
check "launcher: token: discord key cleared" not haskey "$KEY"
check "launcher: token: other key kept"       haskey plugin:gitlab:gitlab
seed; run TC_DISCORD=0 "$L"
check "launcher: TC_DISCORD=0: cache untouched" haskey "$KEY"
print -r -- 'garbage' > "$CACHE"; run "$L"
check "launcher: bad cache JSON: claude still starts" test -s $S/argv
rm -f "$CACHE"; run "$L"
check "launcher: missing cache: claude still starts" test -s $S/argv
# a failing helper never blocks the launch
mkdir -p "$TT_DIR/repo3/bin" "$TT_DIR/repo3/tools" "$TT_DIR/repo3/claude"; cp "$TT_REPO"/bin/{claude-orchestrator,_ab_claude.zsh,_tc_bins.zsh} "$TT_DIR/repo3/bin/"
print -r -- 'import sys; sys.exit(3)' > "$TT_DIR/repo3/tools/discord_cache.py"
run "$TT_DIR/repo3/bin/claude-orchestrator"
check "launcher: failing helper: claude still starts" test -s $S/argv

# --- part 3: the legacy watchdog job, against a fake launchctl on PATH and a scratch HOME (never the real LaunchAgents)
LOADED="$TT_DIR/watch.loaded"; LCALLS="$TT_DIR/lcalls"
print -r -- "#!/bin/sh
echo \"\$@\" >> $LCALLS
[ -f $LOADED ]" > "$STUB/launchctl"; chmod +x "$STUB/launchctl"
PL="$RT/Library/LaunchAgents/com.user.agent-board-discord-watch.plist"
dc() { env HOME="$RT" CLAUDE_CONFIG_DIR="$CFG" PATH="$STUB:$ORIG_PATH" "$TT_REPO/bin/tmux-ctl" discord "$@" 2>&1 }
UIDN="$(id -u)"
: > "$LOADED"; mkdir -p "${PL:h}"; : > "$PL"; rm -f "$LCALLS"
out="$(dc status --project tt)"
check "status, job loaded: the legacy line"    test "$(print -r -- "$out" | grep '^watch:')" = "watch: legacy job loaded, run tmux-ctl discord uninstall-watch"
rm -f "$LCALLS"
out="$(dc uninstall-watch)"; rc=$?
check "uninstall-watch: exit 0"                test $rc = 0
check "uninstall-watch: boots out the label"   test "$(cat $LCALLS 2>/dev/null)" = "bootout gui/$UIDN/com.user.agent-board-discord-watch"
check "uninstall-watch: plist gone"            not test -e "$PL"
check "uninstall-watch: both lines"            test "$out" = $'discord watch: booted out\ndiscord watch: plist removed'
rm -f "$LOADED"
out="$(dc uninstall-watch)"; rc=$?
check "uninstall-watch again: exit 0, nothing to do" test $rc = 0 -a "$out" = $'discord watch: not loaded\ndiscord watch: no plist'
out="$(dc status --project tt)"
check "status, job not loaded: no watch line"  test -n "$out" -a -z "$(print -r -- "$out" | grep '^watch:')"
check "the real LaunchAgents plist untouched"  test "$(ls ~/Library/LaunchAgents 2>/dev/null | grep -c com.user.agent-board-discord-watch.plist)" = "${REAL_PLISTS:-0}"
tt_done
