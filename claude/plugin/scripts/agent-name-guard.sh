#!/usr/bin/env bash
# PreToolUse(Agent): in a dev lead, deny an Agent call that has no name, or a fork, so every agent the lead starts opens
# in its own ✦ window where the user can watch it. The lead marker AGENT_BOARD_LEAD=1 is exported only by
# bin/claude-orchestrator into the lead's own process (never the tmux session environment), so teammates and tmux-ctl agent
# workers are never checked. Kill switch: AGENT_NAME_GUARD=0. --scoped (the plugin registration) is
# accepted and changes nothing. Fail-open on any parse or runtime error.
# Thinker (AGENT_BOARD_THINKER=1, TC_THREAD=idea:<slug>): checked as for a lead, and a helper's name must also start with the
# thread's slug and a hyphen (<slug>-recon), so the helper's window and its owner show in the snapshot; the message gives that form.
[[ "$AGENT_NAME_GUARD" == 0 || ( "$AGENT_BOARD_LEAD" != 1 && "$AGENT_BOARD_THINKER" != 1 ) ]] && { cat >/dev/null; exit 0; }
slug=; [[ "$AGENT_BOARD_THINKER" == 1 && "$TC_THREAD" == idea:* ]] && slug=${TC_THREAD#idea:}
input=$(cat) || exit 0
verdict=$(printf '%s' "$input" | SLUG="$slug" python3 -I -c 'import json, os, sys
try:
    d = json.load(sys.stdin)
    ti = d.get("tool_input")
    if d.get("tool_name") != "Agent" or not isinstance(ti, dict):
        print("allow")
    else:
        n = ti.get("name")
        bad = not isinstance(n, str) or not n.strip() or ti.get("subagent_type") == "fork" or ti.get("isolation") == "remote"
        slug = os.environ.get("SLUG", "")
        if not bad and slug and not n.startswith(slug + "-"):
            print("slug")
        else:
            print("deny" if bad else "allow")
except Exception:
    print("allow")' 2>/dev/null) || exit 0
if [[ "$verdict" == slug ]]; then
  printf '%s\n' "A thinker's helper is named after its thread: the name must start with \"$slug-\", for example \"$slug-recon\". Give this agent that name (the Agent tool's name parameter)." >&2
  exit 2
fi
[[ "$verdict" == deny ]] || exit 0
printf '%s\n' "Give this agent a name (the Agent tool's name parameter) so it opens in its own ✦ window where the user can watch it. Dev leads never run agents hidden in the background: read-only lookups (Explore, web-fetch, claude-code-guide) and reviewers included. A fork (subagent_type \"fork\") or a remote agent (isolation \"remote\") is never allowed, named or not, because neither opens a window. If the teammate's window fails to spawn, retry once, then tell the user the error and wait; never fall back to an unnamed agent. (Kill switch for the user: AGENT_NAME_GUARD=0.)" >&2
exit 2
