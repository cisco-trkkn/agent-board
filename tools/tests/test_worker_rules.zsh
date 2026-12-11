# The teammate section of worker.md tells a teammate whose agent type has no Agent tool to leave the review to the lead.
source "${0:A:h}/lib.zsh"
R="${0:A:h:h:h}"
check "worker.md: teammates without Agent skip requesting-code-review" grep -qF 'skips `requesting-code-review`' "$R/claude/worker.md"
tt_done
