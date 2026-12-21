#!/bin/bash
# tier: fast
# S4 c before/after inventory (spec docs/superpowers/specs/2026-12-15-s4-c-fewer-hooks-design.md, anti-goal "any hook
# silently lost"): every one of the 33 registrations of 2026-12-15 (20 in claude/plugin/hooks/hooks.json, 13 in the
# claude/settings.json mirror) is either one row of claude/plugin/scripts/hook-routes.tsv with the same event, matcher
# and timeout, or a listed deletion or duplicate; hooks.json registers only the router, 7 times; the deleted scripts
# are gone. Read-only: reads the checkout, writes nothing.
set -u
R="$(cd "$(dirname "$0")/../../.." && pwd)"
python3 - "$R" <<'PY'
import json, os, sys
R = sys.argv[1]
P = os.path.join(R, "claude/plugin")
fails = []
def check(name, ok):
    print(("PASS " if ok else "FAIL ") + name)
    if not ok:
        fails.append(name)

DOCS = "Write|Edit|MultiEdit|Artifact|mcp__claude_ai_Claude_Docs__batch|mcp__claude_ai_Claude_Docs__create|mcp__claude_ai_Claude_Docs__update"
# (source, event, kind, matcher, timeout, script, fate); fate: kept | deleted | dup (the same hook already in the plugin)
BEFORE = [
    ("plugin", "SessionStart", "sync", "*", 5, "context-inject.sh", "kept"),
    ("plugin", "SessionStart", "sync", "*", 5, "discord-env-scrub.sh", "kept"),
    ("plugin", "UserPromptSubmit", "sync", "*", 5, "context-recall.sh", "deleted"),
    ("plugin", "PreToolUse", "sync", "*", 10, "engine-hold.sh", "kept"),
    ("plugin", "PreToolUse", "sync", "Bash", 10, "kill-guard.sh", "kept"),
    ("plugin", "PreToolUse", "sync", "Agent", 10, "agent-name-guard.sh", "kept"),
    ("plugin", "PreToolUse", "sync", "AskUserQuestion", 10, "plan-handoff-guard.sh", "kept"),
    ("plugin", "PreToolUse", "sync", "AskUserQuestion", 10, "remote-ask-guard.sh", "kept"),
    ("plugin", "PostToolUse", "async", "Bash", 5, "bash-mirror.sh", "kept"),
    ("plugin", "PostToolUse", "async", "Bash", 5, "worktree-sweep.sh", "kept"),
    ("plugin", "PostToolUse", "sync", "Read|Edit|Write|Grep|Glob", 5, "context-recall-file.sh", "kept"),
    ("plugin", "PostToolUse", "async", DOCS, 5, "artifact-register.sh", "kept"),
    ("plugin", "PostToolUse", "sync", "Write|Edit|MultiEdit", 5, "handoff-arm.sh", "kept"),
    ("plugin", "PostToolUse", "sync", "SendMessage", 5, "shutdown-record.sh", "kept"),
    ("plugin", "PostToolUse", "sync", "TaskUpdate", 5, "spec-boundary-nudge.sh", "kept"),
    ("plugin", "PostToolUse", "sync", "*", 5, "teammate-remind.sh", "kept"),
    ("plugin", "Stop", "sync", "*", 10, "lead-stop-guard.sh", "kept"),
    ("plugin", "Stop", "sync", "*", 5, "teammate-stop.sh", "kept"),
    ("plugin", "Stop", "sync", "*", 5, "teammate-remind.sh", "kept"),
    ("plugin", "PostToolUseFailure", "async", "Bash", 5, "bash-mirror.sh", "kept"),
    ("mirror", "SessionStart", "sync", "*", 10, "task-observer-session-start.sh", "deleted"),
    ("mirror", "Stop", "sync", "*", 10, "revise-claude-md-nudge.py", "kept"),
    ("mirror", "Stop", "sync", "*", 600, "stop-revalidate-user-gates.sh", "deleted"),
    ("mirror", "Stop", "sync", "*", 600, "stop-wait-guard.sh", "deleted"),
    ("mirror", "Stop", "sync", "*", 10, "context-size-guard.sh", "kept"),
    ("mirror", "UserPromptSubmit", "sync", "*", 10, "context-size-guard.sh", "kept"),
    ("mirror", "PostToolUse", "async", "Bash", 5, "bash-mirror.sh", "dup"),
    ("mirror", "PostToolUse", "async", "Write|Edit|MultiEdit|Artifact", 5, "artifact-register.sh", "dup"),
    ("mirror", "PostToolUse", "sync", "TaskUpdate", 600, "post-task-complete-revalidate.sh", "deleted"),
    ("mirror", "PostToolUse", "sync", "SendMessage|Agent", 10, "context-size-guard.sh", "kept"),
    ("mirror", "PostToolUse", "async", "Agent", 5, "spawn-record.sh", "kept"),
    ("mirror", "PostToolUseFailure", "async", "Bash", 5, "bash-mirror.sh", "dup"),
    ("mirror", "PreToolUse", "sync", "Bash", 10, "kill-guard.sh", "dup"),
]
check("the before list has 33 registrations: 20 plugin, 13 mirror (count %d)" % len(BEFORE),
      len(BEFORE) == 33 and sum(b[0] == "plugin" for b in BEFORE) == 20)

rows = []
with open(os.path.join(P, "scripts/hook-routes.tsv")) as f:
    for line in f:
        if line.strip() and not line.lstrip().startswith("#"):
            ev, kind, matcher, timeout, script = line.split()
            rows.append((ev, kind, matcher, int(timeout), script))
kept = [b[1:6] for b in BEFORE if b[6] == "kept"]
# mutation: delete any kept row from hook-routes.tsv -> this check fails, naming the lost hook
for k in kept:
    check("kept: %s %s %s %s %s is one table row" % k, rows.count(k) == 1)
check("the table holds only kept hooks (%d rows for %d kept)" % (len(rows), len(kept)), sorted(rows) == sorted(kept))
gone = sorted({b[5] for b in BEFORE if b[6] == "deleted"})
for g in gone:
    check("deleted: %s has no row" % g, all(r[4] != g for r in rows))
for s in ("context-recall.sh",):
    check("deleted: plugin/scripts/%s is gone" % s, not os.path.exists(os.path.join(P, "scripts", s)))
for p in ("claude/hooks/task-observer-session-start.sh", "claude/hooks/tests/test-superpowers-hook.sh",
          "tools/tests/test_superpowers_hook.zsh"):
    check("deleted: %s is gone" % p, not os.path.exists(os.path.join(R, p)))
for r in rows:
    path = os.path.join(P, "scripts", r[4])
    check("row script %s exists and is executable" % r[4], os.path.isfile(path) and os.access(path, os.X_OK))

ROUTER = '"${CLAUDE_PLUGIN_ROOT}/scripts/hook-router.py" %s %s'
WANT = sorted([
    ("SessionStart", "*", ROUTER % ("SessionStart", "sync"), 10, False),
    ("UserPromptSubmit", "*", ROUTER % ("UserPromptSubmit", "sync"), 15, False),
    ("PreToolUse", "*", ROUTER % ("PreToolUse", "sync"), 50, False),
    ("PostToolUse", "*", ROUTER % ("PostToolUse", "sync"), 35, False),
    ("PostToolUse", "*", ROUTER % ("PostToolUse", "async"), 20, True),
    ("PostToolUseFailure", "*", ROUTER % ("PostToolUseFailure", "async"), 5, True),
    ("Stop", "*", ROUTER % ("Stop", "sync"), 40, False),
    # the Discord reply tool's matcher is not "*", so main's direct registration stays outside the router
    ("PreToolUse", "mcp__plugin_discord_discord__reply", '"${CLAUDE_PLUGIN_ROOT}/scripts/remote-ask-guard.sh" --scoped', 10, False),
])
hj = json.load(open(os.path.join(P, "hooks/hooks.json")))["hooks"]
got = sorted((ev, e.get("matcher") or "*", h["command"], h.get("timeout"), bool(h.get("async")))
             for ev, v in hj.items() for e in v for h in e["hooks"])
check("hooks.json: exactly the 7 router registrations and the Discord reply guard", got == WANT)
# each router registration's timeout covers its rows' timeouts run one after another (the worst case)
for ev, _m, cmd, t, a in [w for w in WANT if "hook-router.py" in w[2]]:
    total = sum(r[3] for r in rows if r[0] == ev and r[1] == ("async" if a else "sync"))
    check("%s %s: router timeout %d >= sum of row timeouts %d" % (ev, "async" if a else "sync", t, total), t >= total)
stub = os.path.join(R, "claude/hooks/superpowers-hook.sh")
check("superpowers-hook.sh is the no-op stub", os.path.isfile(stub) and "Retired by S4 c" in open(stub).read())
print("hook-inventory: %d failed" % len(fails))
sys.exit(1 if fails else 0)
PY
