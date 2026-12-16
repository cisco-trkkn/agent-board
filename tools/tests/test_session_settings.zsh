# tier: fast
# The per-session settings the launcher passes to claude: valid JSON, and the Chrome system-prompt section is off
# (leaner-first-turn spec 1b; the Chrome tools stay). It must live here: the launcher unsets every CLAUDE_CODE_* variable.
source "${0:A:h}/lib.zsh"
S="$TT_REPO/claude/session-settings.json"
check "session-settings.json parses as JSON" python3 -c 'import json,sys; json.load(open(sys.argv[1]))' "$S"
check "env sets CLAUDE_CODE_DISABLE_CFC_PROMPT to \"1\"" python3 -c 'import json,sys; v=json.load(open(sys.argv[1])).get("env",{}).get("CLAUDE_CODE_DISABLE_CFC_PROMPT"); sys.exit(0 if v=="1" else 1)' "$S"
tt_done
