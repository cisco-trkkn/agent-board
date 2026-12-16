# Lead rules moved out of orchestrator.md into on-demand skills (leaner-first-turn spec, goal 1a): each moved part
# lives in its skill and no longer in orchestrator.md, its load trigger stays there, and teammate rules 1-5 are untouched.
source "${0:A:h}/lib.zsh"
R="${0:A:h:h:h}"
O="$R/claude/orchestrator.md"; SK="$R/claude/plugin/skills"
rules15() { awk '/^1\. Its role, deliverable/{on=1} on{print} /Do not repeat that file.s rules in the prompt\./{exit}' "$O" | shasum -a 256 | cut -d' ' -f1 }
check "teammate rules 1-5 are byte-identical to main's" test "$(rules15)" = ececf0add95f883669bb321729c9ef8768b901468caef0a9b82f9b2225884db8
moved() {   # moved <label> <skill file> <fixed string>: in the skill, not in orchestrator.md
  check "$1: in ${2:h:t}" grep -qF -- "$3" "$2"
  check "$1: gone from orchestrator.md" test -z "$(grep -F -- "$3" "$O")"
}
# Task 3: starting from a handoff, handing off on your own
moved "Resume lean" "$SK/resume-lead/SKILL.md" '**Resume lean.**'
moved "respawn from a Team section" "$SK/resume-lead/SKILL.md" 'If it has a **Team** section, respawn every teammate'
moved "Not now" "$SK/handoff/SKILL.md" '**Not now:** while an AskUserQuestion answer is pending'
check "resume-lead trigger in orchestrator.md" grep -qF -- '- `agent-board:resume-lead`: your first prompt says to read a handoff doc' "$O"
check "resume-lead trigger also fires on a user's ask to continue a handoff" grep -qF -- ', or the user asks to continue a handoff' "$O"
check "resume-lead description names the continue case" grep -qE '^description: .*, or the user asks to continue a handoff' "$SK/resume-lead/SKILL.md"
check "handoff trigger in orchestrator.md" grep -qF -- '- `agent-board:handoff`, run yourself (no `/handoff` needed): the context guard warns' "$O"
check "handoff skill no longer cites orchestrator.md Resume lean" test -z "$(grep -F 'orchestrator.md "Resume lean"' "$SK/handoff/SKILL.md")"
check "queue-mode no longer cites Handing off on your own" test -z "$(grep -F '"Handing off on your own"' "$SK/queue-mode/SKILL.md")"
check "no file cites the Not now cases of the lead rules" test -z "$(grep -rF '"Not now" cases of the lead rules' "$R/claude")"
# Task 4: controlling other agents
moved "Controlling other agents" "$SK/tmux-orchestrator/SKILL.md" '(structured shutdowns reach only teammates)'
check "tmux-orchestrator trigger in orchestrator.md" grep -qF -- '- `agent-board:tmux-orchestrator`, its "Controlling other agents" section' "$O"
check "tmux-orchestrator trigger also covers the lead's own shutdown_request" grep -qF -- 'teammate <name>.` line, and before you send any `shutdown_request`.' "$O"
# Task 5: Discord
moved "desk command words" "$SK/remote-discord/SKILL.md" 'exactly a desk command word'
check "Discord access rule stays in orchestrator.md" grep -qF -- 'Never run' "$O"
check "Discord access commands named in orchestrator.md" grep -qF -- '`tmux-ctl discord pair|deny|policy|allow|remove`' "$O"
# Final review: effort-* teammates have no Agent tool, so the lead owns their review
check "lead dispatches review for effort-* teammates" grep -qF -- 'A teammate on an effort-* type cannot start a reviewer: when its work needs review, you dispatch it.' "$O"
check "orchestrator.md is at most 14000 bytes (was 16206)" test "$(wc -c < "$O")" -le 14000
tt_done
