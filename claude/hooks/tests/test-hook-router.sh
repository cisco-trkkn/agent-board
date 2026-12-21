#!/bin/bash
# Test for claude/plugin/scripts/hook-router.py: deny and block pass through, additionalContext and systemMessage
# join in table order, each script has its own timeout, a crash is logged and skipped, matchers filter by the whole
# tool_name, async rows discard output. Isolation: AB_HOOK_ROUTES points at a table of stub scripts in a temp dir,
# AB_HOOK_ROUTER_LOG at a temp log; nothing outside the temp dir is read or written.
set -u
ROUTER="${ROUTER:-$(cd "$(dirname "$0")/../.." && pwd)/plugin/scripts/hook-router.py}"
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
pass=0; fail=0
check() { if [ "$2" = "$3" ]; then echo "PASS $1"; pass=$((pass+1)); else echo "FAIL $1: expected '$3', got '$2'"; fail=$((fail+1)); fi; }
export AB_HOOK_ROUTES="$T/routes.tsv" AB_HOOK_ROUTER_LOG="$T/router.log"
# stub <name> <body>: an executable bash script in the table's dir
stub() { printf '#!/bin/bash\n%s\n' "$2" > "$T/$1"; chmod +x "$T/$1"; }
# route <rows…>: write the table, one row per argument
route() { { echo "# event kind matcher timeout script"; printf '%s\n' "$@"; } > "$T/routes.tsv"; }
# go <event> <kind> <tool_name> -> router stdout in $out, stderr in $err, exit code in $rc
go() {
  printf '{"session_id":"s1","hook_event_name":"%s","tool_name":"%s"}' "$1" "$3" > "$T/in.json"
  "$ROUTER" "$1" "$2" < "$T/in.json" > "$T/out" 2> "$T/err"; rc=$?
  out=$(cat "$T/out"); err=$(cat "$T/err")
}
j() { printf '%s' "$out" | python3 -c 'import json,sys; d=json.load(sys.stdin); print(eval(sys.argv[1]))' "$1" 2>/dev/null; }

stub deny.sh 'cat >/dev/null; printf "%s\n" "{\"hookSpecificOutput\":{\"hookEventName\":\"PreToolUse\",\"permissionDecision\":\"deny\",\"permissionDecisionReason\":\"no: reason one\"}}"'
stub mark.sh 'cat >/dev/null; touch "$(dirname "$0")/marked"'
stub ctx1.sh 'cat >/dev/null; echo "{\"hookSpecificOutput\":{\"hookEventName\":\"X\",\"additionalContext\":\"c1\"}}"'
stub ctx2.sh 'cat >/dev/null; echo "{\"hookSpecificOutput\":{\"hookEventName\":\"X\",\"additionalContext\":\"c2\"},\"systemMessage\":\"m2\"}"'
stub msg1.sh 'cat >/dev/null; echo "{\"systemMessage\":\"m1\"}"'
stub block1.sh 'cat >/dev/null; echo "{\"decision\":\"block\",\"reason\":\"first reason\"}"'
stub block2.sh 'cat >/dev/null; echo "{\"decision\":\"block\",\"reason\":\"second reason\"}"'
stub exit2.sh 'cat >/dev/null; echo "denied by exit 2" >&2; exit 2'
stub crash.sh 'cat >/dev/null; echo "boom" >&2; exit 1'
stub slow.sh 'cat >/dev/null; sleep 5; echo "{\"systemMessage\":\"too late\"}"'
stub args.sh 'cat > "$(dirname "$0")/stdin.seen"; printf "%s" "$*" > "$(dirname "$0")/args.seen"'
stub allow.sh 'cat >/dev/null; echo "{\"hookSpecificOutput\":{\"hookEventName\":\"PreToolUse\",\"permissionDecision\":\"allow\",\"permissionDecisionReason\":\"approval h1 used\"}}"'
stub ask.sh 'cat >/dev/null; echo "{\"hookSpecificOutput\":{\"hookEventName\":\"PreToolUse\",\"permissionDecision\":\"ask\",\"permissionDecisionReason\":\"ask me\"}}"'
stub plain.sh 'cat >/dev/null; echo "plain words"'

# PreToolUse: the first deny is printed verbatim; the other rows' output is dropped
# mutation: drop the `if deny is not None:` return in main -> ctx1's context is printed instead -> "deny: output is the script's JSON as is" fails
route "PreToolUse sync * 5 ctx1.sh" "PreToolUse sync * 5 deny.sh"
go PreToolUse sync Bash
check "deny: exit 0" "$rc" 0
check "deny: output is the script's JSON as is" "$out" '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"no: reason one"}}'

# allow (engine-hold's "approval used") passes through with its reason, and later rows still run
# mutation: drop the ask/allow block at the end of main -> "allow: decision kept" fails
route "PreToolUse sync * 5 allow.sh" "PreToolUse sync * 5 mark.sh"
rm -f "$T/marked"; go PreToolUse sync Bash
check "allow: decision kept" "$(j 'd["hookSpecificOutput"]["permissionDecision"]')" allow
check "allow: reason kept" "$(j 'd["hookSpecificOutput"]["permissionDecisionReason"]')" "approval h1 used"
check "allow: event name" "$(j 'd["hookSpecificOutput"]["hookEventName"]')" PreToolUse
check "allow: later rows still run" "$([ -e "$T/marked" ] && echo ran || echo skipped)" ran
# a later deny beats an earlier allow; ask beats allow whatever the order
route "PreToolUse sync * 5 allow.sh" "PreToolUse sync * 5 deny.sh"
go PreToolUse sync Bash
check "allow then deny: the deny is printed as is" "$out" '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"no: reason one"}}'
route "PreToolUse sync * 5 allow.sh" "PreToolUse sync * 5 ask.sh"
go PreToolUse sync Bash
check "allow then ask: ask wins" "$(j 'd["hookSpecificOutput"]["permissionDecision"]')" ask

# exit 2 passes through: same code, same stderr, nothing on stdout (the other rows' output is dropped)
route "PreToolUse sync * 5 ctx1.sh" "PreToolUse sync Agent 5 exit2.sh"
go PreToolUse sync Agent
check "exit 2: router exits 2" "$rc" 2
check "exit 2: stderr copied" "$err" "denied by exit 2"
check "exit 2: other rows' output dropped" "$out" ""

# Stop: every script runs; one block carries every blocking reason joined in table order
# mutation: keep only the first reason -> "Stop: reasons joined" fails
route "Stop sync * 5 block1.sh" "Stop sync * 5 mark.sh" "Stop sync * 5 block2.sh" "Stop sync * 5 msg1.sh"
rm -f "$T/marked"; go Stop sync ""
check "Stop: decision block" "$(j 'd["decision"]')" block
check "Stop: reasons joined" "$(j 'd["reason"]')" "first reason

second reason"
check "Stop: a later recorder still runs" "$([ -e "$T/marked" ] && echo ran || echo skipped)" ran
check "Stop: systemMessage kept next to the block" "$(j 'd["systemMessage"]')" m1
route "Stop sync * 5 block2.sh"
go Stop sync ""
check "Stop: a single block keeps its reason text exactly" "$out" '{"decision": "block", "reason": "second reason"}'

# additionalContext and systemMessage join in table order, under this event's name
route "PostToolUse sync * 5 ctx1.sh" "PostToolUse sync * 5 msg1.sh" "PostToolUse sync * 5 ctx2.sh"
go PostToolUse sync Read
check "context joined in table order" "$(j 'd["hookSpecificOutput"]["additionalContext"]')" "c1

c2"
check "context carries the event name" "$(j 'd["hookSpecificOutput"]["hookEventName"]')" PostToolUse
check "systemMessage joined in table order" "$(j 'd["systemMessage"]')" "m1
m2"

# per-script timeout: the slow script is killed after its own 1 s, logged, and the next row still runs
# mutation: drop timeout= from communicate -> the run takes 5 s and the elapsed check fails
route "UserPromptSubmit sync * 1 slow.sh" "UserPromptSubmit sync * 5 ctx1.sh"
: > "$T/router.log"; t0=$(date +%s); go UserPromptSubmit sync ""; t1=$(date +%s)
check "timeout: router returns within 3 s" "$([ $((t1 - t0)) -le 3 ] && echo fast || echo slow)" fast
check "timeout: next row's context kept" "$(j 'd["hookSpecificOutput"]["additionalContext"]')" c1
check "timeout: slow script's output dropped" "$(printf '%s' "$out" | grep -c 'too late')" 0
check "timeout: logged" "$(grep -c 'UserPromptSubmit slow.sh timeout after 1s' "$T/router.log")" 1

# the matching scripts start together, as Claude Code starts one event's hooks today: two 1 s scripts take about 1 s
# mutation: join each thread right after starting it (one at a time) -> "parallel: two 1 s rows overlap" fails
# each stub stamps its start and end; the rows overlap when each starts before the other ends (no wall-clock bound)
stub nap1.sh 'cat >/dev/null; python3 -c "import time; print(time.time())" > "$T/nap1.start"; sleep 1; python3 -c "import time; print(time.time())" > "$T/nap1.end"; echo "{\"systemMessage\":\"n1\"}"'
stub nap2.sh 'cat >/dev/null; python3 -c "import time; print(time.time())" > "$T/nap2.start"; sleep 1; python3 -c "import time; print(time.time())" > "$T/nap2.end"; echo "{\"systemMessage\":\"n2\"}"'
route "Stop sync * 5 nap1.sh" "Stop sync * 5 nap2.sh"
export T; go Stop sync ""
check "parallel: two 1 s rows overlap (stamps written by the stubs)" "$(python3 -c 'import sys; t=sys.argv[1]; f=lambda n: float(open(t+"/"+n).read()); print("overlap" if f("nap1.start") < f("nap2.end") and f("nap2.start") < f("nap1.end") else "serial")' "$T")" overlap
check "parallel: results still in table order" "$(j 'd["systemMessage"]')" "n1
n2"

# crash: logged and skipped, the event still gets the other rows' output
route "SessionStart sync * 5 crash.sh" "SessionStart sync * 5 ctx1.sh"
: > "$T/router.log"; go SessionStart sync ""
check "crash: exit 0" "$rc" 0
check "crash: other rows' context kept" "$(j 'd["hookSpecificOutput"]["additionalContext"]')" c1
check "crash: logged with its exit code and stderr" "$(grep -c 'SessionStart crash.sh exit 1: boom' "$T/router.log")" 1
check "crash: nothing on stderr" "$err" ""

# missing script and malformed row: logged, skipped
route "SessionStart sync * 5 nosuch.sh" "SessionStart sync * five ctx2.sh" "SessionStart sync * 5 ctx1.sh"
: > "$T/router.log"; go SessionStart sync ""
check "missing script: other rows still run" "$(j 'd["hookSpecificOutput"]["additionalContext"]')" c1
check "missing script: logged" "$(grep -c 'SessionStart nosuch.sh cannot run' "$T/router.log")" 1
check "malformed row: logged" "$(grep -c 'malformed row 3' "$T/router.log")" 1

# matcher: "*" matches everything, a regex must match the whole tool_name
# mutation: re.search instead of re.fullmatch -> "MultiEdit does not match Write|Edit" fails
route "PostToolUse sync Write|Edit 5 mark.sh"
rm -f "$T/marked"; go PostToolUse sync MultiEdit
check "matcher: MultiEdit does not match Write|Edit" "$([ -e "$T/marked" ] && echo ran || echo skipped)" skipped
rm -f "$T/marked"; go PostToolUse sync Edit
check "matcher: Edit matches Write|Edit" "$([ -e "$T/marked" ] && echo ran || echo skipped)" ran
route "PostToolUse sync Bash 5 mark.sh"
rm -f "$T/marked"; go PostToolUse sync Read
check "matcher: Read does not reach a Bash row" "$([ -e "$T/marked" ] && echo ran || echo skipped)" skipped

# kind: async rows run under async only and their output is discarded; sync rows do not run under async
route "PostToolUse async * 5 mark.sh" "PostToolUse async * 5 ctx1.sh" "PostToolUse sync * 5 ctx2.sh"
rm -f "$T/marked"; go PostToolUse async Bash
check "async: async row ran" "$([ -e "$T/marked" ] && echo ran || echo skipped)" ran
check "async: no output" "$out" ""
go PostToolUse sync Bash
check "sync: async rows left out" "$(j 'd["hookSpecificOutput"]["additionalContext"]')" c2

# every script gets --scoped and the same stdin bytes
route "Stop sync * 5 args.sh"
go Stop sync ""
check "script gets --scoped" "$(cat "$T/args.seen")" --scoped
check "script gets the same stdin" "$(cat "$T/stdin.seen")" "$(cat "$T/in.json")"

# plain stdout: context on SessionStart, dropped (and logged) on Stop
route "SessionStart sync * 5 plain.sh" "Stop sync * 5 plain.sh"
go SessionStart sync ""
check "plain stdout on SessionStart becomes context" "$(j 'd["hookSpecificOutput"]["additionalContext"]')" "plain words"
: > "$T/router.log"; go Stop sync ""
check "plain stdout on Stop: no output" "$out" ""
check "plain stdout on Stop: logged" "$(grep -c 'plain output dropped' "$T/router.log")" 1

# bad matcher regex: logged and that row skipped; the other rows of the same event still run and a deny still wins
# mutation: drop the re.compile check in rows() -> re.error escapes and the deny is lost -> "bad matcher: deny kept" fails
route "PreToolUse sync Bash( 5 mark.sh" "PreToolUse sync * 5 deny.sh" "PreToolUse sync * 5 ctx1.sh"
rm -f "$T/marked"; : > "$T/router.log"; go PreToolUse sync Bash
check "bad matcher: deny kept" "$(j 'd["hookSpecificOutput"]["permissionDecision"]')" deny
check "bad matcher: row skipped" "$([ -e "$T/marked" ] && echo ran || echo skipped)" skipped
check "bad matcher: logged" "$(grep -c 'bad matcher' "$T/router.log")" 1

# no matching row, garbage stdin, no arguments: exit 0, nothing printed
route "Stop sync * 5 block1.sh"
go SessionStart sync ""
check "no row: nothing printed" "$out|$rc" "|0"
echo 'not json' | "$ROUTER" PreToolUse sync > "$T/out" 2>&1; rc=$?
check "garbage stdin: exit 0, nothing printed" "$(cat "$T/out")|$rc" "|0"
"$ROUTER" < /dev/null > "$T/out" 2>&1; rc=$?
check "no arguments: exit 0, nothing printed" "$(cat "$T/out")|$rc" "|0"

echo "hook-router: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
