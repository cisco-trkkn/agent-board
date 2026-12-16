# tier: fast
# The teammate section of worker.md tells a teammate whose agent type has no Agent tool to leave the review to the lead,
# and tells a teammate in the reviewer seat to review the diff itself.
source "${0:A:h}/lib.zsh"
R="${0:A:h:h:h}"
check "worker.md: teammates without Agent skip requesting-code-review" grep -qF 'skips `requesting-code-review`' "$R/claude/worker.md"

# The "## If you are a teammate" section, newlines collapsed to spaces (the paragraph is wrapped in the file).
teammate_section() { awk '/^## If you are a teammate/{f=1;next} /^## /{f=0} f' "$R/claude/worker.md" | tr '\n' ' ' }
in_teammate_section() { teammate_section | grep -qF -- "$1" }
check "teammate section exists in worker.md" test -n "$(teammate_section)"
check "teammate section: 'skips \`requesting-code-review\` for its own work'" in_teammate_section 'skips `requesting-code-review` for its own work'
check "teammate section: 'the lead dispatches the review after your report'" in_teammate_section 'the lead dispatches the review after your report'
check "teammate section: 'A teammate in the reviewer seat reviews the diff itself'" in_teammate_section 'A teammate in the reviewer seat reviews the diff itself'
tt_done
