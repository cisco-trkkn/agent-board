#!/usr/bin/env python3
"""panes: the engine's one pane snapshot. `tmux-ctl panes --json` prints it.

snapshot(project, *, tmux, ps_text, now, state_dir, home, status_dir=None, caps=None, discord_dir=None, holder=None)
  -> {"ts", "project", "limit_hold", "awake_live", "discord_token", "discord_held", "panes", "runs"}
One Pane row per Claude pane of the project's main session and `<project>-bg`, from paneclass (state), the agent-status
records (session id, gone panes), the status-line tap (tokens), ctxsize (transcript fallback) and one `ps` sample.
Every input is a parameter: tmux(*args) -> stdout, ps_text the output of overview.PS_ARGV. Row fields: see the plan's
Global Constraints (docs/superpowers/plans/2026-12-04-s1-engine-owns-panes.md). `runs` is filled by Task 5.
CLI: panes.py --project P --json
"""
import argparse
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))  # python3 -I does not add the script dir
import ctxsize, overview, paneclass, planview, tc_env, usage  # noqa: E402
from redact import redact  # noqa: E402

SEP = "\t"
LIST_FMT = SEP.join(["#{pane_id}", "#{session_name}", "#{window_name}", "#{pane_index}", "#{pane_pid}", "#{pane_current_command}",
                     "#{pane_current_path}", "#{@tc_agent}", "#{window_bell_flag}", "#{pane_dead}", "#{@tc_thread}"])
LEAD_WINDOWS = ("claude", "claude-next")
TEAMMATE_PREFIX = "✦ "
CHANNEL = "plugin:discord@claude-plugins-official"
CAPS_FILE = Path(__file__).resolve().parent.parent / "docs" / "superpowers" / "run-caps.json"
DEFAULT_CAPS = {"default_s": 900, "caps": [
    {"match": "node --test", "cap_s": 360}, {"match": "npm test", "cap_s": 360},
    {"match": "unittest discover -s board/tests", "cap_s": 1080},
    {"match": "tools/tests/all.zsh", "cap_s": 1620}, {"match": "tools/tests/run-all.zsh", "cap_s": 1620}]}
_caps_logged = set()
# the Discord plugin's launchers (moved from the former discord watchdog's _is_server/DC_BUN, same logic)
DC_BUN = re.compile(r"\bbun run\b.*\bstart\b|\bbun\b.*\bserver\.ts\b|\bnode\b.*(?:^|[ /])server\.ts\b")
TAIL_BYTES = 256 * 1024
LIMIT_HOLD_S = 30 * 60   # how long a usage-limit line with no readable reset holds
REPORT_CHARS = 120


def _is_discord_server(cmd):
    if "discord-mcp-stub.js" in cmd:   # a stub is not a live channel
        return False
    return "discord-mcp-launch" in cmd or ("/discord/" in cmd and bool(DC_BUN.search(cmd)))


def mcp_discord(procs, subtree):
    """`none` without a claude started with the discord channel, `connected` with a plugin server below it, else `disconnected`."""
    chan = [p for p in subtree if overview._is_claude(procs[p]["cmd"])
            and (CHANNEL in procs[p]["cmd"].split() or f"--channels={CHANNEL}" in procs[p]["cmd"].split())]
    if not chan:
        return "none"
    kids = overview._kids(procs)
    for c in chan:
        if any(_is_discord_server(procs[d]["cmd"]) for d in overview._subtree(c, kids) if d != c):
            return "connected"
    return "disconnected"


def _list_panes(tmux, session):
    rows = []
    for line in str(tmux("list-panes", "-s", "-t", f"={session}", "-F", LIST_FMT) or "").splitlines():
        f = line.split(SEP)
        if len(f) in (10, 11) and f[4].isdigit():   # the 11th, the window's @tc_thread, is absent from a 10-field line
            rows.append({"pane": f[0], "session": f[1], "window": f[2], "pid": int(f[4]), "cmd": f[5], "cwd": f[6],
                         "agent": f[7] == "1", "dead": f[9] == "1", "thread": (f[10] if len(f) == 11 else "") or None})
    return rows


def _screen(tmux, pane, lines=40):
    rows = [l.rstrip() for l in str(tmux("capture-pane", "-p", "-J", "-t", pane, "-S", f"-{lines}") or "").splitlines()]
    while rows and not rows[-1]:
        rows.pop()
    return rows


def _is_job(state_dir, session, window):
    """The launch file tmux-ctl agent wrote (<state>/agents/<session>-<window>.zsh) carries ENGINE_JOB= for an engine job."""
    f = Path(state_dir) / "agents" / f"{re.sub(r'[^A-Za-z0-9._-]', '_', session)}-{window}.zsh"
    try:
        return "ENGINE_JOB=" in f.read_text()
    except OSError:
        return False


def _role(row, main, state_dir):
    if row["window"].startswith(TEAMMATE_PREFIX):
        return "teammate"
    if row["thread"] and not row["agent"]:   # a keyed job's or worker's window carries @tc_thread too
        return "thinker"
    if row["agent"]:
        return "job" if _is_job(state_dir, row["session"], row["window"]) else "worker"
    if row["session"] == main and row["window"] in LEAD_WINDOWS:
        return "lead"
    return None


def _team_members(home):
    """[(lead session id, member name, tmux pane id)] of every <home>/.claude/teams/*/config.json that parses; a broken file adds none."""
    found = []
    for f in sorted((Path(home) / ".claude" / "teams").glob("*/config.json")):
        try:
            d = json.loads(f.read_text())
            sid, members = d.get("leadSessionId"), d.get("members")
            if isinstance(sid, str) and isinstance(members, list):
                found += [(sid, m["name"], m["tmuxPaneId"]) for m in members
                          if isinstance(m, dict) and isinstance(m.get("name"), str) and isinstance(m.get("tmuxPaneId"), str)]
        except (OSError, ValueError, AttributeError):
            continue
    return found


def _owners(rows, home):
    """Set `owner` on every row: for a live teammate the pane of the live lead or thinker whose session started it, else None.
    A team file's member counts only with the window's name (pane ids are reused)."""
    starters = {p["session_id"]: p["pane"] for p in rows if p["role"] in ("lead", "thinker") and p["session_id"] and p["state"] != "gone"}
    members = _team_members(home) if any(p["role"] == "teammate" for p in rows) else []
    for p in rows:
        p["owner"] = None
        if p["role"] == "teammate" and p["state"] != "gone":
            p["owner"] = next((starters[sid] for sid, n, pane in members if n == p["name"] and pane == p["pane"] and sid in starters), None)


def _tap(state_dir, sid):
    try:
        d = json.loads((Path(state_dir) / "statusline" / f"{sid}.json").read_text())
        cw = d["context_window"]
    except (OSError, ValueError, KeyError, TypeError):
        return None, None
    ctx = out = None
    u = cw.get("current_usage") if isinstance(cw, dict) else None
    if isinstance(u, dict):
        parts = [u.get(k) for k in ("input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens")]
        if all(isinstance(x, int) and not isinstance(x, bool) for x in parts):
            ctx = sum(parts)
    o = cw.get("total_output_tokens") if isinstance(cw, dict) else None
    if isinstance(o, int) and not isinstance(o, bool):
        out = o
    return ctx, out


def _plan_reset(state_dir, now):
    """When the latest of the full plan limits resets, from the newest status-line tap; None when no tap says."""
    taps = {}
    for f in (Path(state_dir) / "statusline").glob("*.json"):
        try:
            d = json.loads(f.read_text())
            taps[f.stem] = dict(d, received_at=float(d["received_at"]))
        except (OSError, ValueError, KeyError, TypeError):
            continue
    best = usage.plan_limits(taps) or {}
    full = []
    for w in (best.get("five_hour"), best.get("seven_day")):
        used, at = (w.get("used_percentage"), w.get("resets_at")) if isinstance(w, dict) else (None, None)
        if isinstance(used, (int, float)) and used >= 100 and isinstance(at, (int, float)) and at > now:
            full.append(at)
    return max(full) if full else None


def _limit(screen, old, state_dir, now):
    """{text, until, source} of the pane's usage-limit line, else None. `until` is set when the line is first seen and
    kept while the line reads the same, so a time of day never moves on to the next day."""
    text = paneclass.usage_limit(screen)
    if not text:
        return None
    if isinstance(old, dict) and old.get("text") == text and isinstance(old.get("until"), (int, float)):
        return old
    for source, until in (("screen", paneclass.reset_time(text, now)), ("plan", _plan_reset(state_dir, now))):
        if until is not None:
            return {"text": text, "until": until, "source": source}
    return {"text": text, "until": now + LIMIT_HOLD_S, "source": "fixed"}


def _transcript(home, sid):
    for p in sorted((Path(home) / ".claude" / "projects").glob(f"*/{sid}.jsonl")):
        return p
    return None


def _last_text(path):
    """The last text of the last main-thread assistant message that has one, read from the transcript's tail; else None."""
    try:
        with open(path, "rb") as f:
            f.seek(0, 2)
            f.seek(max(0, f.tell() - TAIL_BYTES))
            lines = f.read().split(b"\n")
    except OSError:
        return None
    for raw in reversed(lines):
        if b'"assistant"' not in raw:
            continue
        try:
            d = json.loads(raw)
        except ValueError:
            continue
        if not isinstance(d, dict) or d.get("type") != "assistant" or d.get("isSidechain"):
            continue
        content = (d.get("message") or {}).get("content")
        texts = [b.get("text", "") for b in content if isinstance(b, dict) and b.get("type") == "text"] if isinstance(content, list) else \
            ([content] if isinstance(content, str) else [])
        texts = [t for t in texts if t.strip()]
        if texts:
            return texts[-1]
    return None


def last_text_ends_in_question(path):
    """True when the last main-thread assistant message that has text ends in `?`."""
    return (_last_text(path) or "").rstrip().endswith("?")


def last_report(path):
    """The last non-empty line of that text, redacted and then cut to REPORT_CHARS; None without one."""
    lines = [l.strip() for l in (_last_text(path) or "").splitlines() if l.strip()]
    return redact(lines[-1])[:REPORT_CHARS] if lines else None


def _discord_token(discord_dir, project):
    """True when <discord_dir>/discord/<project>/.env holds a bot token (the token test of the former discord watchdog)."""
    try:
        lines = (Path(discord_dir) / "discord" / project / ".env").read_text().splitlines()
    except (OSError, ValueError):
        return False
    return any(l.startswith("DISCORD_BOT_TOKEN=") and len(l) > 18 for l in lines)


def _dc_holder(discord_dir, project):
    """tools/lib/discord.zsh dc_holder, called as the former discord watchdog did: '<pid> <pane|->' or ''. Raises when it cannot ask."""
    lib = Path(__file__).resolve().parent.parent / "tools" / "lib" / "discord.zsh"
    d = Path(discord_dir) / "discord" / project
    r = subprocess.run(["zsh", "-c", 'source "$1" && dc_holder "$2"', "dc", str(lib), str(d)],
                       capture_output=True, text=True, timeout=30, check=True)
    return r.stdout.strip()


def _task_fields(rows, home):
    """open_tasks (pending or in progress), in_progress_tasks (the latter alone) and task_in_progress per row, from each
    session's lead task list (read once per session)."""
    for p in rows:
        p["open_tasks"], p["in_progress_tasks"], p["task_in_progress"] = 0, 0, False
    for session in {p["session"] for p in rows if p["role"] == "lead"}:
        mine = [p for p in rows if p["session"] == session]
        leads = [p for p in mine if p["role"] == "lead"]
        live = [p for p in leads if p["state"] != "gone"] or leads
        lead = next((p for p in live if p["session_id"]), None)
        tasks = planview.live_tasks(Path(home) / ".claude", lead["session_id"], lead["pid"]) if lead else []
        todo = [t for t in tasks if t["status"] in ("pending", "in_progress")]
        for p in mine:
            if p["role"] == "lead":
                p["open_tasks"] = len(todo)
                p["in_progress_tasks"] = sum(t["status"] == "in_progress" for t in todo)
            elif p["role"] == "teammate":
                owned = [t for t in todo if t["owner"] == p["name"]]
                p["open_tasks"] = len(owned)
                p["in_progress_tasks"] = sum(t["status"] == "in_progress" for t in owned)
                p["task_in_progress"] = p["in_progress_tasks"] > 0


def _load_since(path):
    try:
        d = json.loads(Path(path).read_text())
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def _save_since(path, data):
    tmp = Path(f"{path}.tmp{os.getpid()}")
    try:
        tmp.write_text(json.dumps(data))
        os.replace(tmp, path)
    except OSError:
        pass


def cap_for(cmd, caps):
    """The cap of the first line that any cap's `match` is a substring of (within one line, the first such cap), else
    default_s. `cmd` is one command line or a list, outermost first: the run's collapsed chain, the run, its subtree.
    The line nearest the top decides, so a full all.zsh keeps its cap while its `node --test` job runs below it."""
    cmds = [cmd] if isinstance(cmd, str) else [str(x) for x in cmd]
    return next((c["cap_s"] for x in cmds for c in caps["caps"] if c["match"] in x), caps["default_s"])


def _runs(project, tmux, procs, state_dir, now, caps, out):
    """The snapshot's runs: overview.pane_runs plus id, cap_s and the tell target (spec rule 4). `out` = the panes list, for
    a lane's agent window."""
    first = {}
    for p in out:
        if p["role"] == "teammate" and p["state"] != "gone":
            first.setdefault(p["name"], p["pane"])
    res = []
    for r in overview.pane_runs(project, tmux, procs, state_dir, now):
        bgw = r["bg_window"]
        if bgw is None:
            name = r["window"][len(TEAMMATE_PREFIX):]
            tell = {"to": "agent", "name": name, "pane": r["tell_pane"]}
        elif "·" in bgw:
            name = bgw.split("·", 1)[1]
            tell = {"to": "agent", "name": name, "pane": r["tell_pane"] or first.get(name)}
        else:
            tell = {"to": "lead", "pane": r["tell_pane"], "name": None}   # the shared window: the caller's pane says whose run
        res.append({"id": f"{r['pane']}:{r['pid']}", "window": r["window"], "bg_window": bgw, "pane": r["pane"], "pid": r["pid"],
                    "pids": r["pids"], "cpu_s": r["cpu_s"], "cmd": r["cmd"], "chain": r["chain"], "elapsed_s": r["elapsed_s"],
                    "cap_s": cap_for([*r["chain"], r["cmd"], *r["pcmds"]], caps), "candidate": r["candidate"], "tell": tell})
    return res


def load_caps(path=None):
    """{"default_s", "caps": [{"match", "cap_s"}]} from `path`, else $TC_RUN_CAPS, else docs/superpowers/run-caps.json.
    A missing or unparsable file gives DEFAULT_CAPS and one log line (once per file and error kind)."""
    p = Path(path or os.environ.get("TC_RUN_CAPS") or CAPS_FILE)
    try:
        d = json.loads(p.read_text())
        caps = [{"match": str(c["match"]), "cap_s": int(c["cap_s"])} for c in d.get("caps") or []]
        return {"default_s": int(d.get("default_s", DEFAULT_CAPS["default_s"])), "caps": caps}
    except (OSError, ValueError, TypeError, KeyError, AttributeError) as e:
        k = (str(p), type(e).__name__)
        if k not in _caps_logged:
            _caps_logged.add(k)
            print(f"watch: run caps {p}: {type(e).__name__}: {e}; using the defaults", file=sys.stderr, flush=True)
        return DEFAULT_CAPS


def snapshot(project, *, tmux, ps_text, now, state_dir, home, status_dir=None, caps=None, discord_dir=None, holder=None):
    state_dir = Path(state_dir)
    if caps is None:
        caps = load_caps()
    recs = paneclass.mod_records(now, status_dir if status_dir is not None else state_dir / "agent-status")
    procs = overview.parse_ps(ps_text)
    kids = overview._kids(procs)
    rows = _list_panes(tmux, project) + _list_panes(tmux, f"{project}-bg")
    prev_path = state_dir / f"panes-{project}.json"
    prev = _load_since(prev_path)
    kept, out, limit = {}, [], False
    live_ids = {r["pane"] for r in rows if not r["dead"]}
    claude_rows = []
    for r in rows:
        if r["dead"]:
            continue
        # tmux names a claude started through a launcher shell or a symlink `zsh`: a claude process in the pane's tree counts too
        if not paneclass.is_claude_cmd(r["cmd"]):
            if not any(overview._is_claude(procs[p]["cmd"]) for p in overview._subtree(r["pid"], kids) if p in procs):
                continue
            r = dict(r, cmd="claude")
        role = _role(r, project, state_dir)
        if role:
            claude_rows.append((r, role))
    for r, role in claude_rows:
        screen = _screen(tmux, r["pane"])
        rec = recs.get(r["pane"]) or {}
        _, status = paneclass.classify(r["cmd"], screen, False, paneclass.MOD_STATES.get(rec.get("state")))
        if status == "working":
            state = "spinner"
        elif status == "waiting":
            state = paneclass.dialog_kind(screen) or "question"
        else:
            state = "prompt"
        sid = rec.get("session_id") if isinstance(rec.get("session_id"), str) else None
        ctx, outt = _tap(state_dir, sid) if sid else (None, None)
        tpath = _transcript(home, sid) if sid else None
        src = "tap" if ctx is not None else "unknown"
        if ctx is None and tpath is not None:
            ctx = ctxsize.context_tokens(tpath)
            src = "transcript" if ctx is not None else "unknown"
        sub = [p for p in overview._subtree(r["pid"], kids) if p in procs]
        name = r["window"][len(TEAMMATE_PREFIX):] if role == "teammate" else r["window"]
        old = prev.get(r["pane"]) or {}
        hit = _limit(screen, old.get("limit"), state_dir, now)
        limit = limit or bool(hit and hit["until"] > now)
        since = old.get("since") if old.get("state") == state and isinstance(old.get("since"), (int, float)) else now
        row = {"pane": r["pane"], "session": r["session"], "window": r["window"], "role": role, "name": name, "session_id": sid,
               "transcript": str(tpath) if tpath else None, "transcript_exists": tpath is not None, "thread": r["thread"] if role == "thinker" else None, "state": state, "since": since,
               "asked": bool(state == "prompt" and tpath is not None and last_text_ends_in_question(tpath)),
               "output_tokens": outt, "context_tokens": ctx, "tokens_src": src, "limit": hit, "teammates": [], "pid": r["pid"], "cwd": r["cwd"],
               "procs": [{"pid": p, "ppid": procs[p]["ppid"], "cpu_s": procs[p]["cpu_s"], "cmd": redact(procs[p]["cmd"])} for p in sub],
               "mcp_discord": mcp_discord(procs, sub)}
        out.append(row)
    shown = {p["pane"] for p in out}
    # a record whose pane is gone from the whole server: this project's only when its last snapshot listed the pane
    # (pane ids repeat across servers, and one server holds many projects' agents)
    all_ids = {l.strip() for l in str(tmux("list-panes", "-a", "-F", "#{pane_id}") or "").splitlines()} | live_ids
    server = str(tmux("display", "-p", "#{pid}") or "").strip()
    for pane, rec in recs.items():
        if pane in shown or pane in all_ids or pane not in prev:
            continue
        if server and rec.get("server") and str(rec["server"]) != server:
            continue
        old = prev.get(pane) or {}
        since = old.get("since") if old.get("state") == "gone" and isinstance(old.get("since"), (int, float)) else now
        w = old.get("window") or ""
        out.append({"pane": pane, "session": old.get("session") or project, "window": w, "role": old.get("role") or "worker",
                    "name": old.get("name") or w, "thread": None, "session_id": rec.get("session_id"), "transcript": None, "transcript_exists": False,
                    "state": "gone", "since": since, "asked": False, "output_tokens": None, "context_tokens": None,
                    "tokens_src": "unknown", "limit": None, "teammates": [], "pid": 0, "cwd": "", "procs": [], "mcp_discord": "none"})
    mates = [p for p in out if p["role"] == "teammate" and p["state"] != "gone" and p["pane"] in recs]
    _owners(out, home)
    for lead in out:
        if lead["role"] == "lead":
            lead["teammates"] = [m["name"] for m in mates if m["session"] == lead["session"] and m["owner"] in (None, lead["pane"])]
        elif lead["role"] == "thinker":
            lead["teammates"] = [m["name"] for m in mates if m["owner"] == lead["pane"]]
    _task_fields(out, home)
    for p in out:
        p["last_report"] = last_report(p["transcript"]) if p["role"] == "teammate" and p["transcript"] else None
    if discord_dir is None:
        discord_dir = os.environ.get("TC_STATE") or Path.home() / ".local" / "state" / "agent-board"
    token = _discord_token(discord_dir, project)
    held = None
    if token and any(p["role"] == "lead" and p["mcp_discord"] == "none" for p in out):
        try:
            held = bool((holder or (lambda pr: _dc_holder(discord_dir, pr)))(project))
        except Exception:
            held = True   # a failure to ask reads as held: the engine never restarts on a guess
    for p in out:
        kept[p["pane"]] = {k: p[k] for k in ("state", "since", "session", "window", "role", "name", "limit")}
    _save_since(prev_path, kept)
    return {"ts": now, "project": project, "limit_hold": limit, "awake_live": overview.awake_live(state_dir),
            "discord_token": token, "discord_held": held, "panes": out, "runs": _runs(project, tmux, procs, state_dir, now, caps, out)}


def main(argv=None):
    ap = argparse.ArgumentParser(prog="panes.py")
    ap.add_argument("--project", required=True)
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)
    ps = subprocess.run(overview.PS_ARGV, capture_output=True, text=True).stdout
    snap = snapshot(a.project, tmux=paneclass.tmux_runner(), ps_text=ps, now=time.time(), state_dir=tc_env.state_dir(), home=Path.home())
    print(json.dumps(snap, indent=None if a.json else 2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
