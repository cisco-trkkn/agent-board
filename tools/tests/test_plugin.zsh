# test_plugin.zsh — the session-only agent-board plugin in claude/plugin/.
# Probe: a temp copy of the repo's bin/_ab_claude.zsh + claude/ gets one extra UserPromptSubmit hook that
# touches $AB_PROBE_MARKER. The real hooks never write markers. Nothing is written to ~/.claude or this repo.
source "${0:A:h}/lib.zsh"
R="${0:A:h:h:h}"; P="$R/claude/plugin"
tt_setup claude
export AB_PROBE_MARKER=

# 1. manifests load (plugin validate when available)
manifests() {
  if command -v claude >/dev/null 2>&1 && claude plugin validate --help >/dev/null 2>&1; then
    claude plugin validate "$P" >/dev/null 2>&1
  else
    python3 -c 'import json,sys; [json.load(open(f)) for f in sys.argv[1:]]' "$P/.claude-plugin/plugin.json" "$P/hooks/hooks.json"
  fi
}
check "plugin manifests valid" manifests
check "plugin.json name is agent-board" test "$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["name"])' "$P/.claude-plugin/plugin.json" 2>/dev/null)" = agent-board
# registered <event> <kind> <matcher> <timeout> <script>: <script> runs on <event> exactly once, either from a direct
# hooks.json entry (matcher, "${CLAUDE_PLUGIN_ROOT}/scripts/<script>" --scoped, timeout, async for kind async; no
# matcher counts as *) or through the router (hooks.json registers hook-router.py for <event> <kind> and
# hook-routes.tsv has the row). Both at once is a double run and fails.
registered() { python3 - "$P/hooks/hooks.json" "$P/scripts/hook-routes.tsv" "$@" <<'PY'
import json, sys
hj, tsv, ev, kind, matcher, timeout, script = sys.argv[1:]
entries = json.load(open(hj))["hooks"].get(ev, [])
# every direct registration of the script in this event counts, whatever its matcher, timeout or kind
direct = [(e.get("matcher") or "*", h) for e in entries for h in e["hooks"]
          if h["command"] == '"${CLAUDE_PLUGIN_ROOT}/scripts/%s" --scoped' % script
          and (e.get("matcher") or "*") == matcher]
router = [h for e in entries for h in e["hooks"] if h["command"] == '"${CLAUDE_PLUGIN_ROOT}/scripts/hook-router.py" %s %s' % (ev, kind)]
rows = [l.split() for l in open(tsv) if l.strip() and not l.lstrip().startswith("#")]
via_router = [r for r in rows if r[0] == ev and r[4] == script] if router else []
registrations = len(direct) + len(via_router)
assert registrations == 1, ("registrations", direct, via_router)
if direct:
    m, h = direct[0]
    assert m == matcher and h.get("timeout") == int(timeout) and bool(h.get("async")) == (kind == "async"), direct[0]
else:
    assert len(router) == 1 and via_router[0] == [ev, kind, matcher, timeout, script], (router, via_router)
    # the router entry must reach every row of its event and kind: matcher * or none, and a timeout covering the largest row
    rentry = [e for e in entries if router[0] in e["hooks"]][0]
    assert rentry.get("matcher") in (None, "*"), ("router matcher", rentry.get("matcher"))
    top = max(int(r[3]) for r in rows if r[0] == ev and r[1] == kind)
    assert router[0].get("timeout", 0) >= top, ("router timeout", router[0].get("timeout"), top)
PY
}
check "hooks.json commands are the router or a --scoped script under CLAUDE_PLUGIN_ROOT/scripts" python3 - "$P/hooks/hooks.json" <<'PY'
import json, re, sys
d = json.load(open(sys.argv[1]))["hooks"]
for ev, v in d.items():
    for e in v:
        for h in e["hooks"]:
            c = h["command"]
            ok = c == '"${CLAUDE_PLUGIN_ROOT}/scripts/hook-router.py" %s %s' % (ev, "async" if h.get("async") else "sync") \
                or re.fullmatch(r'"\$\{CLAUDE_PLUGIN_ROOT\}/scripts/[a-z-]+\.sh" --scoped', c)
            assert ok, c
PY
check "hook-router.py is executable" test -x "$P/scripts/hook-router.py"
check "hooks.json registers the one entry module, which registers agent-status, team-band, usage-gauges, kill-guard, bash-mirror and artifact-register" python3 - "$P/hooks/hooks.json" "$P" <<'PY'
import json, os, sys
d = json.load(open(sys.argv[1]))
assert d["modules"] == ["../mods/index.js"], d.get("modules")
mods = os.path.join(os.path.dirname(sys.argv[1]), "..", "mods")
for m in ("index.js", "agent-status.js", "team-band.js", "usage-gauges.js", "kill-guard.js", "bash-mirror.js", "artifact-register.js", "lib/env.js"):
    assert os.path.isfile(os.path.join(mods, m)), m
idx = open(os.path.join(mods, "index.js")).read()
assert "./agent-status.js" in idx and "./team-band.js" in idx and "./usage-gauges.js" in idx
for m in ("kill-guard", "bash-mirror", "artifact-register"):
    assert "from './%s.js'" % m in idx, m
PY
check "engine-hold runs first on PreToolUse (first hooks.json entry, or first PreToolUse row of the table)" python3 - "$P/hooks/hooks.json" "$P/scripts/hook-routes.tsv" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))["hooks"]["PreToolUse"]
first = d[0]["hooks"][0]["command"]
if first.endswith("/scripts/hook-router.py\" PreToolUse sync"):
    rows = [l.split() for l in open(sys.argv[2]) if l.strip() and not l.lstrip().startswith("#")]
    assert [r for r in rows if r[0] == "PreToolUse"][0] == ["PreToolUse", "sync", "*", "10", "engine-hold.sh"]
else:
    assert d[0] == {"matcher": "*", "hooks": [{"type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/engine-hold.sh\" --scoped", "timeout": 10}]}, d[0]
PY
check "engine-hold: PreToolUse *, timeout 10"                       registered PreToolUse sync '*' 10 engine-hold.sh
check "kill-guard: PreToolUse Bash, timeout 10"                     registered PreToolUse sync Bash 10 kill-guard.sh
check "agent-name-guard: PreToolUse Agent, timeout 10"              registered PreToolUse sync Agent 10 agent-name-guard.sh
check "plan-handoff-guard: PreToolUse AskUserQuestion, timeout 10"  registered PreToolUse sync AskUserQuestion 10 plan-handoff-guard.sh
check "remote-ask-guard: PreToolUse AskUserQuestion, timeout 10"    registered PreToolUse sync AskUserQuestion 10 remote-ask-guard.sh
check "hooks.json registers remote-ask-guard for the Discord reply tool" python3 - "$P/hooks/hooks.json" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))["hooks"]["PreToolUse"]
ent = [e for e in d if e["matcher"] == "mcp__plugin_discord_discord__reply"]
want = {"matcher": "mcp__plugin_discord_discord__reply", "hooks": [{"type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/remote-ask-guard.sh\" --scoped", "timeout": 10}]}
assert ent == [want], ent
assert d[0]["matcher"] == "*" and d.index(want) == 1, d
PY
check "the retired sdd-call-guard is gone: no script, no hooks.json or plugin.json mention" zsh -c '! test -e "$1/scripts/sdd-call-guard.sh" && ! grep -q sdd-call-guard "$1/hooks/hooks.json" "$1/.claude-plugin/plugin.json"' _ "$P"
check "agent-name-guard.sh is executable" test -x "$P/scripts/agent-name-guard.sh"
check "context-inject: SessionStart, timeout 5"                     registered SessionStart sync '*' 5 context-inject.sh
check "discord-env-scrub: SessionStart, timeout 5"                  registered SessionStart sync '*' 5 discord-env-scrub.sh
check "context-recall is gone: no script, no hook-routes row" zsh -c '! test -e "$1/scripts/context-recall.sh" && ! grep -q "context-recall\.sh" "$1/scripts/hook-routes.tsv"' _ "$P"
check "context-recall-file: PostToolUse Read|Edit|Write|Grep|Glob, timeout 5, sync" registered PostToolUse sync 'Read|Edit|Write|Grep|Glob' 5 context-recall-file.sh
check "context-recall-file.sh is executable" test -x "$P/scripts/context-recall-file.sh"
check "handoff-arm: PostToolUse Write|Edit|MultiEdit, timeout 5, sync" registered PostToolUse sync 'Write|Edit|MultiEdit' 5 handoff-arm.sh
check "handoff-arm.sh is executable" test -x "$P/scripts/handoff-arm.sh"
check "shutdown-record: PostToolUse SendMessage, timeout 5, sync"   registered PostToolUse sync SendMessage 5 shutdown-record.sh
check "spec-boundary-nudge: PostToolUse TaskUpdate, timeout 5, sync" registered PostToolUse sync TaskUpdate 5 spec-boundary-nudge.sh
check "teammate-remind: PostToolUse *, timeout 5, sync"             registered PostToolUse sync '*' 5 teammate-remind.sh
check "bash-mirror: PostToolUse Bash, timeout 5, async"             registered PostToolUse async Bash 5 bash-mirror.sh
check "worktree-sweep: PostToolUse Bash, timeout 5, async"          registered PostToolUse async Bash 5 worktree-sweep.sh
check "artifact-register: PostToolUse writes and docs tools, timeout 5, async" registered PostToolUse async 'Write|Edit|MultiEdit|Artifact|mcp__claude_ai_Claude_Docs__batch|mcp__claude_ai_Claude_Docs__create|mcp__claude_ai_Claude_Docs__update' 5 artifact-register.sh
check "bash-mirror: PostToolUseFailure Bash, timeout 5, async"      registered PostToolUseFailure async Bash 5 bash-mirror.sh
check "lead-stop-guard: Stop, timeout 10"                           registered Stop sync '*' 10 lead-stop-guard.sh
check "teammate-stop: Stop, timeout 5"                              registered Stop sync '*' 5 teammate-stop.sh
check "teammate-remind: Stop, timeout 5"                            registered Stop sync '*' 5 teammate-remind.sh
check "context-size-guard: UserPromptSubmit, timeout 10"              registered UserPromptSubmit sync '*' 10 context-size-guard.sh
check "context-size-guard: PostToolUse SendMessage|Agent, timeout 10" registered PostToolUse sync 'SendMessage|Agent' 10 context-size-guard.sh
check "context-size-guard: Stop, timeout 10"                          registered Stop sync '*' 10 context-size-guard.sh
check "spawn-record: PostToolUse Agent, timeout 5, async"           registered PostToolUse async Agent 5 spawn-record.sh
check "revise-claude-md-nudge: Stop, timeout 10"                    registered Stop sync '*' 10 revise-claude-md-nudge.py
check "revise-claude-md-nudge.py is executable and claude/hooks links to it" zsh -c '[[ -x $1/claude/plugin/scripts/revise-claude-md-nudge.py && -L $1/claude/hooks/revise-claude-md-nudge.py && $(readlink $1/claude/hooks/revise-claude-md-nudge.py) == ../plugin/scripts/revise-claude-md-nudge.py ]]' _ "$R"
check "shutdown-record.sh and lead-stop-guard.sh are executable" test -x "$P/scripts/shutdown-record.sh" -a -x "$P/scripts/lead-stop-guard.sh"
check "settings.json no longer registers hooks (no double run)" python3 -c 'import json,sys; assert "hooks" not in json.load(open(sys.argv[1]))' "$R/claude/session-settings.json"
check "legacy hook paths are symlinks into the plugin" zsh -c 'cd "$1/claude/hooks" && for n in kill-guard bash-mirror artifact-register worktree-sweep context-size-guard spawn-record; do [[ -L $n.sh && $(readlink $n.sh) == ../plugin/scripts/$n.sh && -x $n.sh ]] || exit 1; done' _ "$R"
check "spec-boundary-nudge.sh is executable and claude/hooks links to it" zsh -c '[[ -x $1/claude/plugin/scripts/spec-boundary-nudge.sh && -L $1/claude/hooks/spec-boundary-nudge.sh && $(readlink $1/claude/hooks/spec-boundary-nudge.sh) == ../plugin/scripts/spec-boundary-nudge.sh ]]' _ "$R"
check "superpowers-hook.sh stays in claude/hooks (regular file)" test -f "$R/claude/hooks/superpowers-hook.sh" -a ! -L "$R/claude/hooks/superpowers-hook.sh"
check "plugin ships skills and agents" zsh -c 'cd "$1" && for f in skills/tmux-orchestrator/SKILL.md skills/handoff/SKILL.md skills/handoff/agents/openai.yaml agents/effort-low.md agents/effort-medium.md agents/effort-high.md; do [[ -s $f ]] || exit 1; done' _ "$P"

# the per-session file must not share a name with main's tracked mirror of the user's global settings (claude/settings.json):
# the launcher loads session-settings.json and never the mirror
check "session settings file is session-settings.json; claude/settings.json (the global mirror) is not used" zsh -c 'source "$1/bin/_ab_claude.zsh"; [[ -f $1/claude/session-settings.json && "$(ab_claude_args)" == *"--settings ${(q)AB_REPO}/claude/session-settings.json "* && "$(ab_claude_args)" != *claude/settings.json* ]]' _ "$R"

# 2. no absolute home paths
# (claude/settings.json and claude/staged/ are the author's own global config mirror, not shipped to agent-board sessions)
check "no /Users/ under claude/" test -z "$(grep -rn '/Users/' "$R/claude/" --exclude=settings.json --exclude-dir=staged --exclude-dir=__pycache__ 2>/dev/null)"
check "ab_claude_args loads the plugin" zsh -c 'source "$1/bin/_ab_claude.zsh"; [[ "$(ab_claude_args)" == *"--plugin-dir ${(q)AB_REPO}/claude/plugin"* ]]' _ "$R"

H="$P/skills/handoff/SKILL.md"
check "handoff skill is model-invocable (no disable-model-invocation)" zsh -c '! sed -n "1,/^---$/{/^---$/!p;}" "$1" | grep -q "^disable-model-invocation"' _ "$H"
check "handoff: engine swap is self-started" grep -qF 'An engine swap is self-started: a turn that starts with the line [Engine] context swap: run agent-board:handoff (engine swap, no confirm) never asks.' "$P/skills/handoff/SKILL.md"
check "handoff: engine swap skips the relay" grep -qF -- '- **Engine swap:** skip the relay.' "$P/skills/handoff/SKILL.md"
check "engine-queue: watchdog lines section" grep -qF "## Lines from the engine's watchdog" "$P/skills/engine-queue/SKILL.md"
check "skills: no [Watch] line left" zsh -c '! grep -rqF "[Watch]" "$1/skills"' _ "$P"
check "new-bot skill: spare add, the invite number, no token by Claude" zsh -c 'for s in "tmux-ctl discord spare add" 2252109051440192 "Claude never solves a captcha, never reads or types a token and never uses the clipboard for it" TC_STATE; do grep -qF -- "$s" "$1" || exit 1; done' _ "$P/skills/new-bot/SKILL.md"

# 3. headless probe
if ! command -v claude >/dev/null 2>&1; then
  print -r -- "skip - no claude (headless probe)"
else
  mkprobe() {   # mkprobe <dest>: a repo copy whose plugin has the probe hook
    mkdir -p "$1/bin" && cp "$R/bin/_ab_claude.zsh" "$1/bin/" && cp -R "$R/claude" "$1/claude" || return 1
    python3 - "$1/claude/plugin/hooks/hooks.json" <<'PY'
import json, sys
f = sys.argv[1]; d = json.load(open(f))
d["hooks"]["UserPromptSubmit"] = [{"hooks": [{"type": "command", "command": "touch \"$AB_PROBE_MARKER\"", "timeout": 5}]}]
json.dump(d, open(f, "w"))
PY
  }
  work="$TT_DIR/work"; mkdir -p "$work" && git -C "$work" init -q
  runclaude() {   # runclaude <marker> <extra args...>
    local m="$1"; shift; rm -f "$m"
    ( cd "$work" && AB_PROBE_MARKER="$m" claude -p --model haiku "$@" "Reply with the single word ok." </dev/null >/dev/null 2>&1 )
  }
  mkprobe "$TT_DIR/repoA" || fail "probe: build copy"
  ( source "$TT_DIR/repoA/bin/_ab_claude.zsh"; print -r -- "$(ab_claude_args)" ) > "$TT_DIR/argsA"
  runclaude "$TT_DIR/mA" ${(Q)${(z)"$(<$TT_DIR/argsA)"}}
  check "probe: hook fires with ab_claude_args" test -e "$TT_DIR/mA"
  runclaude "$TT_DIR/mP"
  check "probe: plain claude -p does not fire it" test ! -e "$TT_DIR/mP"
  mv "$TT_DIR/repoA" "$TT_DIR/moved dir"
  ( source "$TT_DIR/moved dir/bin/_ab_claude.zsh"; print -r -- "$(ab_claude_args)" ) > "$TT_DIR/argsB"
  runclaude "$TT_DIR/mB" ${(Q)${(z)"$(<$TT_DIR/argsB)"}}
  check "probe: plugin copied elsewhere still fires (no .. paths)" test -e "$TT_DIR/mB"
fi

# 4. every skill/agent named in the lead and worker rules is shipped, superpowers, or marked "If installed"
check "orchestrator.md / worker.md skill names resolve" python3 - "$R" <<'PY'
import os, re, sys
r = sys.argv[1]; p = os.path.join(r, "claude/plugin")
bad = []
for f in ("orchestrator.md", "worker.md"):
    for n, line in enumerate(open(os.path.join(r, "claude", f)), 1):
        for ns, name in re.findall(r"`([a-z][a-z-]*):([a-z][a-z-]*)`", line):
            if ns == "superpowers-extended-cc": continue
            if ns == "agent-board" and os.path.exists(os.path.join(p, "skills", name, "SKILL.md")): continue
            if "If installed" in line: continue
            bad.append((f, n, ns + ":" + name))
        for name in ("task-observer", "gitlab-ci-loop", "subagent-driven-development-extras"):
            if "`" + name in line and "If installed" not in line and not re.search(r"(?i)(do not|don't) invoke", line): bad.append((f, n, name))
        if re.search(r"tmux-orchestrator|`/?handoff`", line) and "agent-board:" not in line:
            bad.append((f, n, "unprefixed plugin skill"))
        for name in re.findall(r"effort-(?:low|medium|high)", line):
            if not os.path.exists(os.path.join(p, "agents", name + ".md")): bad.append((f, n, name))
for b in bad: print("unresolved:", *b)
sys.exit(1 if bad else 0)
PY
tt_done
