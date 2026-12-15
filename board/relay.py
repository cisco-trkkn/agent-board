#!/usr/bin/env python3
"""relay: hand a dev session's `claude` window to a fresh orchestrator, in place.

  relay.py --session S --doc D [--old-session ID] [--state DIR] [--socket PATH]

Waits until the lead's turn has ended (paneclass says idle/ready on two polls in a row, 2s apart,
120s cap), respawns the pane with `claude-orchestrator "Read <doc> ..."`, and appends
{ts, old_session_id, doc, pane} to tc_env.lineage_dir()/<session>.jsonl (~/.local/state/agent-board/lineage). The board's
restart_orchestrator uses respawn() too. On failure the old pane is left alone.
"""
import argparse
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))  # python3 -I does not add the script dir
import paneclass  # noqa: E402
import tc_env  # noqa: E402

from sessions import (  # noqa: E402
    SEP, FolderGone, _git_root, _gone_root, lead_pane, launch_line, login_shell, main_checkout, newest_handoff,
    orchestrator, prompt_for, respawn, root_for, session_root, session_start,
)

ENDED = {"idle", "ready"}


def wait_turn_end(tmux, pane, poll=2.0, cap=120.0, sleep=time.sleep, clock=time.monotonic):
    deadline = clock() + cap
    streak = 0
    while True:
        _, status = paneclass.pane_status(tmux, pane)
        streak = streak + 1 if status in ENDED else 0
        if streak >= 2:
            return True
        if clock() >= deadline:
            return False
        sleep(poll)


def claude_pane(tmux, sess):
    for line in tmux("list-windows", "-t", f"={sess}", "-F", f"#{{window_name}}{SEP}#{{window_index}}", check=True).splitlines():
        name, _, idx = line.partition(SEP)
        if name == "claude":
            return tmux("list-panes", "-t", f"={sess}:{idx}", "-F", "#{pane_id}", check=True).splitlines()[0]
    return None




















START_CAP = 30.0   # seconds a relayed lead has to start before the attempt counts as failed








def wait_started(tmux, pane, poll=2.0, cap=START_CAP, sleep=time.sleep, clock=time.monotonic):
    """True once the pane's foreground is not a shell on two polls in a row; False when cap passes first.
    "Not a shell", not "is claude": tmux names a running claude by its version binary, and a claude that dies at
    startup leaves the shell in front."""
    deadline = clock() + cap
    streak = 0
    while True:
        sleep(poll)
        kind, _ = paneclass.pane_status(tmux, pane)
        streak = streak + 1 if kind != "shell" else 0
        if streak >= 2:
            return True
        if clock() >= deadline:
            return False


def pane_tail(tmux, pane, n=12):
    """The pane's last n non-blank lines, each prefixed '| ' (the log's manual: line stays the only unprefixed one)."""
    rows = [r.rstrip() for r in tmux("capture-pane", "-p", "-J", "-t", pane, "-S", "-60").splitlines()]
    return "\n".join("| " + r for r in [r for r in rows if r.strip()][-n:])


def relay(tmux, sess, doc, state_dir, old_session_id="", attempts=2, start_cap=START_CAP, home=None, **wait):
    pane = claude_pane(tmux, sess)
    if pane is None:
        raise RuntimeError(f"no claude window in {sess}")
    root = session_root(tmux, sess)   # FolderGone before the wait: nothing is respawned into a folder that is gone
    if not wait_turn_end(tmux, pane, **wait):
        raise RuntimeError("the lead is still busy after the wait; not switching. Run tmux-ctl relay again when it is idle")
    timing = {k: wait[k] for k in ("sleep", "clock") if k in wait}
    home = home or default_home()
    old_id = old_session_id or session_for_pane(pane, home, state_dir)
    t0_ms = int(time.time() * 1000)
    shown = ""
    for n in range(1, attempts + 1):
        respawn(tmux, pane, root, prompt_for(doc))
        if wait_started(tmux, pane, cap=start_cap, **timing):
            break
        shown = pane_tail(tmux, pane)
        print(f"relay: attempt {n}: the new lead did not start in {root}; the pane shows:\n{shown}", file=sys.stderr)
    else:
        raise RuntimeError(f"the new lead did not start in {root} after {attempts} attempts; the pane shows:\n{shown}")
    carry_to_successor(pane, home, t0_ms, state_dir, old_id, "relay", timing.get("sleep", time.sleep))
    lin = tc_env.lineage_dir()   # persistent state; state_dir no longer decides the path
    lin.mkdir(parents=True, exist_ok=True)
    with open(lin / f"{sess}.jsonl", "a") as f:
        f.write(json.dumps({"ts": time.time(), "old_session_id": old_session_id, "doc": str(doc), "pane": pane}) + "\n")
    return f"relayed {sess}:claude to a fresh orchestrator with {doc}"


class LeadRestartError(RuntimeError):
    pass




def session_for_pane(pane, home, state):
    """R6: the newest ~/.claude/sessions/*.json entry whose tmux field ends with .<pane>, else a fresh agent-status record of the pane, else ''."""
    best = (-1, "")
    for f in sorted((Path(home) / "sessions").glob("*.json")):
        try:
            e = json.loads(f.read_text())
            if str(e.get("tmux", "")).endswith("." + pane) and e.get("sessionId"):
                upd = e.get("updatedAt") or 0
                if upd > best[0]:
                    best = (upd, str(e["sessionId"]))
        except (OSError, ValueError, AttributeError, TypeError):
            continue
    if best[1]:
        return best[1]
    rec = paneclass.mod_records(d=Path(state) / "agent-status").get(pane)
    return str(rec.get("session_id") or "") if rec else ""


def default_home():
    return os.environ.get("CLAUDE_CONFIG_DIR") or str(Path.home() / ".claude")


def session_started_after(pane, home, t0_ms):
    """The sessionId of the newest ~/.claude/sessions/*.json entry of the pane that started at or after t0 (1 s slack), else ''."""
    best = (-1, "")
    for f in sorted((Path(home) / "sessions").glob("*.json")):
        try:
            e = json.loads(f.read_text())
            started = e.get("startedAt") or 0
            if str(e.get("tmux", "")).endswith("." + pane) and e.get("sessionId") and started >= t0_ms - 1000 and started > best[0]:
                best = (started, str(e["sessionId"]))
        except (OSError, ValueError, AttributeError, TypeError):
            continue
    return best[1]


def await_new_session(pane, home, t0_ms, cap=30.0, poll=1.0, sleep=time.sleep):
    """Poll int(cap / poll) times for the successor's session entry; '' when none shows up."""
    for _ in range(int(cap / poll)):
        sid = session_started_after(pane, home, t0_ms)
        if sid:
            return sid
        sleep(poll)
    return session_started_after(pane, home, t0_ms)


ID_RE = re.compile(r"[A-Za-z0-9_-]+")


def carry_remote(state, old, new):
    """Copy <state>/remote/<old> to <state>/remote/<new> when both ids are plain and differ, the old marker exists and
    the new one does not. True when copied; never raises."""
    try:
        if not (ID_RE.fullmatch(old or "") and ID_RE.fullmatch(new or "")) or old == new:
            return False
        src, dst = Path(state) / "remote" / old, Path(state) / "remote" / new
        if not src.is_file() or dst.exists():
            return False
        shutil.copy2(src, dst)
        return True
    except OSError:
        return False


def carry_to_successor(pane, home, t0_ms, state, old_id, who, sleep):
    if not old_id or not (Path(state) / "remote" / old_id).is_file():
        return
    new_id = await_new_session(pane, home, t0_ms, sleep=sleep)
    if new_id and carry_remote(state, old_id, new_id):
        print(f"{who}: remote marker carried to {new_id}", file=sys.stderr)




LEAD_START_CAP = 60.0


def restart_lead(tmux, project, resume=False, doc=None, home=None, state=None, handoffs=None, **timing):
    """Restart the project's lead pane (spec §2, R3 R4 R6). Everything is checked before anything changes; the respawn
    command is the pane's own command and ends in a login shell, so the window survives claude's exit. Nothing is typed."""
    if resume and doc:
        raise LeadRestartError("usage: lead-restart <project> [--resume | --doc <handoff>]")
    found = lead_pane(tmux, project)
    if found is None:
        raise LeadRestartError(f"no lead pane for {project}")
    sess, pane, win = found
    try:
        root = os.path.realpath(session_root(tmux, sess))
    except FolderGone as e:
        raise LeadRestartError(str(e)) from None
    home = home or default_home()
    state = state or default_state()
    if resume:
        sid = session_for_pane(pane, home, state)
        if not sid:
            raise LeadRestartError(f"no session id for {project}'s lead pane {pane}: cannot --resume")
        args, what = f"--resume {shlex.quote(sid)}", f"resume {sid}"
    else:
        d = doc or newest_handoff(root, handoffs or str(tc_env.agent_base() / "handoffs"))
        if not d:
            raise LeadRestartError(f"no handoff doc for {root}: pass --doc <file> or --resume")
        if not os.path.isfile(d):
            raise LeadRestartError(f"no handoff doc '{d}'")
        args, what = shlex.quote(prompt_for(d)), f"doc {os.path.basename(d)}"
    old_id = session_for_pane(pane, home, state)
    t0_ms = int(time.time() * 1000)
    if win == "claude-next":
        tmux("rename-window", "-t", pane, "claude", check=True)
    shell = os.environ.get("SHELL") or "/bin/zsh"
    # `-i -c`: an interactive shell has job control, so the orchestrator is the tty's foreground job and tmux (paneclass)
    # names it, not the wrapper. A plain `-c` (even with set -m) leaves the wrapper in the foreground. -f keeps zsh's rc out of it.
    inner = f"{shlex.quote(orchestrator())} {args}; exec {shlex.quote(shell)} -l"
    wrap = f"{shlex.quote(shell)} {'-f ' if os.path.basename(shell) == 'zsh' else ''}-i -c {shlex.quote(inner)}"
    tmux("respawn-pane", "-k", "-t", pane, "-c", root, wrap, check=True)
    if not wait_started(tmux, pane, cap=LEAD_START_CAP, **timing):
        raise LeadRestartError(f"the new lead did not start in {root}; the pane shows:\n{pane_tail(tmux, pane)}")
    carry_to_successor(pane, home, t0_ms, state, old_id, "lead-restart", timing.get("sleep", time.sleep))
    return {"project": project, "pane": pane, "what": what}


def lead_main(argv):
    ap = argparse.ArgumentParser(prog="relay.py lead-restart")
    ap.add_argument("project")
    ap.add_argument("--resume", action="store_true")
    ap.add_argument("--doc", default=None)
    ap.add_argument("--socket", default="")
    a = ap.parse_args(argv)
    tmux = paneclass.tmux_runner(["-S", a.socket] if a.socket else [])
    try:
        r = restart_lead(tmux, a.project, resume=a.resume, doc=a.doc)
    except LeadRestartError as e:
        print(f"lead-restart: {e}", file=sys.stderr)
        return 1
    print(f"lead-restart: {r['project']} restarted ({r['what']})")
    print(f"pane {r['pane']}")
    return 0


def default_state():
    return str(tc_env.state_dir())


def main(argv=None):
    argv = sys.argv[1:] if argv is None else argv
    if argv[:1] == ["lead-restart"]:
        return lead_main(argv[1:])
    ap = argparse.ArgumentParser(description="hand the claude window to a fresh orchestrator")
    ap.add_argument("--session", required=True)
    ap.add_argument("--doc", required=True)
    ap.add_argument("--old-session", default="")
    ap.add_argument("--state", default=default_state())
    ap.add_argument("--socket", default="")
    ap.add_argument("--start-cap", type=float, default=START_CAP, help=argparse.SUPPRESS)   # test knob
    a = ap.parse_args(argv)
    tmux = paneclass.tmux_runner(["-S", a.socket] if a.socket else [])
    try:
        print(relay(tmux, a.session, a.doc, a.state, a.old_session, start_cap=a.start_cap))
        return 0
    except Exception as e:
        # last resort: the root is unknown, so the manual line cannot cd to it
        try:
            root = session_root(tmux, a.session)
        except Exception:
            root = None
        manual = launch_line(root, prompt_for(a.doc)) if root else f"{shlex.quote(orchestrator())} {shlex.quote(prompt_for(a.doc))}"
        print(f"relay failed: {e}\nStart the new lead by hand in the claude window:\nmanual: {manual}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
