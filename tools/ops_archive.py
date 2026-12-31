#!/usr/bin/env python3
"""One-off (S4 d3, removing the ops bot): copy what is still used out of the old folder <state>/discord/_ops, stop the old
bridge and archive the rest. State root: $TC_STATE, else ~/.local/state/agent-board.

  check                  report what stands in the way of going live; changes nothing; exit 1 when a project has a bot but no running
                         bridge, a Google sign-in is open or a /new-project setup is unfinished
  copy                   ideas/ and evidence/ to discord/_shared/; run again it never overwrites a target changed since the last copy
  archive --main <dir>   copy, stop the old bridge, move the folder to <state>/archive/ops-<date>/ without its secrets

Every subcommand takes --dry-run. File contents are never printed. Test: tools/tests/test_ops_archive.py."""
import argparse
import datetime
import hashlib
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "board"))
import paneclass  # noqa: E402  -- tmux_cmd: the one rule for which tmux server is agent-board's

EVIDENCE_KEYS = ("project", "task", "spec", "branch", "target", "repo", "tests", "verdict", "findings", "ts", "sha", "text")
STOP_WAIT_S = 10
GAUTH_WINDOW_S = 600   # as discord_ops: the code is accepted this long after the URL was sent


def state_dir():
    return Path(os.environ.get("TC_STATE") or f"{os.environ.get('HOME', '')}/.local/state/agent-board")


def old_dir():
    return state_dir() / "discord" / "_ops"


def shared_dir():
    return state_dir() / "discord" / "_shared"


def load_dict(p):
    """The JSON object in p; None when p is there and is not one; {} when p is missing."""
    try:
        v = json.loads(p.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}
    except (OSError, ValueError):
        return None
    return v if isinstance(v, dict) else None


# ---- the old and the projects' bridges ----
def ps(pid, column):
    return subprocess.run(["ps", "-ww", "-o", f"{column}=", "-p", str(pid)], capture_output=True, text=True).stdout.strip()


def alive(pid):
    state = ps(pid, "stat")
    return bool(state) and not state.startswith("Z")


def runs_bridge(cmd, folder):
    cmd = re.sub("/+", "/", cmd)
    return "bridge.js" in cmd and re.search(re.escape(str(folder)) + r"/?(\s|$)", cmd) is not None


def bridge_processes(folder):
    """The pids of every live process whose command line holds bridge.js and this folder."""
    r = subprocess.run(["ps", "-axww", "-o", "pid=,stat=,command="], capture_output=True, text=True, check=True)
    rows = (line.split(None, 2) for line in r.stdout.splitlines())
    return sorted(int(row[0]) for row in rows if len(row) == 3 and not row[1].startswith("Z") and runs_bridge(row[2], folder))


def bridge_pid(folder):
    """The pid in <folder>/bridge.pid when that process is alive and its command line holds bridge.js and this folder."""
    try:
        pid = int((folder / "bridge.pid").read_text().strip())
    except (OSError, ValueError):
        return None
    if pid <= 1 or not alive(pid):
        return None
    return pid if runs_bridge(ps(pid, "command"), folder) else None


# ---- check ----
def waiting_sign_in(rec, now):
    """An older record is dead: only the old sweep removed it."""
    ts = rec.get("url_ts") if isinstance(rec, dict) else None
    return isinstance(ts, (int, float)) and now - ts <= GAUTH_WINDOW_S
def session_projects():
    """The projects with a tmux session, or None when tmux cannot be asked. A session name has '_' for a project's '.'."""
    r = subprocess.run(paneclass.tmux_cmd() + ["list-sessions", "-F", "#{session_name}:#{session_group}:#{@tc_bg}"],
                       capture_output=True, text=True, timeout=30)
    if r.returncode != 0:
        return [] if re.search(r"no server running|error connecting to .*No such file", r.stderr) else None
    root = state_dir() / "discord"
    dirs = sorted(d.name for d in root.iterdir() if d.is_dir() and not d.name.startswith("_")) if root.is_dir() else []
    out = set()
    for line in r.stdout.splitlines():
        name, group, hidden = (line.split(":", 2) + ["", ""])[:3]
        if hidden or not name:
            continue
        key = group or name
        out.add(key if key in dirs else next((d for d in dirs if d.replace(".", "_") == key), key))
    return sorted(out)


def check():
    rc = 0
    projects = session_projects()
    if projects is None:
        print("cannot list the tmux sessions")
        rc, projects = 1, []
    else:
        print(f"projects with a tmux session: {len(projects)}")
    for p in projects:
        d = state_dir() / "discord" / p
        bot = (d / ".env").is_file()
        channel = bool((load_dict(d / "bridge.json") or {}).get("channel"))
        running = bridge_pid(d) is not None
        if channel and running:
            continue
        missing = ([] if channel else ["no channel"]) + ([] if running else ["bridge not running"])
        print(f"  {p}: {', '.join(missing)}{'' if bot else ' (no bot)'}")
        if bot and not running:
            rc = 1
    pending = [load_dict(d / "gauth-pending.json") for d in (old_dir(), shared_dir())]
    if any(v is None for v in pending):
        rc = 1
        print("open Google sign-ins: unknown (gauth-pending.json is unreadable)")
    else:
        now = time.time()
        waiting = sorted({p for v in pending for p, r in v.items() if waiting_sign_in(r, now)})
        rc = 1 if waiting else rc
        print(f"open Google sign-ins: {len(waiting)}" + (f" ({', '.join(waiting)})" if waiting else ""))
    setups = sorted(f.stem for f in (state_dir() / "newproject").glob("*.json") if not (load_dict(f) or {}).get("done"))
    print(f"unfinished /new-project setups: {len(setups)}" + (f" ({', '.join(setups)})" if setups else ""))
    rc = 1 if setups else rc
    print(f"old bridge PID: {bridge_pid(old_dir()) or 'none'}")
    return rc


# ---- copy ----
def write_private(target, data):
    for d in (shared_dir(), target.parent):
        d.mkdir(parents=True, exist_ok=True)
        os.chmod(d, 0o700)
    tmp = target.with_name(target.name + ".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "wb") as f:
        f.write(data)
    os.replace(tmp, target)


def source_bytes(kind, src):
    """What the copy of src holds, or None when src cannot be read. Evidence keeps only EVIDENCE_KEYS (no diffs)."""
    if kind == "evidence":
        v = load_dict(src)
        if not v:
            return None
        return json.dumps({k: v[k] for k in EVIDENCE_KEYS if k in v}, ensure_ascii=False).encode()
    try:
        return src.read_bytes()
    except OSError:
        return None


def copy(dry):
    """_shared/.ops-copy.json holds the hash of what the last copy wrote: a target that differs from it (changed or removed
    by the new code, or never ours) is kept."""
    digest = lambda data: hashlib.sha256(data).hexdigest()
    manifest_path = shared_dir() / ".ops-copy.json"
    manifest = load_dict(manifest_path) or {}
    try:
        for kind in ("ideas", "evidence"):
            n = dict.fromkeys(("new", "updated", "unchanged", "kept", "unreadable"), 0)
            for src in sorted((old_dir() / kind).rglob("*")):
                if src.is_symlink() or not src.is_file() or src.suffix in (".lock", ".tmp"):
                    continue
                rel = src.relative_to(old_dir()).as_posix()
                target = shared_dir() / rel
                data = source_bytes(kind, src)
                if data is None:
                    n["unreadable"] += 1
                    continue
                now = digest(target.read_bytes()) if target.is_file() else None
                if now == digest(data):
                    what = "unchanged"
                elif now is None and rel not in manifest:
                    what = "new"
                elif now is not None and now == manifest.get(rel):
                    what = "updated"
                else:
                    n["kept"] += 1
                    continue
                n[what] += 1
                if not dry:
                    if what != "unchanged":
                        write_private(target, data)
                    manifest[rel] = digest(data)
            print(f"{kind}: " + ", ".join(f"{v} {k}" for k, v in n.items()))
    finally:   # also after a part-way failure: a written target without its hash would be kept for good
        if not dry:
            write_private(manifest_path, json.dumps(manifest, sort_keys=True).encode())


# ---- archive ----
def secrets(folder):
    """What must not be archived: the token file and its copies, the pasted tokens, the open sign-ins, and any other file
    that holds the token. .env comes last: a run after a failed delete still reads the token from it."""
    out = {p for p in folder.iterdir() if p.name.startswith((".env", "gauth-pending")) or p.name == "np-token"}
    try:
        tokens = [m.strip().strip("\"'").encode() for m in re.findall(r"^DISCORD_BOT_TOKEN=(.+)$", (folder / ".env").read_text(), re.M)]
    except (OSError, ValueError):
        tokens = []
    for p in folder.rglob("*"):
        if p.is_file() and not p.is_symlink() and p.parent.name != "np-token" and any(t and t in p.read_bytes() for t in tokens):
            out.add(p)
    return sorted(out, key=lambda p: (p.name == ".env", p))


def stop_old_bridge(dry):
    """False when the old bridge was told to stop and still runs."""
    pid = bridge_pid(old_dir())
    if pid is None:
        print("old bridge: not running")
        return True
    if dry:
        print(f"would stop the old bridge (PID {pid})")
        return True
    os.kill(pid, signal.SIGTERM)
    end = time.monotonic() + STOP_WAIT_S
    while alive(pid):
        if time.monotonic() >= end:
            print(f"the old bridge (PID {pid}) still runs after {STOP_WAIT_S} s; nothing moved")
            return False
        time.sleep(0.2)
    print(f"stopped the old bridge (PID {pid})")
    return True


def destination():
    base = state_dir() / "archive" / f"ops-{datetime.date.today().isoformat()}"
    dest, n = base, 1
    while dest.exists():
        n += 1
        dest = base.with_name(f"{base.name}-{n}")
    return dest


def archive(main_dir, dry):
    board = Path(main_dir).expanduser() / "board"
    if not board.is_dir():
        print(f"refused: {main_dir} has no board/ folder")
        return 1
    if (board / "discord_ops.py").exists():
        print(f"refused: {main_dir} still has board/discord_ops.py (the old code runs there)")
        return 1
    old = old_dir()
    if old.is_symlink():
        print(f"refused: {old} is a link")
        return 1
    if not old.is_dir():
        print("nothing to do")
        return 0
    named = bridge_pid(old)
    unnamed = [p for p in bridge_processes(old) if p != named]
    if unnamed:   # never killed: only the pid file says which process is ours
        print(f"refused: bridge.pid does not name the bridge.js that runs on the old folder (PID {', '.join(map(str, unnamed))})")
        return 1
    copy(dry)
    if not stop_old_bridge(dry):
        return 1
    drop = secrets(old)
    names = ", ".join(p.relative_to(old).as_posix() for p in drop) or "nothing"
    dest = destination()
    if dry:
        print(f"would delete: {names}")
        print(f"would archive to {dest}")
        return 0
    for p in drop:
        if p.is_dir() and not p.is_symlink():
            shutil.rmtree(p)
        else:
            p.unlink(missing_ok=True)
    print(f"deleted: {names}")
    dest.parent.mkdir(parents=True, exist_ok=True)
    os.chmod(dest.parent, 0o700)
    os.chmod(old, 0o700)
    os.rename(old, dest)
    print(f"archived to {dest}")
    return 0


def main(argv=None):
    ap = argparse.ArgumentParser(prog="ops_archive.py", description="One-off archive of the old ops folder.")
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name in ("check", "copy", "archive"):
        p = sub.add_parser(name)
        p.add_argument("--dry-run", action="store_true")
        if name == "archive":
            p.add_argument("--main", required=True, help="the main checkout: it must run the new code")
    args = ap.parse_args(argv)
    try:
        if args.cmd == "check":
            return check()
        if args.cmd == "archive":
            return archive(args.main, args.dry_run)
        if not old_dir().is_dir():
            print("nothing to do")
            return 0
        copy(args.dry_run)
        return 0
    except (OSError, ValueError, subprocess.SubprocessError) as e:   # the text could quote a file: only the class is shown
        print(f"failed: {type(e).__name__}")
        return 1


if __name__ == "__main__":
    sys.exit(main())
