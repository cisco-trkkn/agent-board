#!/usr/bin/env zsh
# tier: fast
# No file names the removed ops bot (spec 2026-12-31-s4-d3-ops-removal). A line that has to ends with the comment "old ops folder".
cd "${0:A:h}/../.." || exit 1
RE='discord/_ops|["'"'"'`<]_ops\b|_ops[/>]|--ops\b|ops-channels|ops_dir|ops-state|discord_ops|discord_digest|TC_DISCORD_DIGEST_AT|[cC]ommand.center|#approvals|\b[oO]ps (bot|mode|bridge|channel)|discord-ops|ab:ops|paused_by_ops|opsAllow|isOps'
files=(${(f)"$(git ls-files board bin tools engine claude config docs README.md CLAUDE.md .github install.sh .claude/settings.json | grep -vE '^docs/superpowers/|/fixtures/|^tools/ops_archive\.py$|^tools/tests/test_(ops_archive\.py|no_ops_mode\.zsh)$')"})
print -r -- "searched ${#files} files"
(( ${#files} > 700 )) || { print -r -- "FAIL too few files"; exit 1 }
# -P, not -E: git's -E has no \b on macOS and misses hits; -P takes a quarter of the time of grep -E
found="$(git --literal-pathspecs grep -nP -e "$RE" -- "${files[@]}")"
rc=$?
(( rc > 1 )) && { print -r -- "FAIL git grep exit $rc"; exit 1 }
hits="$(print -r -- "$found" | grep -v 'old ops folder')"
[[ -z "$hits" ]] && { print -r -- "ALL PASS"; exit 0 }
print -r -- "$hits"; print -r -- "FAIL"; exit 1
