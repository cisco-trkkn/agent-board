# The effort-* agent definitions deny the tools a teammate does not use (leaner-first-turn spec, goals 2 and 3);
# effort-medium-full keeps every tool with the same effort pin; the plugin copies and the claude/agents mirror match.
source "${0:A:h}/lib.zsh"
R="${0:A:h:h:h}"
DENY='disallowedTools: Artifact, ArtifactComments, ArtifactData, ArtifactCheck, mcp__claude-artifacts, Agent, ScheduleWakeup, ReportFindings, AskUserQuestion, ListAgents'
fm() { [[ -f "$1" ]] && sed -n '2,/^---$/{/^---$/!p;}' "$1" }   # the frontmatter lines of an agent definition
for d in claude/plugin/agents claude/agents; do
  for n in low medium high; do
    f="$R/$d/effort-$n.md"
    check "$d/effort-$n.md denies the teammate-unused tools" test "$(fm "$f" | grep '^disallowedTools:')" = "$DENY"
    check "$d/effort-$n.md keeps effort: $n" test "$(fm "$f" | grep '^effort:')" = "effort: $n"
  done
  f="$R/$d/effort-medium-full.md"
  check "$d/effort-medium-full.md is named effort-medium-full" test "$(fm "$f" | grep '^name:')" = "name: effort-medium-full"
  check "$d/effort-medium-full.md pins effort: medium" test "$(fm "$f" | grep '^effort:')" = "effort: medium"
  check "$d/effort-medium-full.md exists and restricts no tool" test -f "$f" -a -z "$(fm "$f" | grep -E '^(disallowedTools|tools):')"
done
for n in low medium high medium-full; do
  check "plugin and claude/agents effort-$n.md are identical" cmp -s "$R/claude/plugin/agents/effort-$n.md" "$R/claude/agents/effort-$n.md"
done
check "orchestrator.md Models names effort-medium-full" grep -qF '"effort-medium-full"' "$R/claude/orchestrator.md"
tt_done
