#!/usr/bin/env python3
"""overview: one digest record per project, from state the board already has. No LLM.

build(sessions, live, now, *, home, state_dir, tmux, th, spend, activity) -> {"generated", "projects": [record]}
Every input is a parameter: `sessions` is server.build_state()["sessions"], `live` the usage indexer snapshot,
`spend(repo) -> USD or None` today's spend, `activity` {session: {window: epoch}} from `list-windows -a`.
Record fields are fixed (the notifier and the page read them): see RECORD_KEYS. Never raises per project: a failing
piece leaves its field empty (plan with total 0, last_run None, lead missing).

CLI: overview.py [--project NAME] [--json]  prints the live board's /api/overview (token from
${TMUX_DASH_STATE:-~/.local/state/tmux-dash}/token, port TMUX_DASH_PORT); without a board, a local build without
usage data ("source": "local"). `tmux-ctl overview` calls this.
"""
import argparse
import hashlib
import json
import os
import re
import shlex
import sys
import time
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))  # python3 -I does not add the script dir
import activity as activity_mod  # noqa: E402
import artifacts, planview, tc_env, usage  # noqa: E402

RECORD_KEYS = ("project", "path", "attached", "plan", "needs_you", "last_run", "lead", "artifacts", "epoch", "alerts", "spend_today",
               "queue", "owned", "awake", "pace", "runs", "agents", "progress")
PLAN_RUN = "Plan & run:"
WEEK_S = 7 * 86400
NOT_TEAMMATES = ("team-lead",)   # an owner the lead gives itself has no ✦ window
ERRORS = (OSError, ValueError, RuntimeError, KeyError, TypeError, AttributeError)


def plan_digest(view):
    tasks = view.get("tasks") or []
    done = sum(1 for t in tasks if t.get("status") == "completed")
    return {"name": view.get("name") or "", "active": bool(view.get("active")), "done": done, "total": len(tasks),
            "in_progress": [{"id": t["id"], "subject": t["subject"], "owner": t.get("owner") or "", "state": t.get("state") or ""}
                            for t in tasks if t.get("status") == "in_progress"]}


def _secs(now, t):
    return int(max(0, now - t)) if isinstance(t, (int, float)) and not isinstance(t, bool) else None


def _tool_text(rec):
    t = (rec or {}).get("tool")
    return (f"{t['name']}: {t['arg']}" if t.get("arg") else t.get("name")) if isinstance(t, dict) and t.get("name") else None


def agents(s, mods, now, procs=None):
    """One entry per claude pane in window order; state_s / turn_s / tool come from the pane's fresh agent-status record, else None.
    spinner / tokens: the pane's spinner sample (server.build_state's pane "spinner", paneclass.spinner_sample), else False / None.
    limit: the reset time of a usage-limit line the pane shows (pane "limit", paneclass.usage_limit), else None (spec D9).
    tool_child (stall watch spec D1): with a live spinner, True when the pane's claude has a Bash tool shell child, False
    when it has none, None when unknown (no process sample, no pane pid, no claude process recognised); None without a
    live spinner. procs() -> parse_ps dict, called only for a live spinner."""
    out = []
    for w in s.get("windows") or []:
        for p in w.get("panes") or []:
            if p.get("kind") != "claude":
                continue
            rec = (mods or {}).get(p["id"])
            tool = _tool_text(rec)
            live, tokens = (list(p.get("spinner") or ()) + [False, None])[:2]
            child = None
            if live and procs and isinstance(p.get("pid"), int):
                child = tool_child(p["pid"], procs())
            out.append({"window": w["name"], "pane": p["id"], "state": p.get("status"),
                        "state_s": _secs(now, rec.get("since")) if rec else None,
                        "turn_s": _secs(now, rec.get("turnStartedAt")) if rec else None, "tool": tool,
                        "spinner": bool(live), "tokens": tokens if live else None, "tool_child": child,
                        "limit": p.get("limit")})
    return out


def _reason(rec):
    w = (rec or {}).get("waiting")
    if isinstance(w, dict) and w.get("kind") in ("question", "permission") and w.get("detail"):
        return f"{w['kind']}: {w['detail']}"
    return None


def needs_you(s, mods=None):
    return [{"window": w["name"], "pane": p["id"], "kind": p["kind"], "reason": _reason((mods or {}).get(p["id"]))}
            for w in s.get("windows") or [] for p in w.get("panes") or [] if p.get("status") == "waiting"]


def lead_state(s, win_activity, now, mods=None):
    """status working|waiting|ready from the claude window's first pane, missing without one; last_active from tmux.
    A lead at its prompt counts as working while any other claude pane of the project is working (teammates running)."""
    w = next((w for w in s.get("windows") or [] if w.get("name") == "claude" and w.get("panes")), None)
    if w is None:
        return {"status": "missing", "last_active": None, "idle_s": None}
    p = w["panes"][0]
    status = p.get("status") if p.get("kind") == "claude" else "missing"
    if status == "ready" and any(q.get("kind") == "claude" and q.get("status") == "working"
                                 for x in s.get("windows") or [] for q in x.get("panes") or [] if q is not p):
        status = "working"
    last = (win_activity or {}).get("claude")
    idle = int(max(0, now - last)) if last else None
    rec = (mods or {}).get(p["id"])
    if rec and rec.get("state") == "ready" and _secs(now, rec.get("since")) is not None:   # the mod's own clock beats window activity
        idle = _secs(now, rec["since"])
    return {"status": status or "missing", "last_active": last, "idle_s": idle}


def run_label(cmd):
    """A short name for a run's command, never a path: the first script's basename without its extension,
    else the module after -m, else the first word. Leading `cd ...` and VAR=value words are skipped."""
    for seg in re.split(r"&&|\|\||;|\|", cmd or ""):
        try:
            toks = shlex.split(seg, comments=False)
        except ValueError:
            toks = seg.split()
        words, skip = [], False
        for t in toks:   # drop redirects and their target word (`> file`, `2>&1`), and VAR=value words
            if skip:
                skip = False
            elif re.fullmatch(r"\d*(>>?|<)", t):
                skip = True
            elif not re.match(r"^\d*[<>]", t) and not re.match(r"^[A-Za-z_]\w*=", t):
                words.append(t)
        toks = words
        if toks and toks[0].rsplit("/", 1)[-1] == "env":
            toks = toks[1:]
        if not toks or toks[0] == "cd":
            continue
        for i, t in enumerate(toks):
            if t == "-m" and i + 1 < len(toks):
                return toks[i + 1]
            if "/" in t and not t.startswith("-"):
                name = t.rstrip("/").rsplit("/", 1)[-1]
                return name.rsplit(".", 1)[0] if "." in name.lstrip(".") else name
        return toks[0].rsplit("/", 1)[-1]
    return ""


def last_run(project, now):
    try:
        rs = activity_mod.runs(project, limit=1)
    except ERRORS:
        return None
    if not rs:
        return None
    r = rs[0]
    cmd = redact(r.get("cmd"))
    return {"id": r.get("id"), "cmd": cmd, "exit": r.get("exit"), "ts": r.get("ts"),
            "age_s": int(now - (r.get("ts") or now)), "summary": r.get("summary") or "",
            "label": run_label(cmd)}


def recent_artifacts(project, n=3):
    try:
        items = artifacts.summary(project)
    except ERRORS:
        return [], 0
    out = [{"path": i["path"] or i["url"], "kind": i["kind"], "title": i.get("title") or "", "ts": i["latest"].get("ts"),
            "agent": i["latest"].get("agent") or ""} for i in items["items"] if not i.get("dismissed")][:n]
    return out, items["epoch"]


def project_alerts(s, live, spend, th):
    repo = s.get("path") or ""
    mine = [e for e in live if repo and usage.in_project(e.get("cwd"), repo)]
    who = lambda e: "lead" if e.get("role") == "lead" and e["name"] == (e.get("session_id") or "")[:8] else e["name"]   # an unnamed lead is "lead", not its id prefix
    out = [dict(a, session=who(e), context_pct=e.get("context_pct")) for e in mine for a in e.get("alerts") or []]
    day = usage.day_alert(spend, th)
    if day:
        out.append(dict(day, session=None, context_pct=None))
    return out


def agent_alerts(s, mods, now, th):
    """failing (a streak of failed tool calls) and stuck (a long turn in which no tool call has finished for a while) per agent with a fresh file."""
    out = []
    for w in s.get("windows") or []:
        for p in w.get("panes") or []:
            rec = (mods or {}).get(p["id"]) if p.get("kind") == "claude" else None
            if not rec:
                continue
            fs = rec.get("failStreak")
            if isinstance(fs, int) and not isinstance(fs, bool) and fs >= th["failing_streak"]:
                out.append({"kind": "failing", "label": f"failing ×{fs}", "session": w["name"], "fail_streak": fs, "context_pct": None,
                            "detail": f"{w['name']} has had {fs} tool calls fail in a row (alert at {th['failing_streak']})."})
            turn = _secs(now, rec.get("turnStartedAt"))
            if rec.get("state") != "busy" or turn is None or turn < th["stuck_turn_s"]:
                continue
            last, began = rec.get("lastToolAt"), rec["turnStartedAt"]
            since = last if isinstance(last, (int, float)) and last >= began else began
            if now - since >= th["stuck_quiet_s"]:
                quiet, tool = int(now - since), _tool_text(rec)   # a tool may be running: it has not finished, so it is not a "tool call" yet
                out.append({"kind": "stuck", "label": f"stuck {turn // 60}m", "session": w["name"], "turn_s": turn, "quiet_s": quiet, "tool": tool,
                            "context_pct": None,
                            "detail": f"{w['name']} has been on one turn for {turn // 60} min and no tool call has finished for {quiet // 60} min"
                                      + (f" (running {tool})." if tool else ".")})
    return out


def queue_mode(view):
    """True when the lead's live list holds an open `Plan & run:` task whose metadata carries `queue` (night watch spec §1)."""
    return bool(view.get("active")) and any(
        t.get("subject", "").startswith(PLAN_RUN) and t.get("status") in ("pending", "blocked", "in_progress") and t.get("queue")
        for t in view.get("tasks") or [])


def owned_tasks(name, view, tmux, mods, now):
    """One entry per owned in-progress task: {owner, task, window, dead, ready_s}. window: a `✦ <owner>` window exists;
    dead: its first pane is dead; ready_s: seconds its agent-status record has been `ready`, else None.
    [] when the pane listing fails or is empty (unknown is never read as gone)."""
    mine = [t for t in view.get("tasks") or [] if t.get("status") == "in_progress" and t.get("owner") and t["owner"] not in NOT_TEAMMATES]
    if not mine:
        return []
    try:
        rows = tmux("list-panes", "-s", "-t", f"={name}", "-F", "#{window_name}\t#{pane_id}\t#{pane_dead}\t#{pane_index}")
    except Exception:   # noqa: BLE001 - a failing or unexpected tmux leaves the field empty
        return []
    first = {}
    for line in str(rows).splitlines():
        f = line.split("\t")
        if len(f) == 4 and f[3].isdigit() and (f[0] not in first or int(f[3]) < first[f[0]][2]):
            first[f[0]] = (f[1], f[2] == "1", int(f[3]))
    if not first:
        return []
    out = []
    for t in mine:
        w = first.get(f"✦ {t['owner']}")
        rec = (mods or {}).get(w[0]) if w else None
        ready = _secs(now, rec.get("since")) if rec and rec.get("state") == "ready" else None
        out.append({"owner": t["owner"], "task": t["id"], "window": w is not None, "dead": bool(w and w[1]), "ready_s": ready})
    return out


def _pid_alive(pid):
    try:
        os.kill(int(pid), 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    except (OSError, ValueError, TypeError):
        return False
    return True


def awake_live(state_dir, pid_alive=_pid_alive):
    """True when <state_dir>/awake.json names a live caffeinatePid (the keep-awake hold)."""
    try:
        cp = json.loads((Path(state_dir) / "awake.json").read_text()).get("caffeinatePid")
    except (OSError, ValueError, AttributeError):
        return False
    return bool(cp) and bool(pid_alive(cp))


def weekly_pace(limits, now):
    """{used, elapsed} in percent of the 7-day window from usage.plan_limits(), or None (no tap, no reset time, window past)."""
    sd = (limits or {}).get("seven_day") if isinstance(limits, dict) else None
    used = sd.get("used_percentage") if isinstance(sd, dict) else None
    resets = sd.get("resets_at") if isinstance(sd, dict) else None
    num = lambda v: isinstance(v, (int, float)) and not isinstance(v, bool)
    if not num(used) or not num(resets) or resets <= now:
        return None
    elapsed = max(0.0, min(100.0, 100 * (1 - (resets - now) / WEEK_S)))
    return {"used": round(used, 1), "elapsed": round(elapsed, 1)}


PS_ARGV = ("ps", "-ax", "-ww", "-o", "pid=,ppid=,etime=,time=,command=")   # one call per overview (run watch)
_VERSION_RE = re.compile(r"^\d+\.\d+\.\d+")   # the real claude binary is .../claude/versions/<x.y.z>


def _dur(s):
    """A ps etime/time value in seconds: [[dd-]hh:]mm:ss[.cc] (macOS time is also mmm:ss.cc). None when unreadable."""
    try:
        days, _, rest = s.rpartition("-")
        secs = 0.0
        for f in rest.split(":"):
            secs = secs * 60 + float(f)
        return int(days or 0) * 86400 + secs
    except (ValueError, AttributeError):
        return None


def parse_ps(text):
    """`ps -ax -o pid=,ppid=,etime=,time=,command=` -> {pid: {ppid, elapsed_s, cpu_s, cmd}}; unreadable lines are skipped."""
    out = {}
    for line in str(text or "").splitlines():
        f = line.split(None, 4)
        if len(f) < 5 or not f[0].isdigit() or not f[1].isdigit():
            continue
        el, cpu = _dur(f[2]), _dur(f[3])
        if el is not None and cpu is not None:
            out[int(f[0])] = {"ppid": int(f[1]), "elapsed_s": int(el), "cpu_s": round(cpu, 2), "cmd": f[4]}
    return out


def _argv0(cmd):
    return os.path.basename(cmd.split(None, 1)[0]) if str(cmd).strip() else ""


def _is_shell(cmd):
    return _argv0(cmd) in tc_env.SHELLS


def _is_bash_tool(cmd):
    """A shell started by claude's Bash tool: `/bin/zsh -c source …/.claude/shell-snapshots/snapshot-zsh-….sh …`."""
    return _is_shell(cmd) and " -c " in f" {cmd} " and "/.claude/shell-snapshots/" in cmd


def _is_claude(cmd):
    """claude itself (argv0 `claude` or its version), or node running claude: `node …/claude` or `node …/claude-code/cli.js`."""
    a = _argv0(cmd)
    if a == "claude" or _VERSION_RE.match(a):
        return True
    if a == "node":
        arg = next((w for w in str(cmd).split()[1:] if not w.startswith("-")), "")
        return arg.endswith("/claude") or arg.endswith("claude-code/cli.js")
    return False


# Secrets a command line can carry; redact() runs before a command is shown anywhere or written to kills.jsonl (run watch M5).
# A value is the rest of its word; one that starts quoted is hidden up to the closing quote (or the end of the line), also
# in the '"'"' and '\'' forms that `ps` shows for a quote inside claude's eval '…'.
_VALUE = r"""(?=\S)(?:'"'"'.*?(?:'"'"'|$)|'\\''.*?(?:'\\''|$)|"(?:\\.|[^"\\])*(?:"|$)|'[^']*(?:'|$))?\S*"""
_REDACT = [
    (re.compile(r"(--(?:token|password|secret)=)" + _VALUE), r"\1***"),
    (re.compile(r"(Bearer\s+)" + _VALUE), r"\1***"),
    (re.compile(r"\b([A-Za-z0-9_]*(?:TOKEN|KEY|SECRET|PASS)[A-Za-z0-9_]*=)" + _VALUE), r"\1***"),
    # up to the last @ of the word: a password may hold @ or / (a URL with a port and a later @ loses more than it must)
    (re.compile(r"(://[^/\s:]*:)\S*@"), r"\1***@"),
]


def redact(cmd):
    s = str(cmd or "")
    for rx, sub in _REDACT:
        s = rx.sub(sub, s)
    return s


def run_roots(pid, procs, kids, root=False):
    """The watched runs under one process (run watch spec §b). A claude process is never a run, and only its Bash tool
    shells (a shell with -c and a .claude/shell-snapshots/ path) are followed: its MCP servers, their start scripts and
    helpers (caffeinate) are not runs, nor is anything under them. A shell with
    exactly one child stands for that child; a shell with no child is an idle prompt, never a run. Anything else is a run.
    The pane's own root process (root=True) is always the claude process, whatever its argv."""
    p = procs.get(pid)
    if not p:
        return []
    ch = kids.get(pid, [])
    if root or _is_claude(p["cmd"]):
        return [r for c in ch if _is_bash_tool(procs[c]["cmd"]) for r in run_roots(c, procs, kids)]
    if _is_shell(p["cmd"]):
        if len(ch) == 1:
            return run_roots(ch[0], procs, kids)
        if not ch:
            return []
    return [pid]


def _kids(procs):
    kids = {}
    for pid in sorted(procs):
        if procs[pid]["ppid"] != pid:
            kids.setdefault(procs[pid]["ppid"], []).append(pid)
    return kids


def tool_child(pid, procs):
    """True when the pane's claude process (the pane root, or a claude child of a root shell: a lead's window) has a Bash
    tool shell child; False when not; None when unknown: the pane pid is not in the sample (an empty or failed ps), or no
    claude process is recognised there."""
    if pid not in procs:
        return None
    kids = _kids(procs)
    roots = [pid] if _is_claude(procs[pid]["cmd"]) else [c for c in kids.get(pid, []) if _is_claude(procs[c]["cmd"])]
    if not roots:
        return None
    return any(_is_bash_tool(procs[c]["cmd"]) for r in roots for c in kids.get(r, []))


def progress(view, root, heads):
    """The queue standstill's task and branch fingerprints (stall watch spec D5): {"tasks": digest of every task's
    (id, status, owner), "heads": digest of heads(root) (local branch heads), None when heads is missing or fails}."""
    tasks = json.dumps([[t.get("id"), t.get("status"), t.get("owner") or ""] for t in view.get("tasks") or []])
    h = None
    if heads and root:
        try:
            h = hashlib.sha1(str(heads(root)).encode()).hexdigest()[:12]
        except Exception:   # noqa: BLE001 - a failing git leaves the field empty
            h = None
    return {"tasks": hashlib.sha1(tasks.encode()).hexdigest()[:12], "heads": h}


def _subtree(pid, kids):
    out, todo = [], [pid]
    while todo:
        q = todo.pop(0)
        out.append(q)
        todo.extend(kids.get(q, []))
    return out


def _open_runs(state_dir, name):
    """bg window name -> the `tmux-ctl run` record whose command may still run there, read from
    <state_dir>/runs-<project>.jsonl (bin/tmux-ctl run_record). Only a window's newest run can (the one that started last:
    tmux-ctl types into an idle window only), and only while its newest line has exit null, or 124: `run` gave up at its
    -t timeout and the command runs on (_started_in then tells it from a later one). {} when the file cannot be read."""
    runs = {}
    try:
        lines = (Path(state_dir) / f"runs-{name}.jsonl").read_text(encoding="utf-8").splitlines()
    except (OSError, TypeError, UnicodeDecodeError):
        return {}
    for line in lines:
        try:
            r = json.loads(line)
        except ValueError:
            continue
        if isinstance(r, dict) and r.get("id") and r.get("session") == f"{name}-bg":
            runs[r["id"]] = r   # a dict keeps an id where its first line put it: runs stay in start order
    newest = {r.get("win"): r for r in runs.values()}
    return {win: r for win, r in newest.items() if win and r.get("exit") in (None, 124)}


def _started_in(rec, proc, now):
    """True when `proc` started while the run of a timed-out record waited, within [ts - 2 s, ts + duration + 2 s]: it is
    the command that run typed, not one typed in the window afterwards. False when the record lacks either time."""
    ts, waited = rec.get("ts"), rec.get("duration")
    if not isinstance(ts, (int, float)) or not isinstance(waited, (int, float)):
        return False
    return ts - 2 <= now - proc["elapsed_s"] <= ts + waited + 2


def pane_runs(name, tmux, procs, state_dir=None, now=None):
    """One entry per watched run in the project's `✦ <name>` panes: {window, pane, pid, cmd, elapsed_s, cpu_s, pids, pcmds, chain}.
    chain: the commands collapsed above the run (zsh tools/tests/all.zsh above its one python child), for the cap match.
    cpu_s is the CPU time of the run and all its descendants; pids lists them, the run first. [] when tmux fails.
    Also the busy panes of `<project>-bg` (tmux-ctl run's tests window and lanes), with bg: True: one whose open run
    record names an agent with a live `✦ <agent>` window is reported as that window (a record closed at its timeout owns
    only what started during that run); any other (no record, the lead, a user's shell, a closed teammate) is shown with
    window `<project>-bg:<win>` and nokill: True. cmd, pcmds and chain are redact()ed.
    now: when `procs` was sampled; the default, the time of this call, is never earlier, so a later command stays later."""
    try:
        rows = tmux("list-panes", "-s", "-t", f"={name}", "-F", "#{window_name}\t#{pane_id}\t#{pane_pid}")
    except Exception:   # noqa: BLE001 - a failing tmux leaves the field empty
        return []
    kids = _kids(procs)
    def chain(r, top):
        """The commands run_roots collapsed above the run (a shell with one child stands for it), outermost first;
        claude's own Bash tool shell is not one of them."""
        out, q = [], top if r == top else procs[r]["ppid"]   # a pane that is the run has nothing above it
        while q != top and q in procs and q != procs[q]["ppid"]:
            if not _is_bash_tool(procs[q]["cmd"]):
                out.append(redact(procs[q]["cmd"]))
            q = procs[q]["ppid"]
        return out[::-1]

    def entry(window, pane, r, top, **extra):
        pids = _subtree(r, kids)
        return {"window": window, "pane": pane, "pid": r, "cmd": redact(procs[r]["cmd"]), "elapsed_s": procs[r]["elapsed_s"],
                "cpu_s": round(sum(procs[q]["cpu_s"] for q in pids), 2), "pids": pids,
                "pcmds": [redact(procs[q]["cmd"]) for q in pids], "chain": chain(r, top), **extra}
    out, mates = [], set()
    for line in str(rows).splitlines():
        f = line.split("\t")
        if len(f) != 3 or not f[0].startswith("✦ ") or not f[2].isdigit():
            continue
        mates.add(f[0])
        for r in run_roots(int(f[2]), procs, kids, root=True):
            out.append(entry(f[0], f[1], r, int(f[2])))
    try:
        bg = tmux("list-panes", "-s", "-t", f"={name}-bg", "-F", "#{window_name}\t#{pane_id}\t#{pane_pid}")
    except Exception:   # noqa: BLE001 - no bg session yet
        bg = ""
    owners = _open_runs(state_dir, name) if str(bg).strip() else {}
    now = time.time() if now is None else now
    for line in str(bg).splitlines():
        f = line.split("\t")
        if len(f) != 3 or not f[2].isdigit():
            continue
        rec = owners.get(f[0])
        top = int(f[2])
        # the bg pane's root is its shell: what it started are the runs, never the shell (killing it closes the window)
        heads = kids.get(top, []) if top in procs and _is_shell(procs[top]["cmd"]) else [top]
        for h, r in [(h, r) for h in heads for r in run_roots(h, procs, kids)]:
            mine = rec is not None and (rec.get("exit") is None or _started_in(rec, procs[h], now))
            agent = rec.get("agent") if mine else None
            mate = agent if f"✦ {agent}" in mates else None   # only a live teammate's run may be killed
            out.append(entry(f"✦ {mate}" if mate else f"{name}-bg:{f[0]}", f[1], r, top, bg=True, nokill=mate is None))
    return out


def _once(ps):
    """ps() -> text, called at most once per overview build and parsed; {} when it fails."""
    box = []

    def get():
        if not box:
            try:
                box.append(parse_ps(ps()))
            except Exception:   # noqa: BLE001
                box.append({})
        return box[0]
    return get


def record(s, live, now, *, home, state_dir, tmux, th, spend, activity, mods=None, limits=None, pid_alive=_pid_alive, ps=None,
           heads=None):
    name = s["name"]
    root = s.get("path")
    try:
        view = planview.view(name, root or ".", home, state_dir, tmux)
    except Exception:   # noqa: BLE001 - a failing plan view leaves the plan empty
        view = dict(planview.EMPTY)
    try:
        spent = spend(root) if (spend and root) else None
    except Exception:   # noqa: BLE001
        spent = None
    arts, epoch = recent_artifacts(name)
    queue = queue_mode(view)
    return {"project": name, "path": s.get("path"), "attached": bool(s.get("attached")),
            "plan": plan_digest(view), "needs_you": needs_you(s, mods), "last_run": last_run(name, now),
            "lead": lead_state(s, (activity or {}).get(name), now, mods), "artifacts": arts, "epoch": epoch,
            "alerts": project_alerts(s, live, spent, th) + agent_alerts(s, mods, now, th), "spend_today": spent,
            "queue": queue, "owned": owned_tasks(name, view, tmux, mods, now) if queue else [],
            "awake": awake_live(state_dir, pid_alive), "pace": weekly_pace(limits, now),
            "runs": pane_runs(name, tmux, ps(), state_dir) if (queue and ps) else [], "agents": agents(s, mods, now, ps),
            "progress": progress(view, root, heads) if queue else None}


def build(sessions, live, now, *, home, state_dir, tmux, th=None, spend=None, activity=None, mods=None, limits=None, pid_alive=_pid_alive,
          ps=None, heads=None):
    th = th if th is not None else usage.DEFAULT_ALERTS
    sample = _once(ps) if ps else None
    projects = [record(s, live or [], now, home=home, state_dir=state_dir, tmux=tmux, th=th, spend=spend, activity=activity, mods=mods,
                       limits=limits, pid_alive=pid_alive, ps=sample, heads=heads)
                for s in sessions if not s["name"].startswith("_web-") and s["name"] != "overseer"]
    return {"generated": now, "projects": projects}


# ---------------------------------------------------------------- CLI

def line(r):
    """One compact line per project for `tmux-ctl overview`."""
    plan = r["plan"]
    parts = [r["project"].ljust(18)]
    parts.append(f"plan {plan['name'] or '-'} {plan['done']}/{plan['total']}" + ("" if plan["active"] else " (idle)"))
    if plan["in_progress"]:
        parts.append("▶ " + ", ".join(f"{t['subject'][:30]}→{t['owner'] or '?'}" for t in plan["in_progress"]))
    if r["needs_you"]:
        parts.append("NEEDS YOU: " + ", ".join(n["window"] for n in r["needs_you"]))
    lead = r["lead"]
    idle = f" {lead['idle_s'] // 60}m" if lead.get("idle_s") is not None and lead["status"] == "ready" else ""
    parts.append(f"lead {lead['status']}{idle}")
    run = r["last_run"]
    if run:
        ex = "running" if run["exit"] is None else f"exit {run['exit']}"
        parts.append(f"run {ex} {run['age_s'] // 60}m ago")
    if r["spend_today"] is not None:
        parts.append(f"${r['spend_today']:.2f} today")
    if r["alerts"]:
        parts.append("alerts " + ", ".join(a["label"] for a in r["alerts"]))
    return " · ".join(parts)


def board_overview(timeout=5):
    """The running board's /api/overview, or None when there is no board (no token file, connection refused)."""
    state = Path(os.environ.get("TMUX_DASH_STATE") or Path.home() / ".local" / "state" / "tmux-dash")
    try:
        tok = (state / "token").read_text().strip()
    except OSError:
        return None
    port = os.environ.get("TMUX_DASH_PORT", "7700")
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/{tok}/api/overview", timeout=timeout) as r:
            d = json.load(r)
    except (OSError, ValueError):
        return None
    return d if isinstance(d, dict) and "projects" in d else None


def local_overview():
    """A build from this process (no board): pane state from server.py's build, no usage data."""
    os.environ.setdefault("TMUX_DASH_TOKEN", "local")
    import server  # noqa: PLC0415 - heavy; only without a board
    now = time.time()
    st = server.build_state()
    ov = build(st["sessions"], [], now, home=Path.home() / ".claude", state_dir=artifacts.state_dir(), tmux=server.tmux,
               th=usage.thresholds()[0], spend=None, activity=server.window_activity())
    return {**ov, "events": [], "source": "local"}


def main(argv=None):
    ap = argparse.ArgumentParser(prog="overview")
    ap.add_argument("--project")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)
    ov = board_overview() or local_overview()
    if a.project:
        ov = {**ov, "projects": [p for p in ov["projects"] if p["project"] == a.project]}
        if not ov["projects"]:
            print(f"overview: no open project named {a.project}", file=sys.stderr)
            return 1
    if a.json:
        print(json.dumps(ov, ensure_ascii=False))
    elif not ov["projects"]:
        print(f"overview: {ov['error']}" if ov.get("error") else "no open projects")
    else:
        for p in ov["projects"]:
            print(line(p))
    return 0


if __name__ == "__main__":
    sys.exit(main())
