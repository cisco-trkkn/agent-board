# tier: fast
# The rules of idea threads: claude/thinker.md, the thinker-regroup skill, and the one rule each in the lead's Discord
# and engine skills. Every tmux-ctl command they name exists, and each line they quote is the one the code writes.
source "${0:A:h}/lib.zsh"
R="${0:A:h:h:h}"
T="$R/claude/thinker.md"
SK="$R/claude/plugin/skills"
RG="$SK/thinker-regroup/SKILL.md"
RD="$SK/remote-discord/SKILL.md"
EQ="$SK/engine-queue/SKILL.md"
FILES=("$T" "$RG" "$RD" "$EQ")

# builtins, not one grep per check: the fast tier gives a file 2 s
typeset -A TEXT
contains() { [[ "${TEXT[$1]}" == *"$2"* ]] }
omits() { [[ "${(L)TEXT[$1]}" != *"${(L)2}"* ]] }
has() { [[ -n "${TEXT[$1]+x}" ]] || TEXT[$1]="$(<$1)"; check "${1:h:t}/${1:t}: '$2'" contains "$1" "$2" }
lacks() { [[ -n "${TEXT[$1]+x}" ]] || TEXT[$1]="$(<$1)"; check "${1:h:t}/${1:t}: no '$2'" omits "$1" "$2" }

check "thinker.md is at most 8192 bytes" test "$(wc -c < "$T")" -le 8192
for f in $FILES; do check "exists: ${f#$R/}" test -r "$f"; done

# --- every `tmux-ctl <command>` the four files name exists
labels="$({ grep -oE '^  [a-z_|-]+\)' "$R/bin/tmux-ctl" | tr -d ' )' | tr '|' '\n'
  grep -oE '"\$cmd" == [a-z-]+' "$R/bin/tmux-ctl" | awk '{print $3}' })"
subs="$(sed -n '/^const SUBS = \[/,/\];/p' "$R/engine/lib/engine/cli.js" | grep -oE '"[a-z-]+"' | tr -d '"')"
# the words of `tmux-ctl discord`'s own usage line: each alternative's first word
dsubs="$(grep -F '_dc_usage() {' "$R/tools/lib/discord.zsh" | sed -e 's/.*\[--ops\] //' | tr '|' '\n' | awk '{print $1}')"
known() { (( ${${(f)1}[(Ie)$2]} )) }
typeset -A seen
once() { [[ -z "${seen[$1]}" ]] && seen[$1]=1 }
named=0
for f in $FILES; do
  [[ -r "$f" ]] || continue
  while read -r _ cmd arg; do
    (( ++named ))
    once "$f $cmd" && check "${f:h:t}/${f:t}: tmux-ctl $cmd exists" known "$labels" "$cmd"
    for a in ${(s:|:)arg}; do
      case "$cmd" in
        engine)  check "${f:h:t}/${f:t}: tmux-ctl engine $a exists" known "$subs" "$a" ;;
        discord) check "${f:h:t}/${f:t}: tmux-ctl discord $a exists" known "$dsubs" "$a" ;;
      esac
    done
  done < <(grep -oE 'tmux-ctl [a-z][a-z-]*( [a-z][a-z|-]*)?' "$f" | sort -u)
done
check "the command check read at least 15 commands" test $named -ge 15
check "the command check refuses an unknown engine verb" test -z "$(print -r -- "$subs" | grep -x nosuchverb)"
check "engine thread refresh exists" grep -qF 'engine thread refresh [--thread <key>]' "$R/engine/lib/engine/cli.js"

# --- thinker.md
for p in 'tmux-ctl discord send' 'AskUserQuestion' 'Exit 3' 'Exit 4' 'Exit 1' \
  '[Desk] message: read <file>' 'already handled' 'mid-turn' 'memory reminder' \
  'summary.md' 'Thread: <key>' '[Desk] park' 'tmux-ctl engine thread refresh' \
  'agent-board:thinker-regroup' '<slug>-' '(engine, needs a plan)' 'queued for the lead' 'once more' \
  'Project:' 'Focus:' 'Next step:' 'Open questions:' 'Decisions:' 'Spec:' 'Ideas:' 'Helpers:' 'Shared context:' 'Suggested skills:'; do
  has "$T" "$p"
done
for p in 'handoff-mark' 'nothing opens' 'S3 b' 'remote-discord` before' 'state/agent-board/handoffs' 'reply` tool'; do lacks "$T" "$p"; done

# the lines it quotes are the code's
check "code: the message line" grep -qF -- '`[Desk] message: read ${file}`' "$R/engine/lib/threads/deliver.js"
check "code: the park line" grep -qF -- '`[Desk] park: write your summary to ' "$R/engine/lib/threads/park.js"
check "code: needs a plan" grep -qF -- '", needs a plan"' "$R/engine/lib/engine/cli.js"
check "code: exit 3 for a shape refusal, 4 for no thread" test "$(grep -cE '^ +return [34]$' "$R/board/discord_send.py")" = 2

# --- thinker-regroup
if [[ -r "$RG" ]]; then
  has "$RG" 'name: "thinker-regroup"'
  for p in 'regroup: <hint>' 'tmux-ctl idea' 'work on next / park / drop' 'brainstorming' 'tmux-ctl discord send' '- [x]' '- [-]'; do has "$RG" "$p"; done
  for p in 'Morning report' 'metadata.queue' 'awake on' 'TaskCreate' 'Call 1'; do lacks "$RG" "$p"; done
fi

# --- the lead's two rules
has "$RD" 'never answers a message from an idea thread'
has "$RD" '`think <idea>`'
has "$RD" '`idea: <text>`'
for p in '[Engine] plan wanted: <spec>' '[Engine] plan refused: <spec>: <reason>' 'writing-plans-extras' 'worktree' 'open question' \
  'tmux-ctl engine plan-ready <spec>' 'end your turn' 'do not run the plan' 'subagent-driven-development' 'unwritten plan for <spec>' 'planning'; do
  has "$EQ" "$p"
done
check "code: plan wanted" grep -qF -- '`[Engine] plan wanted: ${e.spec}`' "$R/engine/lib/engine/lead.js"
check "code: plan refused" grep -qF -- '`[Engine] plan refused: ${e.spec}: ${d.reason}`' "$R/engine/lib/engine/lead.js"
check "code: unwritten plan" grep -qF -- '`unwritten plan for ${plan}`' "$R/engine/lib/engine/watchdog/rule1.js"

# --- INSTALL says how to switch threads on and what to do when the patch no longer fits
I="$R/docs/INSTALL.md"
for p in 'Idea threads' 'agent-board lead --continue' 'gate line' 'not patched' 'enabledPlugins' 'skillOverrides'; do has "$I" "$p"; done
has "$R/README.md" 'idea thread'
tt_done
