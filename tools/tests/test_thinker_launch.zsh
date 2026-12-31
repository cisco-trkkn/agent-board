# tmux-ctl _launch --role thinker: a trimmed Claude session in its own window (spec 2026-12-22-s3b-threads §5).
# Scratch server; HOME and CLAUDE_CONFIG_DIR in the temp dir; a stub `claude` records argv, environment and window options.
source "${0:A:h}/lib.zsh"
R="${0:A:h:h:h}"
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null
export TC_TMUX="$TT_BIN"
unset ENGINE_JOB ENGINE_PROJECT ENGINE_DIR ENGINE_WORKTREE TC_AGENT_DRYRUN TC_THINKER_CMD TC_CONTEXT AGENT_BOARD_THINKER TC_THREAD
work="$(mktemp -d "${TMPDIR:-/tmp}/tcthink.XXXXXX")"; work="${work:A}"
export OUT="$work/out" HOME="$work/home"; mkdir -p "$OUT" "$HOME" "$work/bin"
# the only `claude` a pane can find is the stub: every PATH entry that holds a real one is dropped
for d in $path; do [[ -x "$d/claude" ]] || keep+=("$d"); done
# (the dropped dirs may hold node and python3 too: link those back)
for tool in node python3 jq git; do ln -s "${commands[$tool]}" "$work/bin/$tool"; done
path=("$work/bin" $keep)
cat > "$work/bin/claude" <<'STUB'
#!/usr/bin/env zsh
w="$($TC_TMUX display -p -t "$TMUX_PANE" '#{window_name}')"
o="$OUT/$w"
print -rN -- "$@" > "$o.argv"
env > "$o.env"
print -r -- "$$" > "$o.pid"
print -r -- "$PWD" > "$o.cwd"
$TC_TMUX show-options -wqv -t "$TMUX_PANE" @tc_thread > "$o.thread"
$TC_TMUX show-options -wqv -t "$TMUX_PANE" automatic-rename > "$o.rename"
: > "$o.up"
while [[ ! -e "$o.quit" ]]; do sleep 0.1; done
STUB
chmod +x "$work/bin/claude"
# the caller, and so the tmux server, has all three variables a thinker must not get
export AGENT_BOARD_LEAD=1 DISCORD_STATE_DIR="$work/dc" DISCORD_BOT_TOKEN=dummy-token-value
tt_setup claude
trap 'tt_teardown; rm -rf "$work"' EXIT INT TERM
mkdir -p "$CLAUDE_CONFIG_DIR"
print -r -- '{"enabledPlugins":{"superpowers-extended-cc@superpowers-extended-cc-marketplace":true,"discord@claude-plugins-official":true,"extra@somewhere":true,"off@somewhere":false}}' > "$CLAUDE_CONFIG_DIR/settings.json"

repo="$work/repo"; mkdir -p "$repo"; git -C "$repo" init -qb main
git -C "$repo" -c user.email=t@e -c user.name=T commit -q --allow-empty -m init
git -C "$repo" worktree add -q "$repo/.claude/worktrees/x" -b wtb
# the session's path is a worktree: a thinker still starts in the main checkout
tt new-session -d -s proj -n claude -c "$repo/.claude/worktrees/x"
brief="$work/brief.md"; print -r -- "- ok" > "$brief"
C="$R/bin/tmux-ctl"
launch() { TC_SESSION=proj "$C" _launch --role thinker "$@" > "$work/o" 2> "$work/e" }
windows() { tt list-windows -t '=proj' -F '#{window_name}' }
has_win() { windows | grep -qxF -- "$1" }
gone()    { ! has_win "$1" }
f()       { print -r -- "$(<"$OUT/idea-one.$1")" }
envv()    { sed -n "s/^$1=//p" "$OUT/idea-one.env" }
unset_in_env() { [[ -s "$OUT/idea-one.env" ]] && ! grep -q "^$1=" "$OUT/idea-one.env" }

# refusals: nothing is created
refused() { launch "$@"; local rc=$?; (( rc != 0 )) && [[ "$(windows)" == claude ]] }
check "no --thread is refused"           refused --window idea-one --brief "$brief"
check "  and the message names --thread" grep -q -- '--thread' "$work/e"
for key in 'idea:' 'idea:One' 'idea:-a' 'one' 'idea:a b' "idea:${(l:31::a:)}"; do
  check "key outside KEY_RE is refused: $key" refused --window "idea-${key#idea:}" --thread "$key" --brief "$brief"
done
check "a window that is not idea-<slug> is refused" refused --window other --thread idea:one --brief "$brief"
check "no --brief is refused"            refused --window idea-one --thread idea:one
check "--dir is refused (never a worktree)" refused --window idea-one --thread idea:one --brief "$brief" --dir "$repo/.claude/worktrees/x"
check "--env is refused"                 refused --window idea-one --thread idea:one --brief "$brief" --env DISCORD_BOT_TOKEN=x
TC_SESSION=proj "$C" _launch --role worker --window w9 --thread idea:one --brief "$brief" > "$work/o" 2> "$work/e"; rc=$?
check "--thread is refused for another role" eval '(( rc != 0 )) && grep -q -- "--thread" "$work/e" && gone w9'

# the test seam replaces the command, as TC_LEAD_CMD does
TC_THINKER_CMD="my-thinker --x" TC_AGENT_DRYRUN=1 launch --window idea-one --thread idea:one --brief "$brief"
check "TC_THINKER_CMD replaces the thinker command" grep -q 'DRYRUN line: .* exec my-thinker --x$' "$work/o"

# a real start
launch --window idea-one --thread idea:one --brief "$brief"; rc=$?
check "start: exit 0"                     test $rc -eq 0
check "start: the stub session is up"     tt_wait 15 test -e "$OUT/idea-one.up"
pane="$(tt list-panes -t '=proj:idea-one' -F '#{pane_id}')"
check "start: prints pane and the main checkout" test "$(<"$work/o")" = "launched $pane"$'\t'"$repo"
check "starts in the main checkout"       test "$(f cwd)" = "$repo"
check "@tc_thread was set before the session started" test "$(f thread)" = idea:one
check "automatic-rename is off"           test "$(f rename)" = off
check "the pane's root process is the session" test "$(tt display -p -t "$pane" '#{pane_pid}')" = "$(f pid)"
check "env: AGENT_BOARD_THINKER=1"        test "$(envv AGENT_BOARD_THINKER)" = 1
check "env: TC_THREAD is the key"         test "$(envv TC_THREAD)" = idea:one
for v in AGENT_BOARD_LEAD DISCORD_STATE_DIR DISCORD_BOT_TOKEN TC_CONTEXT; do check "env: no $v" unset_in_env $v; done

ca=("${(@0)$(<"$OUT/idea-one.argv")}"); ca=("${(@)ca:#}")
after() { print -r -- "${ca[${ca[(ie)$1]}+1]}" }
has_arg() { (( ${ca[(Ie)$1]} )) }
check "argv: --model opus"                test "$(after --model)" = opus
check "argv: --strict-mcp-config"         has_arg --strict-mcp-config
check "argv: --no-chrome"                 has_arg --no-chrome
check "argv: the repo's thinker.md"       test "$(after --append-system-prompt-file)" = "$R/claude/thinker.md"
check "argv: the agent-board plugin"      test "$(after --plugin-dir)" = "$R/claude/plugin"
check "argv: no --channels"               eval '(( $#ca )) && ! has_arg --channels'
check "argv: the brief is the last argument, after --" eval '[[ "$ca[-2]" == -- && "$ca[-1]" == "- ok" ]]'
tools=(CronCreate CronDelete CronList EndConversation EnterPlanMode ExitPlanMode EnterWorktree ExitWorktree McpTaskCheck NotebookEdit PushNotification RemoteTrigger SavePlugin SendToProject SendToProjectContext ScheduleWakeup ReportFindings Workflow Artifact DesignSync)
for a in claude claude-code-guide Explore Plan statusline-setup web-fetch; do tools+=("Agent($a)"); done
i=${ca[(ie)--disallowedTools]}; got=("${(@)ca[i+1,i+$#tools]}")
check "argv: --disallowedTools is the c7 list" test "${(j: :)got}" = "${(j: :)tools}"
check "argv: the list ends at the next flag"   test "${ca[i+$#tools+1][1,2]}" = --
check "argv: no user effort agents: the plugin copies stay usable" eval '[[ -z ${(M)ca:#Agent\(agent-board:effort-*} ]]'

sf="$(after --settings)"
sj() { jq -e "$1" "$sf" >/dev/null }
check "settings: session-settings.json is kept" eval 'jq -e -n --slurpfile a "$R/claude/session-settings.json" --slurpfile b "$sf" "\$a[0] as \$s | \$b[0] | contains(\$s)" >/dev/null'
check "settings: enabled plugins off, superpowers and already-off ones left out" sj '.enabledPlugins == {"discord@claude-plugins-official": false, "extra@somewhere": false}'
check "settings: bundled skills off"      sj '.disableBundledSkills == true'
check "settings: skill overrides are all off" sj '(.skillOverrides | length > 0) and ([.skillOverrides[]] | unique == ["off"])'
check "settings: no superpowers or agent-board skill is listed" sj '[.skillOverrides | keys[] | select(startswith("superpowers") or startswith("agent-board"))] == []'
check "settings: shared context and auto memory stay on" sj '(.env | has("TC_CONTEXT") | not) and (has("autoMemoryEnabled") | not)'

# a window that exists is refused, and the running thinker is left alone
launch --window idea-one --thread idea:one --brief "$brief"; rc=$?
check "an existing window is refused"     eval '(( rc != 0 )) && grep -q "already exists" "$work/e" && [[ "$(windows | grep -c "^idea-one$")" == 1 ]]'
check "  and the first session still runs" kill -0 "$(f pid)"

# the session ends: the window is gone
: > "$OUT/idea-one.quit"
check "when the session ends the window is gone" tt_wait 10 gone idea-one

# the user's own rules win; a remain-on-exit server default does not keep the window
mkdir -p "$HOME/.config/agent-board"; print -r -- "my rules" > "$HOME/.config/agent-board/thinker.md"
tt set-option -g remain-on-exit on
mkdir -p "$CLAUDE_CONFIG_DIR/agents"; for e in high low medium medium-full; do : > "$CLAUDE_CONFIG_DIR/agents/effort-$e.md"; done
launch --window idea-two --thread idea:two --brief "$brief"
check "user rules: the session is up"     tt_wait 15 test -e "$OUT/idea-two.up"
ca=("${(@0)$(<"$OUT/idea-two.argv")}")
check "user rules: ~/.config/agent-board/thinker.md is appended" test "$(after --append-system-prompt-file)" = "$HOME/.config/agent-board/thinker.md"
for e in high low medium medium-full; do
  check "user effort-$e: its plugin copy is denied" has_arg "Agent(agent-board:effort-$e)"
done
: > "$OUT/idea-two.quit"
check "remain-on-exit by default: the window is still gone" tt_wait 10 gone idea-two
tt_done
