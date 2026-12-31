#!/usr/bin/env bash
# PreToolUse(AskUserQuestion): deny the dialog where the user cannot answer it at a terminal
# (spec docs/superpowers/specs/2026-11-19-remote-discord-only-design.md §3; plan Task 8). Checked in this order:
#   1. payload agent_id, TC_ROLE=worker, or a teammate (the Claude process argv holds --agent-id, or the pane's @tc_teammate is 1)
#        -> deny, "ask the lead with SendMessage; the user is not at your window"
#   1b. TC_DESK_LEAD non-empty (the engine's on-demand lead: nobody is ever at its window) -> deny, with or without a marker,
#             'the user is remote: ask with tmux-ctl engine ask --lead "<question>" --option <a> --option <b>'
#           (with TC_DESK=0: the reply-tool text of 2). No marker is written.
#   2. AGENT_BOARD_LEAD=1 with its own marker <state>/remote/<session id>
#        -> deny, "the user is remote: ask in Discord as a numbered list with the reply tool"
#   2b. AGENT_BOARD_LEAD=1 with no marker of its own, when the project's discord dir (DISCORD_STATE_DIR, else the tmux session of
#        TMUX_PANE under <TC_STATE or ~/.local/state/agent-board>/discord/) holds last-user-message.json within 43200 s and no typed
#        prompt (origin.kind "human") in the lead's transcript is newer than its ts -> deny, same text as 2. Never writes the marker.
#   3. no role and any marker under <state>/remote/ with mtime within 43200 s (12 h)
#        -> deny, "the user is remote: write the question as plain text and end your turn; it reaches Discord as a Needs you item"
#   1c. AGENT_BOARD_THINKER=1 (after 1; a helper does not inherit it (probe 2026-12-23), the order is a guard) -> deny always, no marker:
#           "ask in the thread as a numbered list with tmux-ctl discord send, then end your turn". No marker is written.
# Otherwise exit 0, no output. Deny = exit 2 with the text on stderr. Any error fails open.
# PreToolUse(mcp__plugin_discord_discord__reply), spec docs/superpowers/specs/2026-12-15-s4-a-discord-formatter-design.md: tool_name
# decides first. The reply's text goes through board/discord_shape.py check (caps "reply"); out of shape -> deny with
# discord_shape.note (each problem and its fix), counted per text hash in <TC_STATE or ~/.local/state/agent-board>/discord/sent-state.json;
# the third send of the same text passes (forced). Every role is checked (lead and agents, remote or not). DISCORD_SHAPE_CHECK=0
# turns only this check off; REMOTE_ASK_GUARD=0 turns off both. Any error allows the reply. Each allowed reply (passed or forced) is one
# row of discord/sent.jsonl (discord_shape.log_sent, never the text); a refused send writes none.
#
# Transcript branch (lead decision; the active writer of the marker until remote-marker.sh is registered, lead ruling F13): for a lead the
# guard reads payload.transcript_path and takes the last non-sidechain, non-meta-without-origin "user" row that is not a tool result.
# origin {kind: channel, server: plugin:discord:discord} -> the lead is remote: write/touch the marker. origin.kind "human" (a prompt
# typed at the terminal; real rows: {"origin": {"kind": "human"}, "promptSource": "typed", "turnOrigin": "human"}) -> remove the marker.
# The relay's startup prompt (origin human, text "Read <doc> and continue from where the previous session left off.") is not typed: it leaves the marker
# and does not count as a newer typed prompt in 2b. Every other user row leaves it: teammate messages are rows with no origin whose text starts "Another Claude session sent a message:\n
# <teammate-message" (17 of 17 in the real lead transcript 78659598), task notifications carry origin.kind "task-notification". Unreadable
# transcript: change nothing, the marker file decides. (Deviation from spec §3's letter, F14: teammate/task/cross-session prompts keep
# the marker.) Cost: the marker is only refreshed when a dialog is attempted.
# Kill switch: REMOTE_ASK_GUARD=0. --scoped (the plugin registration) is accepted and changes nothing.
# Test seam: REMOTE_GUARD_ARGS, when set (even empty), stands in for `ps -o args=` of the Claude process.
#
# Hook-process probe (2026-11-19): scratch `claude -p "run the bash command: echo hi" --settings <tmp>` whose PreToolUse(Bash) hook
# ran `env | cut -d= -f1`, `ps -o args= -p $PPID` and `cat` of its stdin. In the hook process: CLAUDE_PID, CLAUDECODE and TMUX are set;
# TMUX_PANE, AGENT_BOARD_LEAD and TC_ROLE are not (the probe unset CLAUDE_PID and TMUX_PANE in the parent, so CLAUDE_PID is set by claude
# itself; TMUX_PANE absent only because it was unset). $PPID args: `claude -p run the bash command: echo hi --settings …`.
# Payload keys: cwd, effort, hook_event_name, permission_mode, prompt_id, session_id, tool_input, tool_name, tool_use_id, transcript_path
# (no agent_id: a top-level session). A teammate cannot be reproduced in a scratch session: teammate detection rests on the payload's
# agent_id and the Claude argv `--agent-id` (seen with `ps` from a teammate's Bash tool: …/2.1.328 --agent-id c-t8@session-78659598 …) and @tc_teammate.
[[ "$REMOTE_ASK_GUARD" == 0 ]] && { cat >/dev/null; exit 0; }
input=$(cat) || exit 0
HOOK_PAYLOAD="$input" GUARD_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)" exec python3 -I - <<'PY'
import json, os, re, subprocess, sys, time
from datetime import datetime
TM = "ask the lead with SendMessage; the user is not at your window"
PEER = "the user is remote: write the question as plain text and end your turn; it reaches Discord as a Needs you item"
REPLY = "the user is remote: ask in Discord as a numbered list with the reply tool"
THINKER = "ask in the thread as a numbered list with tmux-ctl discord send, then end your turn"
ENGINE = 'the user is remote: ask with tmux-ctl engine ask --lead "<question>" --option <a> --option <b>'
env = os.environ

def deny(text):
    sys.stderr.write(text + "\n")
    sys.exit(2)

def is_teammate():
    if "REMOTE_GUARD_ARGS" in env:
        args = env["REMOTE_GUARD_ARGS"]
    else:
        try:
            pid = env.get("CLAUDE_PID") or str(os.getppid())
            args = subprocess.run(["ps", "-o", "args=", "-p", pid], capture_output=True, text=True, timeout=3).stdout
        except Exception:
            args = ""
    if "--agent-id" in args:
        return True
    pane, tmux = env.get("TMUX_PANE"), env.get("TMUX")
    if pane and tmux:
        tb = env.get("TC_TMUX") or os.path.join(env.get("HOME", ""), ".local/bin/tmux")
        if not os.access(tb, os.X_OK):
            tb = "tmux"
        try:
            r = subprocess.run([tb, "-S", tmux.split(",")[0], "display", "-p", "-t", pane, "#{@tc_teammate}"],
                               capture_output=True, text=True, timeout=3)
            return r.stdout.strip() == "1"
        except Exception:
            return False
    return False

def last_user_row(path):
    """The last non-sidechain user row that is not a tool result (and not a meta row without an origin), or None."""
    with open(path, "rb") as f:
        f.seek(0, 2)
        size = f.tell()
        f.seek(max(0, size - 4 * 1024 * 1024))
        data = f.read().decode("utf-8", "replace")
    for line in reversed(data.splitlines()):
        try:
            r = json.loads(line)
        except Exception:
            continue
        if not isinstance(r, dict) or r.get("type") != "user" or r.get("isSidechain"):
            continue
        c = (r.get("message") or {}).get("content")
        if isinstance(c, list) and any(isinstance(b, dict) and b.get("type") == "tool_result" for b in c):
            continue
        if r.get("isMeta") and not r.get("origin"):
            continue
        return r
    return None

STARTUP = re.compile(r"^Read \S.* and continue from where the previous session left off\.$")

def is_startup_prompt(r):
    """The relay's startup prompt (board/sessions.py) arrives as an origin-human row; it is not a typed prompt."""
    c = (r.get("message") or {}).get("content")
    if isinstance(c, list):
        c = "".join(b.get("text", "") for b in c if isinstance(b, dict) and b.get("type") == "text")
    return isinstance(c, str) and STARTUP.match(c.strip()) is not None

def discord_dir():
    dd = env.get("DISCORD_STATE_DIR")
    if dd:
        return dd
    pane, tmux = env.get("TMUX_PANE"), env.get("TMUX")
    if not (pane and tmux):
        return None
    tb = env.get("TC_TMUX") or os.path.join(env.get("HOME", ""), ".local/bin/tmux")
    if not os.access(tb, os.X_OK):
        tb = "tmux"
    def q(fmt):
        return subprocess.run([tb, "-S", tmux.split(",")[0], "display", "-p", "-t", pane, fmt],
                              capture_output=True, text=True, timeout=3).stdout.strip()
    name = q("#{?session_group,#{session_group},#{session_name}}")
    if name.endswith("-bg"):
        name = name[:-3]
    if not name:
        return None
    base = env.get("TC_STATE") or os.path.join(env.get("HOME", ""), ".local/state/agent-board")
    return os.path.join(base, "discord", name)

def _ts(s):
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()
    except Exception:
        return None

def recent_remote(tp, ddir, now):
    """True when the bridge saw the user within 12 h and no typed terminal prompt in the transcript is newer."""
    try:
        if not ddir:
            return False
        with open(os.path.join(ddir, "last-user-message.json")) as f:
            ts = _ts(json.load(f).get("ts"))
        if ts is None or now - ts > 43200:
            return False
        if isinstance(tp, str) and tp:
            with open(tp, "rb") as f:
                f.seek(0, 2)
                size = f.tell()
                f.seek(max(0, size - 4 * 1024 * 1024))
                data = f.read().decode("utf-8", "replace")
            for line in data.splitlines():
                try:
                    r = json.loads(line)
                except Exception:
                    continue
                if not isinstance(r, dict) or r.get("type") != "user" or r.get("isSidechain"):
                    continue
                if (r.get("origin") or {}).get("kind") == "human" and not is_startup_prompt(r):
                    t = _ts(r.get("timestamp"))
                    if t is not None and t > ts:
                        return False
        return True
    except Exception:
        return False

REPLY_TOOL = "mcp__plugin_discord_discord__reply"

def reply_check(d):
    """S4 a: a Discord reply out of the message shape is denied with a note; the third send of the same text passes (forced).
    The rules are board/discord_shape.py (DISCORD_SHAPE_DIR stands in for the board dir in tests). Any error allows."""
    if env.get("DISCORD_SHAPE_CHECK") == "0":
        sys.exit(0)
    try:
        sys.path.insert(0, env.get("DISCORD_SHAPE_DIR") or os.path.join(env.get("GUARD_DIR", ""), "..", "..", "..", "board"))
        import discord_shape
        ti = d.get("tool_input") or {}
        text = ti.get("text") if isinstance(ti.get("text"), str) else ""
        files = ti.get("files") if isinstance(ti.get("files"), list) else []
        r = discord_shape.check(text, caps="reply", files=files)
        h = discord_shape.text_hash(text)
        n = discord_shape.refusals(h)
        if r["ok"] or n >= 2:
            discord_shape.log_sent("reply", d.get("agent_id") or d.get("session_id") or "?", text, r["ok"], refusals=n, forced=not r["ok"])
            discord_shape.forget_refusals(h)
            sys.exit(0)
        discord_shape.note_refusal(h)
        msg = discord_shape.note(r["problems"])
    except SystemExit:
        raise
    except Exception:
        sys.exit(0)
    deny(msg)

try:
    d = json.loads(env["HOOK_PAYLOAD"])
    if d.get("tool_name") == REPLY_TOOL:
        reply_check(d)
    if d.get("tool_name") != "AskUserQuestion":
        sys.exit(0)
    sid = d.get("session_id")
    sid = sid if isinstance(sid, str) and re.fullmatch(r"[A-Za-z0-9_-]+", sid) else None
    state = env.get("TC_STATE") or "%s/tmux-ctl-%d" % ((env.get("TMPDIR") or "/tmp").rstrip("/") or "/tmp", os.getuid())
    rdir = os.path.join(state, "remote")
    marker = os.path.join(rdir, sid) if sid else None
    role = False
    if d.get("agent_id") or env.get("TC_ROLE") == "worker" or is_teammate():
        deny(TM)
    if env.get("AGENT_BOARD_THINKER") == "1":   # a thinker: the user answers in its Discord thread, never at a dialog
        deny(THINKER)
    if env.get("TC_DESK_LEAD"):   # the engine's on-demand lead: never a dialog; its question goes through the engine
        deny(REPLY if env.get("TC_DESK") == "0" else ENGINE)
    if env.get("AGENT_BOARD_LEAD") == "1":
        role = True
        tp = d.get("transcript_path")
        if marker and isinstance(tp, str) and tp:
            try:
                r = last_user_row(tp)
            except Exception:
                r = None
            if r is not None:
                o = r.get("origin") or {}
                if o.get("kind") == "channel" and o.get("server") == "plugin:discord:discord":
                    os.makedirs(rdir, exist_ok=True)
                    with open(marker, "a"):
                        pass
                    os.utime(marker, None)
                elif o.get("kind") == "human" and not is_startup_prompt(r):   # positive evidence of a typed prompt; every other row (the relay startup prompt too) leaves the marker
                    try:
                        os.remove(marker)
                    except FileNotFoundError:
                        pass
        if marker and os.path.exists(marker):
            deny(REPLY)
        if recent_remote(tp, discord_dir(), time.time()):
            deny(REPLY)
        sys.exit(0)
    now = time.time()
    try:
        for n in os.listdir(rdir):
            try:
                if now - os.path.getmtime(os.path.join(rdir, n)) <= 43200:
                    deny(PEER)
            except OSError:
                continue
    except OSError:
        pass
except SystemExit:
    raise
except Exception:
    sys.exit(0)
sys.exit(0)
PY
