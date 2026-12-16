#!/usr/bin/env python3
"""tmux-dash: a localhost dashboard for tmux sessions, Claude agent teams and worker agents.

Serves one HTML page plus a small JSON API on 127.0.0.1. Live terminals are served by a
separate ttyd instance (see tmux-dash launcher); this server only tells the page where it is.

Security: binds 127.0.0.1 only; every request must carry the secret token in its path;
the Host header must be 127.0.0.1/localhost (blocks DNS rebinding); state-changing calls
need the token in an X-Dash-Token header too (blocks cross-site form posts).
Actions go through the same tested scripts as the tmux shortcuts (tmux-ctl, git).
"""
import hashlib
import json
import os
import re
import subprocess
import sys
import threading
import time
from datetime import datetime
from concurrent.futures import ThreadPoolExecutor
import http.server
from http.server import BaseHTTPRequestHandler
from pathlib import Path

HOME = Path.home()
HERE = Path(__file__).resolve().parent
BIN = HERE.parent / "bin"
TMUX_CTL = str(BIN / "tmux-ctl")
DEV = str(BIN / "dev")
sys.path.insert(0, str(HERE))
import tc_env  # noqa: E402
from paneclass import SHELLS, VERSION_RE, WAITING_RE, WORKING_RE, classify, input_has_text, is_claude_cmd, mod_records, mod_states, spinner_sample, tmux_cmd, usage_limit  # noqa: E402,F401
TMUX = tmux_cmd()   # which tmux server the board shows: bin/_tc_bins.zsh decides (tmux-dash passes TMUX_DASH_TMUX_ARGS)
import activity, artifacts, dirs, discord_controls, discord_dialogs, discord_digest, discord_feed, engine_lines, discord_ideas, discord_merge, discord_ops, gitlab_sync, ideas, lead_state, newproject, notify, overview, planview, restore, sessions, usage, watch, worktree_safety  # noqa: E402
from worktree_safety import claude_lock_owner  # noqa: E402,F401
discord_controls.BIN = BIN   # the controls step runs bin/tmux-ctl (discord_controls.py)
from urllib.parse import parse_qs, urlsplit  # noqa: E402

class ThreadingHTTPServer(http.server.ThreadingHTTPServer):
    def server_bind(self):
        """HTTPServer.server_bind calls socket.getfqdn(), a reverse-DNS lookup that hung 30s+ on the macOS CI runner; the name is unused here."""
        http.server.socketserver.TCPServer.server_bind(self)
        host, port = self.server_address[:2]
        self.server_name, self.server_port = host, port


TOKEN = os.environ["TMUX_DASH_TOKEN"]
PORT = int(os.environ.get("TMUX_DASH_PORT", "7700"))
TTYD_PORT = int(os.environ.get("TMUX_DASH_TTYD_PORT", "7701"))
ALLOWED_HOSTS = {f"127.0.0.1:{PORT}", f"localhost:{PORT}"}

SEP = "~|~"   # printable: tmux 3.4 on Linux prints control characters as octal escapes (\037) in list output

# Stale-server guard: remember when this process started and each module's mtime. On a request, and on each
# pass of the overview thread (checked at most every RELOAD_EVERY seconds), a changed module makes the
# process re-exec itself, so a code edit can never keep being served by an old process, browser open or not.
STARTED = time.time()
RELOAD_EVERY = 5
_reload = {"at": time.monotonic(), "mtimes": None}


def _module_mtimes():
    return {f.name: f.stat().st_mtime_ns for f in HERE.glob("*.py")}


_reload["mtimes"] = _module_mtimes()
_reload["bad"] = None   # the mtimes of the last state that failed validation, so it is not retried every 5 s


def _loads_cleanly():
    """Trial-compile server.py and import the other modules in a subprocess, so a mid-edit save never replaces a working server."""
    mods = sorted(f.stem for f in HERE.glob("*.py") if f.name != "server.py")
    code = ("import sys; compile(open(sys.argv[1]).read(), sys.argv[1], 'exec'); "
            "import importlib; [importlib.import_module(m) for m in sys.argv[2:]]")
    r = subprocess.run([sys.executable, "-B", "-c", code, str(HERE / "server.py"), *mods], cwd=str(HERE),
                       env={**os.environ, "PYTHONPATH": str(HERE)}, capture_output=True, text=True, timeout=30)
    if r.returncode != 0:
        print("tmux-dash: module changed but does not load; keeping the running server:\n" + r.stderr[-600:], flush=True)
    return r.returncode == 0


def code_changed():
    """True when a board module changed since startup and the new code loads; rate-limited to one disk scan per RELOAD_EVERY s."""
    now = time.monotonic()
    if now - _reload["at"] < RELOAD_EVERY:
        return False
    _reload["at"] = now
    try:
        cur = _module_mtimes()
        if cur == _reload["mtimes"] or cur == _reload["bad"]:
            return False
        if _loads_cleanly():
            return True
        _reload["bad"] = cur
        return False
    except (OSError, subprocess.SubprocessError):
        return False


def reexec_if_changed():
    """Replace this process with the new code when code_changed(); the pid stays the same."""
    if code_changed():
        print("tmux-dash: module changed, re-executing (in-flight requests on other threads are dropped)", flush=True)
        sys.stdout.flush()
        os.execv(sys.executable, [sys.executable, *sys.argv])

# Every process spawn costs ~0.5s on this Mac (endpoint security scans each exec), so
# subprocesses run in parallel, worktree info is cached, and concurrent polls share one result.
POOL = ThreadPoolExecutor(max_workers=12)
STATE_TTL = 1.5   # seconds a computed /api/state is reused
WT_TTL = 30       # seconds worktree info is fresh; older is served while a refresh runs


def tmux(*args, check=False):
    r = subprocess.run(TMUX + list(args), capture_output=True, text=True, timeout=10)
    if check and r.returncode != 0:
        raise RuntimeError(r.stderr.strip() or "tmux failed")
    return r.stdout


def tmux_env():
    """Environment for tmux-ctl / dev: point $TMUX at the same server we read."""
    env = dict(os.environ)
    sock = tmux("display", "-p", "#{socket_path}").strip()
    if sock:
        env["TMUX"] = f"{sock},0,0"
    env.pop("TMUX_PANE", None)
    return env


newproject._env_fn = tmux_env   # /new-project's tmux-ctl calls reach the server the board reads


def run_script(args, cwd=None, extra_env=None, timeout=30):
    env = tmux_env()
    env.update(extra_env or {})
    r = subprocess.run(args, capture_output=True, text=True, timeout=timeout, cwd=cwd, env=env)
    out = (r.stdout + r.stderr).strip()
    if r.returncode != 0:
        raise RuntimeError(out or f"exit {r.returncode}")
    if len(args) > 3 and str(args[1]) == "dialog" and str(args[3]) == "rows":
        return r.stdout   # `dialog <pane> rows`: its rows become `type --expect`, so the first row's leading indent must survive
    return out


LINES = 40   # rows captured per pane: the classifier reads the last 12, the preview the last 10 non-empty
MARK = SEP + "@@pane@@"   # pane boundary in a chained capture; printable, because tmux on Linux escapes control characters (SEP is printable for the same reason)


def _rows(txt):
    rows = [l.rstrip() for l in txt.splitlines()]
    while rows and not rows[-1]:
        rows.pop()
    return rows


def pane_text(target, lines=LINES):
    return _rows(tmux("capture-pane", "-p", "-J", "-t", target, "-S", f"-{lines}"))


def _capture_cmd(ids):
    """`display -p <marker> ; capture-pane -p ; ...` for every pane, to chain into one tmux exec."""
    cmd = []
    for p in ids:
        cmd += [";", "display-message", "-p", "-t", p, MARK + "#{pane_id}",
                ";", "capture-pane", "-p", "-J", "-t", p, "-S", f"-{LINES}"]
    return cmd


def _split_captures(txt):
    out = {}
    for chunk in txt.split(MARK)[1:]:
        pid, _, body = chunk.partition("\n")
        if pid:
            out[pid] = _rows(body)
    return out


def capture_panes(ids):
    """{pane_id: rows} for all ids in ONE tmux exec. A pane that vanished since it was listed aborts the sequence
    (tmux stops at the failing command), so whatever is missing from the output is captured on its own afterwards."""
    ids = list(dict.fromkeys(ids))
    out = {}
    if not ids:
        return out
    out.update(_split_captures(tmux(*_capture_cmd(ids)[1:])))
    missing = [p for p in ids if p not in out]
    for p, rows in zip(missing, POOL.map(pane_text, missing)):
        out[p] = rows
    return out


# One tmux exec per build: list-panes chained with the captures of the panes the previous build saw. The exec is
# the cost (20-50 ms on this Mac), not the capture output (15 chained captures cost the same as one), so this beats
# "list, then capture only the panes with new activity" (2 execs) and leaves no staleness question: every pane is
# re-read every build. Panes that appeared since the last build are captured in one more chained exec.
_last = {"windows": {},   # session -> {window_name: window_index}, every session (also -bg), from the last build
         "panes": []}     # pane ids of the last build


def window_index(sess, win):
    try:
        state()   # refresh the map when the cached state is older than STATE_TTL
    except Exception:
        pass
    return _last["windows"].get(sess, {}).get(win)


def preview(rows, n=10):
    keep = [r for r in rows if r.strip() and not set(r.strip()) <= set("─━═-│ ")]
    return keep[-n:]


_state_lock = threading.Lock()
_state_cache = {"at": 0.0, "value": None}


def state():
    """Shared, briefly cached build_state(): a slow build never stacks up behind polling."""
    with _state_lock:
        if _state_cache["value"] is not None and time.monotonic() - _state_cache["at"] < STATE_TTL:
            return _state_cache["value"]
        value = build_state()
        _state_cache.update(at=time.monotonic(), value=value)
        return value


VENDOR = {"marked.min.js", "purify.min.js"}


def vendor_file(name):
    return HERE / "vendor" / name if name in VENDOR else None


COMMENTS = artifacts.CommentQueue()
ENGINE_LINE_STATE = {}   # project -> engine_lines in-flight state (memory only: the cursor file is the durable part)
INDEXER = None   # usage.Indexer, set only when run as a script (see __main__)
NOTIFIER = notify.Notifier()   # TC_NOTIFY=0 turns banners and the events list off
WATCH = watch.Watch(run=lambda argv: run_script([TMUX_CTL, *argv], timeout=30),   # the night watch; TC_WATCH=0 turns it off
                    nudge=lambda project, line: COMMENTS.add_line(project, line),
                    alert=None if os.environ.get("TC_DISCORD_ALERTS") == "0" else notify.discord_sink,
                    tell=lambda pane, line: tell_pane(pane, line), keys=lambda pane, key: send_key(pane, key))
OVERSEER_SESSION = "overseer"   # the read-only overseer's tmux session: never a project card
TERMINAL_SESSION = os.environ.get("TC_TERMINAL_SESSION", "main")   # the session new terminals attach to: no card unless Claude runs in it; "" shows it always
OVERVIEW_EVERY = 10   # seconds between overview builds (the notifier thread) and the cache life of /api/overview
NAME_RE = re.compile(r"[A-Za-z0-9_-][A-Za-z0-9._-]*")   # the same rule as ideas.py


def project_arg(q):
    sess = (q.get("session") or [""])[0]
    if not NAME_RE.fullmatch(sess):
        raise ValueError("bad session")
    return sess


def send_line(pane, text):
    tmux("send-keys", "-t", pane, "-l", "--", text, check=True)
    time.sleep(0.2)
    tmux("send-keys", "-t", pane, "Enter", check=True)


def send_key(pane, key):
    """One tmux key name (Escape) to a pane: the stall watch's interrupt (spec 2026-11-26-stall-watch-design.md D3, D4).
    A pane left in a tmux mode (scrolled up in copy mode, a clock, a tree) would take the key itself, so the mode is left
    first: `copy-mode -q` ends every mode, where `send-keys -X cancel` fails outside copy mode."""
    if tmux("display-message", "-p", "-t", pane, "#{pane_in_mode}", check=True).strip() not in ("", "0"):
        tmux("copy-mode", "-q", "-t", pane, check=True)
    tmux("send-keys", "-t", pane, key, check=True)


def branch_heads(repo):
    """`<sha> <ref>` per local branch: the queue standstill's branch fingerprint (stall watch spec D5). Raises when git fails."""
    r = git(repo, "for-each-ref", "--format=%(objectname) %(refname)", "refs/heads/")
    if r.returncode != 0:
        raise RuntimeError(r.stderr.strip() or "git for-each-ref failed")
    return r.stdout


def _input_busy(pane):
    try:   # -e keeps the escape sequences: a dimmed suggested prompt is not typed input
        return input_has_text(_rows(tmux("capture-pane", "-p", "-e", "-J", "-t", pane, "-S", "-40")))
    except Exception:
        return True   # cannot tell: hold the comment


def tell_pane(pane, line):
    """The run watch's teammate line: typed into <pane> (text + Enter) unless text sits in its input; False = held."""
    if _input_busy(pane):
        return False
    send_line(pane, line)
    return True


def ps_text():
    """One process sample for the run watch (overview.PS_ARGV), called at most once per overview build."""
    return subprocess.run(list(overview.PS_ARGV), capture_output=True, text=True, timeout=10).stdout


def lead_running(project):
    """A Claude runs in pane 0 of <project>'s window claude, where lines for the lead are typed."""
    try:
        cmd = tmux("list-panes", "-t", f"={project}:=claude", "-F", "#{pane_current_command}", check=True).split("\n")[0].strip()
    except Exception:  # noqa: BLE001 -- no window, no session or no answer: no lead
        return False
    return bool(cmd) and is_claude_cmd(cmd)


def discord_line(project, text):
    """COMMENTS.add_line for a line a Discord click or reaction makes for the lead. With the engine desk on there is
    normally none: then the line is refused with a reply (discord_controls.NoLead), never held for a later lead."""
    if tc_env.desk_on(project) and not lead_running(project):
        discord_controls.refuse(project, text)
        raise discord_controls.NoLead()
    COMMENTS.add_line(project, text, discord=True)


def deliver_comments(sessions):
    for s in sessions:
        if not COMMENTS.pending(s["name"]):
            continue
        lead = next((w["panes"][0] for w in s["windows"] if w["name"] == "claude" and w["panes"]), None)
        if (lead is None or lead["kind"] != "claude") and tc_env.desk_on(s["name"]):   # the lead it was queued for is gone
            for line in COMMENTS.drop_discord(s["name"]):
                discord_controls.refuse(s["name"], line)
        for w in s["windows"]:
            if w["name"] == "claude" and w["panes"]:
                p = w["panes"][0]
                COMMENTS.deliver(s["name"], p["id"], p["kind"], p["status"], send_line,
                                 input_has_text=lambda pane: _input_busy(pane))


def last_sweep(max_bytes=65536):
    """Counts of the latest sweep run in the engine's log: {"at": "HH:MM", "removed": n, "stale": n}, or None.
    A run is the trailing lines within 10 minutes of the last one; would-remove (dry-run) lines don't count."""
    try:
        with open(worktree_safety.state_dir() / "worktree-sweep.log", "rb") as f:
            f.seek(0, os.SEEK_END)
            f.seek(max(0, f.tell() - max_bytes))
            text = f.read().decode("utf-8", "replace")
    except OSError:
        return None
    rows = []
    for line in text.splitlines():
        f = line.split("\t")
        if len(f) == 5 and f[2] != "would-remove":
            try:
                rows.append((datetime.fromisoformat(f[0]), f[2]))
            except ValueError:
                pass
    if not rows:
        return None
    last = rows[-1][0]
    run = [r for r in rows if 0 <= (last - r[0]).total_seconds() <= 600]
    return {"at": run[0][0].strftime("%H:%M"), "removed": sum(1 for r in run if r[1] == "removed"),
            "stale": sum(1 for r in run if r[1] == "stale")}


DC_PLUGIN = "plugin:discord@claude-plugins-official"


def has_discord_channel(args):
    """True when argv lists the Discord plugin after a --channels token, or has --channels=<plugin>."""
    seen = False
    for tok in args.split():
        if tok == "--channels":
            seen = True
        elif tok == "--channels=" + DC_PLUGIN or (seen and tok == DC_PLUGIN):
            return True
    return False


def proc_table():
    """{pid: (ppid, args)} for every process, from one `ps -A -o pid=,ppid=,args=`; {} when ps fails."""
    try:
        out = subprocess.run(["ps", "-A", "-o", "pid=,ppid=,args="], capture_output=True, text=True, timeout=5).stdout
    except (OSError, subprocess.SubprocessError):
        return {}
    table = {}
    for line in out.splitlines():
        f = line.split(None, 2)
        if len(f) >= 2 and f[0].isdigit() and f[1].isdigit():
            table[int(f[0])] = (int(f[1]), f[2] if len(f) > 2 else "")
    return table


def discord_leads(leads):
    """Set of pane ids, from [(pane id, pane_pid)], whose process tree runs claude with the Discord channel."""
    table = proc_table()
    kids = {}
    for pid, (ppid, _) in table.items():
        kids.setdefault(ppid, []).append(pid)
    on = set()
    for pane_id, root in leads:
        todo, seen = [root], set()
        while todo:
            pid = todo.pop()
            if pid in seen:
                continue
            seen.add(pid)
            if has_discord_channel(table.get(pid, (0, ""))[1]):
                on.add(pane_id)
                break
            todo.extend(kids.get(pid, ()))
    return on


def _overseer_sessions(every, rows_by):
    """[session] for the overseer's `claude` window, for line delivery only (build_state keeps it off the cards)."""
    if not COMMENTS.pending(OVERSEER_SESSION):
        return []   # no waiting line: skip the per-pane capture
    panes = []
    for f in every:
        if f[0] == OVERSEER_SESSION and f[3] == "claude":
            kind, status = classify(f[9], rows_by.get(f[7]) or capture_panes([f[7]]).get(f[7], []), f[4] == "1", None)
            panes.append({"id": f[7], "kind": kind, "status": status})
    return [{"name": OVERSEER_SESSION, "windows": [{"name": "claude", "panes": panes}]}] if panes else []


def label_waiting_on_lead(sessions):
    """A pane in status waiting-on-lead gets `waiting_on`: the name of its session's lead window (`claude` in a dev session)."""
    for s in sessions:
        lead = next((w["name"] for w in s["windows"] if w["name"] == "claude" and not w.get("teammate")), None)
        for w in s["windows"]:
            for p in w["panes"]:
                if p["status"] == "waiting-on-lead" and lead:
                    p["waiting_on"] = lead


def _lead_root(p):
    """The lead view's root: sessions.session_root, or "" when the project folder is gone (shown, not raised)."""
    try:
        return str(sessions.session_root(tmux, p))
    except sessions.FolderGone:
        return ""


CWD_EVERY = 60   # seconds between checks of the tmux server's own cwd (spec restart-recovery §4)
_cwd_check = {"at": None, "msg": ""}


def server_warning(now=None):
    """restore.tmux_server_cwd's warning, "" when none; re-checked at most every CWD_EVERY seconds. Never raises."""
    now = time.monotonic() if now is None else now
    if _cwd_check["at"] is None or now - _cwd_check["at"] >= CWD_EVERY:
        try:
            msg = restore.tmux_server_cwd(tmux=TMUX) or ""
        except Exception:   # noqa: BLE001 -- a failed check is no warning; it never breaks the state poll
            msg = ""
        _cwd_check.update(at=now, msg=msg)
    return _cwd_check["msg"]


def build_state():
    fmt = SEP.join([
        "#{session_name}", "#{session_attached}", "#{window_index}", "#{window_name}",
        "#{window_bell_flag}", "#{@tc_agent}", "#{pane_index}", "#{pane_id}", "#{pane_title}",
        "#{pane_current_command}", "#{pane_current_path}", "#{pane_active}", "#{window_active}",
        "#{@tc_teammate}", "#{@tc_bg}", "#{session_path}", "#{pane_pid}",
    ])
    listing, _, captured = tmux("list-panes", "-a", "-F", fmt, *_capture_cmd(_last["panes"])).partition(MARK)
    every = [f for f in (l.split(SEP) for l in listing.splitlines()) if len(f) == 17]
    windows = {}
    for f in every:
        windows.setdefault(f[0], {})[f[3]] = int(f[2])
    _last["windows"] = windows
    panes = [f for f in every if not f[0].startswith("_web-") and f[14] != "1" and f[0] != OVERSEER_SESSION]
    if TERMINAL_SESSION:
        has_claude = any(f[0] == TERMINAL_SESSION and is_claude_cmd(f[9]) for f in panes)
        if not has_claude:
            panes = [f for f in panes if f[0] != TERMINAL_SESSION]
    ids = list(dict.fromkeys(f[7] for f in panes))
    rows_by = _split_captures(MARK + captured) if captured else {}
    rows_by.update(capture_panes([p for p in ids if p not in rows_by]))   # new since the last build, or after an abort
    _last["panes"] = ids
    mods = mod_states()   # one listing per poll
    by_sess = {}
    leads = []   # (pane id, pane_pid): kind claude in the session's `claude` window, as index.html orchestrator() picks it
    for f in panes:
        sess, attached, widx, wname, bell, agent, pidx, pid, title, cmd, path, pact, wact, mate = f[:14]
        rows = rows_by[pid]
        if sess not in by_sess:
            by_sess[sess] = {"name": sess, "attached": attached != "0", "windows": {}, "path": sessions.root_for(f[15]) or f[15]}
        s = by_sess[sess]
        w = s["windows"].setdefault(widx, {
            "index": int(widx), "name": wname, "bell": bell == "1",
            "worker": agent == "1", "teammate": mate == "1", "active": wact == "1", "panes": [],
        })
        kind, status = classify(cmd, rows, bell == "1", mods.get(pid))
        w["panes"].append({
            "id": pid, "index": int(pidx), "title": title, "command": cmd, "path": path,
            "active": pact == "1", "kind": kind, "status": status, "preview": preview(rows), "discord": False,
            "spinner": list(spinner_sample(rows)) if kind == "claude" else [False, None],   # the stall watch's sample (D1)
            "pid": int(f[16]) if f[16].isdigit() else None,
            "limit": usage_limit(rows) if kind == "claude" else None,   # the stall watch's hold (D9)
        })
        if wname == "claude" and kind == "claude" and mate != "1" and f[16].isdigit():
            leads.append((pid, int(f[16])))
    if leads:   # one ps per build, never per pane
        on = discord_leads(leads)
        for s in by_sess.values():
            for w in s["windows"].values():
                for p in w["panes"]:
                    p["discord"] = p["id"] in on
    out = list(by_sess.values())
    for s in out:  # not on POOL: worktrees() itself waits on POOL jobs
        s["windows"] = sorted(s["windows"].values(), key=lambda w: w["index"])
        s["worktrees"] = cached_worktrees(s["path"])
    out.sort(key=lambda s: (not s["attached"], s["name"]))
    label_waiting_on_lead(out)
    global _dialog_sessions
    seen = out + _overseer_sessions(every, rows_by)
    _dialog_sessions = seen   # the dialog scan of the next feed tick reads these panes
    deliver_comments(seen)   # the overseer gets queued lines (/ideas) but never a card
    snap = INDEXER.snapshot() if INDEXER else []
    usage.card_alerts(out, snap)
    usage.card_labels(out, snap)
    return {"sessions": out, "ttyd": {"port": TTYD_PORT, "base": f"/{TOKEN}-tty"}, "last_sweep": last_sweep(),
            "server_warning": server_warning()}



# ---------------------------------------------------------------- overview and notifier

_overview_lock = threading.Lock()
_dialog_sessions = []   # the sessions (plus the overseer's) of the last build_state, for discord_dialogs.scan
_overview_cache = {"at": 0.0, "value": None}


def window_activity():
    """{session: {window name: epoch of the window's last activity}} from one list-windows -a (#{window_activity})."""
    out = {}
    for line in tmux("list-windows", "-a", "-F", SEP.join(["#{session_name}", "#{window_name}", "#{window_activity}"])).splitlines():
        f = line.split(SEP)
        if len(f) == 3 and f[2].isdigit():
            out.setdefault(f[0], {})[f[1]] = int(f[2])
    return out


def spend_today(repo, now):
    """USD the project spent since local midnight, from the usage index; None when the index can't be read."""
    conn = None
    try:
        conn = usage.connect(usage.db_path())
        return usage.spend_since(conn, repo, usage._midnight(now, 0), usage.load_prices())
    except Exception:   # noqa: BLE001 - sqlite locked or corrupt: the digest shows no spend
        return None
    finally:
        if conn is not None:
            conn.close()


def overseer_info():
    """{"session", "running", "window_index"} from the last state build's window map."""
    wins = _last["windows"].get(OVERSEER_SESSION)
    return {"session": OVERSEER_SESSION, "running": bool(wins), "window_index": (wins or {}).get("claude")}


_overseer_checked = None   # time.monotonic() of the last ensure run while the session existed
OVERSEER_RECHECK_S = 60


def ensure_overseer():
    """Start the overseer when a project with a claude window exists and the overseer session doesn't (TC_OVERSEER=0: never).
    When the session exists, run bin/tmux-overseer at most once per OVERSEER_RECHECK_S: it retypes the command if Claude exited
    at a shell, and has its own rate limit. The script decides; it is also the dev-layout and session-closed path."""
    global _overseer_checked
    if os.environ.get("TC_OVERSEER") == "0":
        return
    if OVERSEER_SESSION in _last["windows"]:
        now = time.monotonic()
        if _overseer_checked is not None and now - _overseer_checked < OVERSEER_RECHECK_S:
            return
        _overseer_checked = now
    elif not any("claude" in w for s, w in _last["windows"].items() if not s.startswith("_web-") and not s.endswith("-bg")):
        return
    try:
        run_script([str(BIN / "tmux-overseer"), "ensure"], timeout=20)
    except Exception as e:   # noqa: BLE001 - never on the request path's error budget
        print(f"tmux-dash: overseer ensure failed: {e}", file=sys.stderr, flush=True)


_discord_checked = {}   # project -> time.monotonic() of the last bridge ensure
DISCORD_RECHECK_S = 60


def ensure_discord_bridges(records):
    """For each project with a bot token (<dir>/.env) and a bridge.json channel, run `tmux-ctl discord bridge start` at most
    once per DISCORD_RECHECK_S (the script is a no-op when the bridge runs). TC_DISCORD_BRIDGE=0: never."""
    if os.environ.get("TC_DISCORD_BRIDGE") == "0":
        return
    for r in records:
        p = r["project"]
        try:
            if not ((tc_env.discord_dir(p) / ".env").is_file() and discord_feed.channel_of(p)):
                continue
            now = time.monotonic()
            last = _discord_checked.get(p)
            if last is not None and now - last < DISCORD_RECHECK_S:
                continue
            _discord_checked[p] = now
            run_script([str(BIN / "tmux-ctl"), "discord", "bridge", "start", "--keeper", "--project", p], timeout=20)
        except Exception as e:   # noqa: BLE001 - never on the request path's error budget
            print(f"tmux-dash: discord bridge ensure failed ({p}): {e}", file=sys.stderr, flush=True)
    try:   # the ops bot: one bridge for all projects, same 60 s recheck
        ops = tc_env.ops_dir()
        if (ops / ".env").is_file() and discord_ops.configured():
            now = time.monotonic()
            last = _discord_checked.get("_ops")
            if last is None or now - last >= DISCORD_RECHECK_S:
                _discord_checked["_ops"] = now
                run_script([str(BIN / "tmux-ctl"), "discord", "bridge", "start", "--keeper", "--ops"], timeout=20)
    except Exception as e:   # noqa: BLE001
        print(f"tmux-dash: discord bridge ensure failed (ops): {e}", file=sys.stderr, flush=True)


def _gates(project, tasks, now):
    """The project's pending user-gate tasks as Discord messages; a failure is logged and never skips the feed tick."""
    try:
        discord_dialogs.gates(project, tasks, now)
    except Exception as e:   # noqa: BLE001
        print(f"tmux-dash: discord gates failed ({project}): {type(e).__name__}: {e}", file=sys.stderr, flush=True)


def lead_infos(projects, lead_sids, lead_pids):
    """{project: lead info} for discord_ops views.json: the `claude` window's pane, pane pid, claude pid, session id and
    state (waiting | busy | idle, from paneclass.classify). A project without that window is left out."""
    out = {}
    for p in projects:
        try:
            raw = tmux("display", "-p", "-t", f"={p}:claude", "#{pane_id}\t#{pane_pid}\t#{pane_current_command}\t#{window_bell_flag}").strip()
            if not raw:
                continue   # no claude window
            pane, ppid, cmd, bell = raw.split("\t")
            rows = capture_panes([pane]).get(pane, [])
            status = classify(cmd, rows, bell == "1", mod_states().get(pane))[1]
            out[p] = {"window": "claude", "pane": pane, "pane_pid": int(ppid), "pid": lead_pids.get(p) or 0,
                      "session_id": lead_sids.get(p) or "", "root": _lead_root(p),
                      "state": "waiting" if status in ("waiting", "waiting-on-lead") else "busy" if status == "working" else "idle"}
        except Exception as e:   # noqa: BLE001 -- no claude window or a bad capture: the project has no lead view
            print(f"tmux-dash: lead info skipped ({p}): {type(e).__name__}: {e}", file=sys.stderr, flush=True)
    return out


def read_limits(now):
    """The plan limits from the statusline taps, or None when there are none (the one tap read every tick shares)."""
    try:
        return usage.plan_limits(usage.tap_entries(now, 10 ** 9))
    except Exception:   # noqa: BLE001 -- no taps: the lines show "?", the card "—", the pace stays None
        return None


def lead_state_tick(records, now):
    """lead-state.json for each bridged project (spec 2026-11-23-remote-lead-liveness §1). TC_LEAD_STATE=0: never."""
    if os.environ.get("TC_LEAD_STATE") == "0":
        return
    home = HOME / ".claude"

    def holder_of(p):
        raw = tmux("display", "-p", "-t", f"={p}:claude", "#{pane_id}\t#{pane_pid}").strip()
        if not raw:
            return False
        pane, ppid = raw.split("\t")
        return pane in discord_leads([(pane, int(ppid))])

    lead_state.tick(records, now, holder_of=holder_of, sid_of=lambda p: planview.lead_entry(p, home, tmux)[0], home=home)


def feed_tick(records, now, live=None, limits=None):
    """The discord feed for each project with a channel: tick (derive, spool, card), then the controls step (inbound events); the dialog scan runs once before them.
    A failure in one project is logged and never breaks the overview or the next project."""
    home = HOME / ".claude"
    ops_on = discord_ops.configured()
    if limits is None:
        limits = read_limits(now)
    try:   # once per tick, before the projects: it covers every session, with or without a channel
        discord_dialogs.scan(_dialog_sessions, now, run=lambda argv: run_script(argv, timeout=20))
    except Exception as e:   # noqa: BLE001
        print(f"tmux-dash: discord dialogs failed: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
    lead_sids, lead_pids = {}, {}
    tasks_by_project = {}   # the ops card and views cover every project, with or without a channel of its own
    for r in records:
        p = r["project"]
        try:
            if not discord_feed.channel_of(p):
                if ops_on:
                    sid, pid, started = planview.lead_entry(p, home, tmux)
                    lead_sids[p], lead_pids[p] = sid, pid
                    tasks_by_project[p] = planview.raw_live_list(home, sid, pid, started)[1]
                    _gates(p, tasks_by_project[p], now)
                continue
            sid, pid, started = planview.lead_entry(p, home, tmux)
            lead_sids[p], lead_pids[p] = sid, pid
            list_id, tasks = planview.raw_live_list(home, sid, pid, started)
            tasks_by_project[p] = tasks
            _gates(p, tasks, now)
            discord_feed.tick(p, r, r.get("path") or ".", now, lead_tasks=tasks, list_id=list_id,
                              live=live, limits=limits, lead_sid=sid)
        except Exception as e:   # noqa: BLE001
            print(f"tmux-dash: discord feed failed ({p}): {type(e).__name__}: {e}", file=sys.stderr, flush=True)
        try:
            discord_controls.step(p, r, now, run=lambda argv, p=p: run_script(argv, extra_env={"TC_SESSION": p}, timeout=20),
                                  add_line=discord_line, lead_run=lambda argv: run_script(argv, timeout=120))
        except Exception as e:   # noqa: BLE001 -- a tick error does not skip the controls step, and vice versa
            print(f"tmux-dash: discord controls failed ({p}): {type(e).__name__}: {e}", file=sys.stderr, flush=True)
        try:
            engine_lines.tick(p, lambda text, p=p: COMMENTS.add_line(p, text), lambda p=p: [c["text"] for c in COMMENTS.pending(p) if "text" in c],
                              ENGINE_LINE_STATE.setdefault(p, {}))
        except Exception as e:   # noqa: BLE001 -- engine lines never break the other steps
            print(f"tmux-dash: engine lines failed ({p}): {type(e).__name__}: {e}", file=sys.stderr, flush=True)
    if ops_on:
        ops_tick(records, tasks_by_project, now, limits=limits, live=live, lead_sids=lead_sids,
                 lead_info=lead_infos([r["project"] for r in records], lead_sids, lead_pids))


def ops_tick(records, tasks_by_project, now, limits=None, live=None, lead_sids=None, lead_info=None):
    """The ops bot: one tick (card, views, approvals) then one pass over its events, after every project's step.
    A failure in either is logged and never breaks the overview."""
    for p in (r["project"] for r in records):
        tasks_by_project.setdefault(p, [])   # a project whose lead list could not be read still appears on the card
    if limits is None:
        limits = read_limits(now)
    try:
        discord_ops.tick(records, tasks_by_project, limits, now, COMMENTS.add_line, live=live, lead_sids=lead_sids,
                         lead_info=lead_info, holder_panes=discord_leads)
    except Exception as e:   # noqa: BLE001
        print(f"tmux-dash: discord ops failed: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
    try:
        discord_ops.consume(discord_line, lambda argv: run_script(argv, timeout=20), now, on_merge=discord_merge.on_merge,
                             lead_run=lambda argv: run_script(argv, timeout=120))
    except Exception as e:   # noqa: BLE001
        print(f"tmux-dash: discord ops failed: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
    try:
        discord_ideas.expire(time.time())
    except Exception as e:   # noqa: BLE001
        print(f"tmux-dash: ideas expire failed: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
    try:
        discord_digest.tick(records, limits, now)
    except Exception as e:   # noqa: BLE001
        print(f"tmux-dash: discord ops failed: {type(e).__name__}: {e}", file=sys.stderr, flush=True)


def build_overview(now=None, limits=None):
    now = now or time.time()
    st = state()
    live = INDEXER.snapshot() if INDEXER else []
    th, _ = usage.thresholds()
    if limits is None:
        limits = read_limits(now)
    return overview.build(st["sessions"], live, now, home=HOME / ".claude", state_dir=tc_env.state_dir(), tmux=tmux, th=th,
                          spend=lambda repo: spend_today(repo, now), activity=window_activity(), mods=mod_records(now), limits=limits,
                          ps=ps_text, heads=branch_heads)


def observe_overview(ov):
    """The notifier, then the night watch on its events. A failing watch is logged and never breaks the overview."""
    events = NOTIFIER.observe(ov)
    if os.environ.get("TC_WATCH") != "0":
        try:
            WATCH.observe(ov, events)
        except Exception as e:   # noqa: BLE001
            print(f"tmux-dash: watch failed: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
    return events


def write_heartbeat(ov, now):
    """<state_dir>/watch/heartbeat for the bridge's board-down alarm: {"at", "queue": [projects in queue mode]}. Never raises."""
    p = tc_env.state_dir() / "watch" / "heartbeat"
    queue = sorted(x["project"] for x in ov.get("projects") or [] if x.get("queue"))
    try:
        p.parent.mkdir(parents=True, exist_ok=True)
        tmp = p.with_name(p.name + ".tmp")
        tmp.write_text(json.dumps({"at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now)), "queue": queue}))
        os.replace(tmp, p)
    except OSError as e:
        print(f"tmux-dash: heartbeat failed: {e}", file=sys.stderr, flush=True)


FEED_TAIL = 256 * 1024


def watchdog_age(project, now):
    """Seconds since the last `watchdog_beat` line in the last 256 KiB of the project's feed, else None."""
    try:
        with open(tc_env.feed_path(project), "rb") as f:
            f.seek(max(0, f.seek(0, os.SEEK_END) - FEED_TAIL))
            lines = f.read().splitlines()
    except OSError:
        return None
    for line in reversed(lines):
        try:
            row = json.loads(line)
            if row["kind"] == "watchdog_beat":
                return int(now - row["ts"])
        except (ValueError, TypeError, KeyError):
            continue
    return None


def with_watchdog_age(ov, now):
    """A copy of the overview whose projects carry `watchdog_age_s`."""
    return {**ov, "projects": [{**p, "watchdog_age_s": watchdog_age(p["project"], now)} for p in ov.get("projects") or []]}


def overview_payload():
    """The /api/overview body: a fresh overview at most every OVERVIEW_EVERY seconds, observed by the notifier, plus its events."""
    with _overview_lock:
        if _overview_cache["value"] is not None and time.monotonic() - _overview_cache["at"] < OVERVIEW_EVERY:
            return _overview_cache["value"]
        now = time.time()
        limits = read_limits(now)   # the tick's one tap read: the overview (pace) and feed_tick/ops_tick share it
        ov = build_overview(now, limits)
        observe_overview(ov)
        write_heartbeat(ov, now)
        value = {**with_watchdog_age(ov, now), "events": NOTIFIER.recent(), "overseer": overseer_info()}
        _overview_cache.update(at=time.monotonic(), value=value)
    ensure_overseer()   # once per fresh build, outside the lock: its run_script can take up to 20 s and must not stall /api/overview
    ensure_discord_bridges(ov["projects"])
    feed_tick(ov["projects"], ov["generated"], live=INDEXER.snapshot() if INDEXER else [], limits=limits)
    try:
        lead_state_tick(ov["projects"], ov["generated"])
    except Exception as e:   # noqa: BLE001 - never breaks the overview
        print(f"tmux-dash: lead state failed: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
    return value


def overview_loop():
    """The notifier thread: builds the overview every OVERVIEW_EVERY seconds, so events fire with no browser open."""
    logged = set()
    while True:
        reexec_if_changed()   # the Discord controls step runs from this loop: it must not stay on old code with no browser open
        try:
            overview_payload()
        except Exception as e:   # noqa: BLE001 - tmux down, etc.: log once, keep going
            key = f"{type(e).__name__}: {e}"
            if key not in logged:
                logged.add(key)
                print(f"tmux-dash: overview: {key}", file=sys.stderr, flush=True)
        time.sleep(OVERVIEW_EVERY)


def label_targets(run=None):
    """Sessions shaped like build_state's, with each window's current @tc_label; one list-panes, no captures."""
    fmt = SEP.join(["#{session_name}", "#{window_index}", "#{window_name}", "#{@tc_agent}", "#{@tc_teammate}",
                    "#{@tc_bg}", "#{pane_id}", "#{pane_current_path}", "#{@tc_label}", "#{session_path}"])
    by_sess = {}
    for f in ((run or tmux)("list-panes", "-a", "-F", fmt).splitlines()):
        f = f.split(SEP)
        if len(f) != 10 or f[0].startswith("_web-") or f[5] == "1":
            continue
        sess, widx, wname, agent, mate, _, pid, path, label, start = f
        if sess not in by_sess:
            by_sess[sess] = {"name": sess, "path": sessions.root_for(start) or start, "windows": {}}
        s = by_sess[sess]
        w = s["windows"].setdefault(widx, {"name": wname, "worker": agent == "1", "teammate": mate == "1",
                                           "label": label, "panes": []})
        w["panes"].append({"id": pid, "path": path})
    for s in by_sess.values():
        s["windows"] = [s["windows"][k] for k in sorted(s["windows"], key=int)]
    return list(by_sess.values())


def sync_labels(live, run=None):
    """Keep each agent window's @tc_label equal to its usage label; unset it when no live session matches.

    Runs in the indexer thread (Indexer on_snapshot), never on the api/state path. Writes only on change.
    """
    run = run or tmux
    sessions = label_targets(run)
    current = {p["id"]: w["label"] for s in sessions for w in s["windows"] for p in w["panes"]}
    for pane, e in usage.card_labels(sessions, live).items():
        want = e["label"] if e else ""
        if want == current.get(pane, ""):
            continue
        if want:
            run("set-option", "-w", "-t", pane, "@tc_label", want)
        else:
            run("set-option", "-wu", "-t", pane, "@tc_label")


def git(path, *args):
    return subprocess.run(["git", "-C", path] + list(args), capture_output=True, text=True, timeout=10)


def worktrees(path):
    if not path:
        return None
    r = git(path, "worktree", "list", "--porcelain")
    if r.returncode != 0:
        return None
    blocks, cur = [], {}
    for line in r.stdout.splitlines() + [""]:
        if line.startswith("worktree "):
            cur["path"] = line[9:]
        elif line.startswith("branch refs/heads/"):
            cur["branch"] = line[18:]
        elif line.startswith("locked"):
            cur["locked"] = line[7:] or "locked"
        elif not line and cur:
            blocks.append(cur)
            cur = {}
    if not blocks:
        return None
    main = blocks[0]["path"]
    agents = [b for b in blocks[1:] if "/.claude/worktrees/" in b["path"]]
    current_f = POOL.submit(lambda: git(main, "branch", "--show-current").stdout.strip())
    base_f = POOL.submit(lambda: git(main, "symbolic-ref", "--short", "refs/remotes/origin/HEAD").stdout.strip() or "main")
    ages_f = POOL.submit(git, main, "for-each-ref", "--format=%(refname:short)%09%(committerdate:relative)", "refs/heads/")
    dirty_f = [POOL.submit(git, b["path"], "status", "--porcelain") for b in agents]
    current, base = current_f.result(), base_f.result()
    merged_f = [POOL.submit(git, main, "for-each-ref", "--format=%(refname:short)", f"--merged={ref}", "refs/heads/")
                for ref in {current, base} if ref]
    merged_set = {l for f in merged_f for l in f.result().stdout.splitlines()}
    ages = dict(l.split("\t", 1) for l in ages_f.result().stdout.splitlines() if "\t" in l)
    try:   # offline: the poll never runs `git fetch` or glab
        states = {i["path"]: i for i in worktree_safety.classify(main, fetch=False)["items"]}
    except Exception:
        states = {}
    items = []
    for b, d in zip(agents, dirty_f):
        br = b.get("branch")
        age = ages.get(br) if br else git(b["path"], "log", "-1", "--format=%cr").stdout.strip()
        items.append({"path": b["path"], "name": Path(b["path"]).name, "branch": br,
                      # classify ignores untracked/ignored symlinks; take its verdict so the row agrees with `state`
                      "dirty": (states[b["path"]]["state"] == "dirty") if b["path"] in states else bool(d.result().stdout.strip()),
                      "merged": bool(br) and br in merged_set,
                      "age": age or "", "locked": b.get("locked"),
                      "state": states.get(b["path"], {}).get("state"), "reason": states.get(b["path"], {}).get("reason", ""),
                      "age_days": states.get(b["path"], {}).get("age_days")})
    return {"repo": main, "current": current, "base": base, "items": items}


_wt_lock = threading.Lock()
_wt_cache = {}  # path -> {"at": monotonic, "value": ..., "busy": bool}


def _wt_refresh(path):
    try:
        value = worktrees(path)
    except Exception:
        value = None
    with _wt_lock:
        _wt_cache[path] = {"at": time.monotonic(), "value": value, "busy": False}
    return value


def cached_worktrees(path):
    """worktrees(path), fresh for WT_TTL seconds; after that the old value is returned
    while one background thread recomputes it."""
    if not path:
        return None
    with _wt_lock:
        e = _wt_cache.get(path)
        if e and (e["busy"] or time.monotonic() - e["at"] < WT_TTL):
            return e["value"]
        if e:
            e["busy"] = True
    if e:
        threading.Thread(target=_wt_refresh, args=(path,), daemon=True).start()
        return e["value"]
    return _wt_refresh(path)


def forget_worktrees():
    with _wt_lock:
        _wt_cache.clear()


# ---------------------------------------------------------------- actions

def session_path(sess):
    """The project's main checkout for sess (sessions.session_root); raises sessions.FolderGone when the project
    folder is gone. Not the pane's cwd, which follows the lead's cd into worktrees."""
    if not tmux("display", "-p", "-t", f"={sess}:", "#{session_name}").strip():
        raise RuntimeError(f"no session '{sess}'")
    return sessions.session_root(tmux, sess)


def project_repo(sess):
    """The project's main checkout, even when its lead pane sits in a worktree."""
    path = next((x.get("path") for x in state()["sessions"] if x["name"] == sess), None)  # as /api/state computes it
    if not path:
        raise RuntimeError(f"no session '{sess}'")
    r = git(path, "rev-parse", "--path-format=absolute", "--git-common-dir")
    if r.returncode != 0:
        raise RuntimeError(f"{sess} is not in a git repo")
    return str(Path(r.stdout.strip()).parent)


def open_projects():
    return [s["name"] for s in state()["sessions"] if not s["name"].startswith("_web-")]


def _check_target(sess, target):
    _check_project(target)
    if target == sess or target not in open_projects():
        raise RuntimeError(f"{target} is not open on the board")


STOPWORDS = set("""a an the to of in on for and or with from into at by as is are be it its this that
these those please can could would you we i my our me us let lets make sure just some all any""".split())


def agent_name(sess, task):
    """A free name from the task's first few words, e.g. "Fix the auth token refresh bug" -> fix-auth-token-refresh."""
    words = [w for w in re.findall(r"[a-z0-9]+", task.lower()) if w not in STOPWORDS]
    base = ""
    for w in words[:4]:
        if len(base) + len(w) + 1 > 30:
            break
        base = f"{base}-{w}" if base else w
    base = base or "agent"
    taken = set(tmux("list-windows", "-t", f"={sess}", "-F", "#{window_name}").split())
    path = session_path(sess)
    top = git(path, "rev-parse", "--show-toplevel").stdout.strip()
    if top:
        taken |= {b.strip().removeprefix("* ").removeprefix("+ ").removeprefix("claude/")
                  for b in git(top, "branch", "--list", "claude/*").stdout.splitlines()}
        wt = Path(top) / ".claude" / "worktrees"
        if wt.is_dir():
            taken |= {p.name for p in wt.iterdir()}
    name, n = base, 2
    while name in taken:
        name, n = f"{base}-{n}", n + 1
    return name


def act(body):
    try:
        return _act(body)
    finally:  # the next poll should show the effect right away
        forget_worktrees()
        with _state_lock:
            _state_cache["value"] = None


def _act(body):
    a = body.get("action")
    sess = body.get("session", "")
    if a == "agent":
        name, task = body.get("name", "").strip(), body["task"].strip()
        if not task:
            raise RuntimeError("give the agent a task")
        if not name:
            name = agent_name(sess, task)
        elif not re.fullmatch(r"[A-Za-z0-9._-]{1,40}", name):
            raise RuntimeError("agent name: letters, digits, . _ - only")
        model, effort = body.get("model") or tc_env.DEFAULT_MODEL, body.get("effort") or tc_env.DEFAULT_EFFORT
        if model not in tc_env.MODELS:
            raise RuntimeError(f"model: one of {', '.join(tc_env.MODELS)}")
        if effort not in tc_env.EFFORTS:
            raise RuntimeError(f"effort: one of {', '.join(tc_env.EFFORTS)}")
        return run_script([TMUX_CTL, "agent", name, "--model", model, "--effort", effort, task], cwd=session_path(sess), extra_env={"TC_SESSION": sess})
    if a == "tell":
        return run_script([TMUX_CTL, "tell", body["window"], body["text"]], extra_env={"TC_SESSION": sess}) or "sent"
    if a == "send":
        return run_script([TMUX_CTL, "send", body["window"], body["text"]], extra_env={"TC_SESSION": sess}) or "sent"
    if a == "remove_worktree":
        wt = session_worktree(sess, body["path"])
        return remove_agent_worktree(wt["repo"], wt["item"])
    if a == "remove_safe_worktrees":
        try:
            return sweep_report(worktree_safety.sweep(project_repo(sess)))
        finally:
            forget_worktrees()
    if a == "dev":
        path = os.path.expanduser(body["path"].strip())
        if not os.path.isdir(path):
            raise RuntimeError(f"not a folder: {path}")
        msg = run_script([DEV, path], extra_env={"DEV_NO_ATTACH": "1"})
        try:  # best-effort: the session already started, so a failed record must not report failure
            dirs.record_recent(path)
        except OSError:
            pass
        return msg or "session ready"
    if a == "close_session":
        if not sess:
            raise RuntimeError("no session given")
        if sess.startswith("_web-"):
            raise RuntimeError("that is a browser view, not a project")
        tmux("has-session", "-t", f"={sess}", check=True)
        # browser views are grouped sessions; they would keep the project's windows alive
        group = tmux("display", "-p", "-t", f"={sess}:", "#{session_group}").strip()
        for line in tmux("list-sessions", "-F", f"#{{session_name}}{SEP}#{{session_group}}").splitlines():
            name, _, grp = line.partition(SEP)
            if group and grp == group and name.startswith("_web-"):
                tmux("kill-session", "-t", f"={name}")
        tmux("kill-session", "-t", f"={sess}", check=True)
        bg = f"={sess}-bg"   # the hidden agents' session: only ours (tagged @tc_bg), never a user session that merely ends in -bg
        try:
            if tmux("show-options", "-qv", "-t", f"{bg}:", "@tc_bg").strip():
                tmux("kill-session", "-t", bg)
        except RuntimeError:
            pass
        return f"closed project {sess}; its worktrees and branches are still on disk"
    if a == "restart_orchestrator":
        return restart_orchestrator(sess, bool(body.get("confirm")))
    if a == "stop_agent":
        return stop_agent(sess, str(body.get("window") or ""))
    if a == "ask_shutdown":
        return ask_shutdown(sess, str(body.get("window") or ""))
    if a in ("idea_edit", "idea_status", "idea_move", "artifact_move"):
        _check_project(sess)
        key = str(body.get("key") or "")
        if a == "idea_edit":
            ideas.edit(sess, key, body.get("text", ""), body.get("detail", ""))
            return "idea updated"
        if a == "idea_status":
            status = str(body.get("status") or "")
            ideas.set_status(sess, key, status)
            return "idea restored" if status == "open" else "idea dropped"
        target = str(body.get("target") or "")
        _check_target(sess, target)
        if a == "idea_move":
            ideas.move(sess, key, target)
            return f"idea moved to {target}"
        return artifacts.move(sess, str(body.get("path") or ""), target, project_repo(sess), project_repo(target))
    if a in ("art_dismiss", "art_dismiss_session"):
        _check_project(sess)
        if a == "art_dismiss_session":
            epoch = body.get("epoch")
            if type(epoch) is not int or epoch < 0:
                raise RuntimeError("epoch: a whole number")
            return f"dismissed {artifacts.dismiss_session(sess, epoch)}"
        keys = body.get("keys")
        if not isinstance(keys, list) or not keys or not all(isinstance(k, str) and k for k in keys):
            raise RuntimeError("keys: a list of artifact paths or urls")
        if len(keys) > 500:
            raise RuntimeError("keys: at most 500 at a time")
        if type(body.get("dismissed")) is not bool:
            raise RuntimeError("dismissed: true or false")
        n = artifacts.dismiss(sess, keys, body["dismissed"])
        return f"{'dismissed' if body['dismissed'] else 'restored'} {n}"
    if a in ("save", "comment", "idea") and not NAME_RE.fullmatch(sess):
        raise RuntimeError("bad session")
    if a == "idea":
        return ideas.add(sess, body.get("text", ""), body.get("detail", ""))
    if a == "save":
        return artifacts.save(sess, body["path"], body["base_hash"], body["text"])
    if a == "comment":
        COMMENTS.add(sess, body["path"], body.get("anchor", ""), body.get("quote", ""), body.get("note", ""))
        return "comment queued for the lead"
    raise RuntimeError(f"unknown action {a!r}")


def _check_project(sess):
    if not NAME_RE.fullmatch(sess or "") or sess.startswith("_web-"):
        raise RuntimeError("bad session")


def _windows_named(sess, name):
    """Windows named exactly `name` in the project session and its tagged -bg session."""
    found = []
    targets = [sess]
    if tmux("show-options", "-qv", "-t", f"={sess}-bg:", "@tc_bg").strip():
        targets.append(f"{sess}-bg")
    for t in targets:
        out = tmux("list-windows", "-t", f"={t}", "-F",
                   f"#{{window_id}}{SEP}#{{window_name}}{SEP}#{{@tc_agent}}{SEP}#{{@tc_teammate}}")
        for line in out.splitlines():
            f = line.split(SEP)
            if len(f) == 4 and f[1] == name:
                found.append({"session": t, "id": f[0], "agent": f[2] == "1", "teammate": f[3] == "1"})
    return found


WORKER_EXIT_WAIT = 5.0   # seconds stop_agent waits for the closed window's processes before it sweeps


def _window_pids(window_id):
    try:
        out = tmux("list-panes", "-t", window_id, "-F", "#{pane_pid}")
    except Exception:
        return []
    return [int(l) for l in out.split() if l.isdigit()]


def _lock_owner(wt):
    """The pid in the worktree's Claude session lock, or None."""
    try:
        _, blocks = worktree_safety._worktrees(wt)
    except Exception:
        return None
    real = os.path.realpath(wt)
    return next((claude_lock_owner(b.get("locked")) for b in blocks if os.path.realpath(b["path"]) == real), None)


def _wait_gone(pids, owner, timeout):
    """Poll (0.2 s) until the pane pids are gone and the lock owner is dead or reused; returns what is still
    running at the deadline."""
    deadline = time.monotonic() + timeout
    while True:
        alive = [p for p in pids if worktree_safety._pid_alive(p)]
        if owner and not worktree_safety.lock_is_stale(owner):
            alive.append(owner)
        if not alive or time.monotonic() >= deadline:
            return alive
        time.sleep(0.2)


def _agent_worktree_of(window_id):
    """The .claude/worktrees/<name> directory the window's pane is in, or None."""
    try:
        path = tmux("display-message", "-p", "-t", window_id, "#{pane_current_path}").strip()
    except Exception:
        return None
    head, sep, tail = path.partition("/.claude/worktrees/")
    name = tail.split("/", 1)[0]
    return f"{head}{sep}{name}" if sep and name else None


def stop_agent(sess, name):
    """Close one worker window (tagged @tc_agent by tmux-ctl agent), by window id. Its worktree stays."""
    _check_project(sess)
    hits = _windows_named(sess, name) if name else []
    if not hits:
        raise RuntimeError(f"no worker window named {name}")
    if len(hits) > 1:
        raise RuntimeError(f"more than one window named {name}; close it from its terminal")
    if not hits[0]["agent"]:
        raise RuntimeError(f"{name} is not a worker")
    wt = _agent_worktree_of(hits[0]["id"])   # read before the window is gone
    pids = _window_pids(hits[0]["id"]) if wt else []
    owner = _lock_owner(wt) if wt else None
    tmux("kill-window", "-t", hits[0]["id"], check=True)
    if not wt:
        return f"shut down worker {name}; its worktree and branch are still in Worktrees"
    # the pane's shell dies with the window, but Claude (the lock's owner, a child of that shell) can linger
    alive = _wait_gone(pids, owner, WORKER_EXIT_WAIT)
    try:   # a merged worker goes at once; an unmerged one stays in Worktrees
        line = worktree_safety.sweep(wt, only=wt)
        line = line[0] if line else "no worktree found"
    except Exception as e:
        line = f"kept ({e})"
    finally:
        forget_worktrees()
    if line.startswith("removed "):
        return f"shut down worker {name}; removed its worktree"
    note = f"its process was still running after {WORKER_EXIT_WAIT:g}s; " if alive else ""
    return f"shut down worker {name}; {note}worktree kept in Worktrees: {line}"


def ask_shutdown(sess, name):
    """Ask the lead (through the comment queue) to shut a teammate down; the lead owns its team."""
    _check_project(sess)
    hits = [h for h in _windows_named(sess, name) if h["session"] == sess] if name else []
    if len(hits) > 1:
        raise RuntimeError(f"more than one window named {name}; close it from its terminal")
    if not hits or not hits[0]["teammate"]:
        raise RuntimeError(f"{name} is not a teammate")
    mate = re.sub(r"^✦\s*", "", name).strip()
    COMMENTS.add_line(sess, f"[Board] Please shut down teammate {mate}.")
    return f"asked the lead to shut down {mate}"


def restart_orchestrator(sess, confirm):
    """Restart (or start) the claude-orchestrator in the session's "claude" window, in place."""
    if not sess:
        raise RuntimeError("no session given")
    if sess.startswith("_web-"):
        raise RuntimeError("that is a browser view, not a project")
    tmux("has-session", "-t", f"={sess}", check=True)
    root = sessions.session_root(tmux, sess)  # the same rule as tmux-ctl relay: the session's start dir, not the pane's cwd
    wins = []
    for line in tmux("list-windows", "-t", f"={sess}", "-F",
                     f"#{{window_index}}{SEP}#{{window_name}}{SEP}#{{@tc_teammate}}").splitlines():
        f = line.split(SEP)
        if len(f) == 3:
            wins.append((f[0], f[1], f[2] == "1"))
    mates = sum(1 for _, _, t in wins if t)
    claude = next((idx for idx, name, _ in wins if name == "claude"), None)
    if claude is not None:
        line = tmux("list-panes", "-t", f"={sess}:{claude}", "-F",
                    f"#{{pane_id}}{SEP}#{{pane_current_command}}{SEP}#{{window_bell_flag}}", check=True).splitlines()[0]
        pane, cmd, bell = line.split(SEP)
        kind, status = classify(cmd, pane_text(pane), bell == "1", mod_states().get(pane))
        if kind == "claude" and status in ("working", "waiting") and not confirm:
            why = "working" if status == "working" else "waiting on you"
            raise RuntimeError(f"the orchestrator is busy ({why}); confirm to restart it anyway")
        sessions.respawn(tmux, pane, root)
        verb = "restarted the"
    else:
        pane = tmux("new-window", "-d", "-P", "-F", "#{pane_id}", "-t", f"={sess}:", "-n", "claude",
                    "-c", root, check=True).strip()
        if not any(idx == "1" for idx, _, _ in wins):  # best effort; keys always go to the pane id
            tmux("move-window", "-s", f"={sess}:claude", "-t", f"={sess}:1")
        sessions.respawn(tmux, pane, root)
        verb = "started an"
    msg = f"{verb} orchestrator in {sess}:claude"
    if mates:
        msg += f", {mates} teammate window{'s' if mates != 1 else ''} from the old one {'are' if mates != 1 else 'is'} still open"
    return msg


def proc_args(pid):
    return worktree_safety.proc_args(pid)


def lock_is_stale(pid):
    # the engine owns the rule; the ps reader is looked up here so tests can patch server.proc_args
    return worktree_safety.lock_is_stale(pid, lambda p: proc_args(p))


def remove_agent_worktree(repo, item):
    try:
        return worktree_safety.remove(repo, item["path"], proc_args_fn=lambda p: proc_args(p))
    finally:
        forget_worktrees()


def sweep_report(lines):
    """One toast line from the engine's sweep lines."""
    if lines == ["sweep already running"]:
        return "a sweep is already running"
    removed = [l[8:] for l in lines if l.startswith("removed ")]
    rest = [l for l in lines if not l.startswith("removed ")]
    return "; ".join([f"removed {', '.join(removed) if removed else 'nothing'}"] + rest)


def session_worktree(sess, path):
    wt = worktrees(session_path(sess))
    if not wt:
        raise RuntimeError("not a git repo")
    for item in wt["items"]:
        if item["path"] == path:
            return {"repo": wt["repo"], "item": item}
    raise RuntimeError("unknown worktree")


# ---------------------------------------------------------------- http

class Handler(BaseHTTPRequestHandler):
    server_version = "tmux-dash"

    def log_message(self, fmt, *args):
        if os.environ.get("TMUX_DASH_DEBUG"):
            sys.stderr.write("%s\n" % (fmt % args))

    def _guard(self):
        if self.headers.get("Host", "") not in ALLOWED_HOSTS:
            self._send(421, b"bad host", "text/plain")
            return None
        prefix = f"/{TOKEN}/"
        if not self.path.startswith(prefix):
            self._send(404, b"not found", "text/plain")
            return None
        return self.path[len(prefix):].split("?", 1)[0]

    def _send(self, code, data, ctype, extra=None):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        if "Cache-Control" not in (extra or {}):
            self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(data)

    def _json(self, code, obj, etag=False):
        data = json.dumps(obj).encode()
        if not etag or code != 200:
            return self._send(code, data, "application/json")
        # polled endpoints: an unchanged answer is a 304 with no body, so the page skips parsing and rendering
        tag = '"%s"' % hashlib.blake2b(data, digest_size=12).hexdigest()
        if self.headers.get("If-None-Match") == tag:
            self.send_response(304)
            self.send_header("ETag", tag)
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            return
        self._send(200, data, "application/json", {"ETag": tag})

    def handle_one_request(self):
        super().handle_one_request()
        reexec_if_changed()   # after the response went out, so the request that noticed still gets answered

    def do_GET(self):
        sub = self._guard()
        if sub is None:
            return
        q = parse_qs(urlsplit(self.path).query)
        if sub == "":
            html = (HERE / os.environ.get("TMUX_DASH_PAGE", "index.html")).read_text()
            csp = (f"default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; "
                   f"frame-src http://127.0.0.1:{TTYD_PORT} http://localhost:{TTYD_PORT}; frame-ancestors 'none'")
            self._send(200, html.encode(), "text/html; charset=utf-8",
                       {"Content-Security-Policy": csp, "X-Frame-Options": "DENY"})
        elif sub == "api/version":
            self._json(200, {"started": STARTED, "pid": os.getpid()})
        elif sub == "api/state":
            try:
                self._json(200, state(), etag=True)
            except Exception as e:  # tmux server not running, etc.
                self._json(200, {"sessions": [], "error": str(e), "ttyd": {"port": TTYD_PORT, "base": f"/{TOKEN}-tty"}}, etag=True)
        elif sub == "api/overview":
            try:
                self._json(200, overview_payload(), etag=True)
            except Exception as e:  # tmux server not running, etc.
                self._json(200, {"generated": time.time(), "projects": [], "events": [], "overseer": overseer_info(), "error": str(e)}, etag=True)
        elif sub == "api/artifacts":
            try:
                sess = project_arg(q)
                self._json(200, {**artifacts.summary(sess), "comments": COMMENTS.pending(sess)}, etag=True)
            except ValueError as e:
                self._json(400, {"error": str(e)})
        elif sub.startswith("vendor/"):
            f = vendor_file(sub[len("vendor/"):])
            if f is None or not f.exists():
                self._send(404, b"not found", "text/plain")
            else:
                self._send(200, f.read_bytes(), "application/javascript; charset=utf-8", {"Cache-Control": "max-age=86400"})
        elif sub == "api/ideas":
            try:
                sess = project_arg(q)
                self._json(200, {"ideas": ideas.load(sess), "open": ideas.open_count(sess),
                                 "gitlab": gitlab_sync.board_info(sess)}, etag=True)
            except ValueError as e:
                self._json(400, {"error": str(e)})
        elif sub == "api/runs":
            try:
                sess = project_arg(q)
                rs = activity.runs(sess)
                for r in rs:   # "Open live" for a running run: its window index from the state build's own list-panes, no exec
                    r["cmd"] = overview.redact(r.get("cmd"))   # the record on disk is raw; secrets are never served
                    if r.get("exit") is None and r.get("session"):
                        r["window_index"] = window_index(r["session"], r.get("win"))
                self._json(200, {"runs": rs}, etag=True)
            except ValueError as e:
                self._json(400, {"error": str(e)})
        elif sub == "api/log":
            try:
                txt = activity.log_text(project_arg(q), (q.get("id") or [""])[0])
                self._send(200, txt.encode(), "text/plain; charset=utf-8")
            except (FileNotFoundError, ValueError):
                self._json(404, {"error": "no log (still running?)"})
        elif sub == "api/usage":
            try:
                sess = project_arg(q)
            except ValueError as e:
                self._json(400, {"error": str(e)})
                return
            try:
                path = next((x["path"] for x in state().get("sessions", []) if x["name"] == sess and x.get("path")), None)
            except Exception:  # tmux not running: no sessions
                path = None
            if path is None:
                self._json(404, {"error": "no such session"})
                return
            conn = None   # per request: the indexer's connection belongs to its thread
            try:
                conn = usage.connect(usage.db_path())
                th, warn = usage.thresholds()
                r = usage.report(conn, path, usage.load_prices(), th, time.time())
            except Exception as e:  # sqlite locked or corrupt, bad prices.json: say so instead of dropping the connection
                self._json(500, {"error": str(e) or type(e).__name__})
                return
            finally:
                if conn is not None:
                    conn.close()
            self._json(200, {**r, "warning": warn, "indexing": INDEXER.progress() if INDEXER else None,
                             "index_error": INDEXER.error if INDEXER else None}, etag=True)
        elif sub == "api/artifact":
            try:
                self._json(200, artifacts.read(project_arg(q), (q.get("path") or [""])[0]))
            except (FileNotFoundError, ValueError):
                self._json(404, {"error": "not an artifact of this session"})
        elif sub == "api/dirs":
            path = (q.get("path") or [""])[0]
            try:
                self._json(200, dirs.list_dirs(path, (q.get("prefix") or [""])[0], (q.get("hidden") or ["1"])[0] != "0"))
            except NotADirectoryError as e:
                self._json(400, {"error": str(e)})
            except ValueError:  # embedded null byte: realpath refuses it
                self._json(400, {"error": f"not a folder: {path}"})
            except PermissionError:
                self._json(403, {"error": f"can't read {path or '~'}: permission denied"})
        elif sub == "api/dirs/recent":
            try:
                open_paths = [os.path.realpath(s["path"]) for s in state().get("sessions", []) if s.get("path")]
            except Exception:  # tmux not running: the stored list still helps
                open_paths = []
            self._json(200, {"recent": dirs.recent(open_paths)})
        else:
            self._send(404, b"not found", "text/plain")

    def do_POST(self):
        sub = self._guard()
        if sub is None:
            return
        if sub != "api/action" or self.headers.get("X-Dash-Token") != TOKEN:
            self._send(403, b"forbidden", "text/plain")
            return
        try:
            n = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(min(n, 2_097_152)) or b"{}")
            self._json(200, {"ok": True, "message": act(body)})
        except artifacts.Conflict as e:
            self._json(409, {"ok": False, "message": str(e), "current": e.current})
        except ideas.Stale as e:
            self._json(409, {"ok": False, "message": str(e)})
        except Exception as e:
            self._json(400, {"ok": False, "message": str(e)})


GITLAB_EVERY = 60   # seconds between re-syncs of the mapped projects


def gitlab_pass():
    """Start a detached `ideas.py sync` per mapped project. Never sync in-process: the ideas lock is a
    per-process lockf, so a sync on a board thread could overlap a request thread's write."""
    for p in gitlab_sync.mapped_projects():
        try:
            gitlab_sync.kick(p)
        except Exception as e:
            print(f"gitlab-sync {p}: {e}", file=sys.stderr, flush=True)


def gitlab_loop():
    while True:
        gitlab_pass()
        time.sleep(GITLAB_EVERY)


if __name__ == "__main__":
    threading.Thread(target=gitlab_loop, name="gitlab-sync", daemon=True).start()
    srv = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    INDEXER = usage.Indexer(usage.root(), usage.db_path(), on_snapshot=sync_labels)
    INDEXER.start()
    threading.Thread(target=overview_loop, name="overview-notifier", daemon=True).start()
    print(f"tmux-dash on http://127.0.0.1:{PORT}/{TOKEN}/", flush=True)
    srv.serve_forever()
