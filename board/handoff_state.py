#!/usr/bin/env python3
"""handoff_state: the factual sections of a handoff doc, as Markdown, from live state (`tmux-ctl handoff-state`).

Default: `## State of the work` (queue mode, engine, queue lines, open tasks, SDD ledgers, live teammates).
--boundary: the boundary doc's `## Queue state` and `## Live state`.
Read-only. Every source that fails prints as `none` (engine: `not running`); the exit code is 0 once it has printed.
"""
import argparse
import json
import os
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))  # python3 -I does not add the script dir
import paneclass, planview  # noqa: E402

REPO = Path(__file__).resolve().parent.parent
PLAN_RUN = "Plan & run:"
MATE = "✦ "
LEDGER_LINES = 10


def _run(argv, timeout=30):
    """(exit code, stdout without trailing newlines); (1, "") when the command cannot run or times out."""
    try:
        r = subprocess.run(argv, capture_output=True, text=True, errors="replace", timeout=timeout)
    except (OSError, ValueError, subprocess.SubprocessError):
        return 1, ""
    return r.returncode, r.stdout.rstrip("\n")


def ctl(args, timeout=30):
    return _run([os.environ.get("TC_TMUX_CTL") or str(REPO / "bin" / "tmux-ctl")] + list(args), timeout)


def _out(rc_out):
    """The lines of a command that succeeded, else []."""
    rc, out = rc_out
    return out.splitlines() if rc == 0 else []


def main_root(cwd):
    rc, out = _run(["git", "-C", str(cwd), "rev-parse", "--path-format=absolute", "--git-common-dir"])
    return Path(out).parent if rc == 0 and out else Path(cwd)


def _meta(t):
    m = t.get("metadata")
    return m if isinstance(m, dict) else {}


def lead_tasks(session, home, tmux):
    try:
        tasks = planview.raw_live_list(home, *planview.lead_entry(session, home, tmux))[1]
        return sorted(tasks, key=lambda t: planview._id_key(t.get("id", "")))
    except Exception:
        return []


def _is_run(t):
    return str(t.get("subject", "")).startswith(PLAN_RUN)


def _ledger(task, root):
    """(plan name, last lines of its SDD progress.md or None, the path looked for first)."""
    meta = _meta(task)
    name = Path(str(meta["plan"])).stem
    rel = Path(".superpowers") / "sdd" / name / "progress.md"
    places = [root / rel]
    if meta.get("worktree"):
        places.insert(0, root / str(meta["worktree"]) / rel)
    for p in places:
        try:
            return name, p.read_text(errors="replace").splitlines()[-LEDGER_LINES:], p
        except OSError:
            continue
    return name, None, places[0]


def teammates(session, tmux):
    try:
        names = tmux("list-windows", "-t", f"={session}", "-F", "#{window_name}").splitlines()
    except Exception:
        return []
    return [n[len(MATE):] for n in names if n.startswith(MATE)]


def gather(session, root, home, tmux):
    tasks = lead_tasks(session, home, tmux)
    ledgers = []
    for t in tasks:
        if _is_run(t) and t.get("status") == "in_progress" and _meta(t).get("plan"):
            try:
                ledgers.append(_ledger(t, root))
            except Exception:
                continue
    running = ctl(["engine", "status", "--unfinished"])[0] == 0
    awake = _out(ctl(["awake", "status"]))
    return {
        "tasks": tasks,
        "awake": awake[0] if awake else "none",
        "engine": (running, _out(ctl(["engine", "status"])) if running else []),
        "waiting": _out(ctl(["engine", "status", "--waiting"])),
        "ledgers": ledgers,
        "teammates": teammates(session, tmux),
        "dirty": _out(_run(["git", "-C", str(root), "status", "--short"])),
        "worktrees": _out(_run(["git", "-C", str(root), "worktree", "list"])),
    }


def _list(items):
    return [f"- {i}" for i in items] or ["none"]


def _fence(lines):
    return ["```text", *lines, "```"] if lines else ["none"]


def _queue_mode(g):
    return any(isinstance(_meta(t).get("queue"), dict) for t in g["tasks"])


def _state_lines(g):
    out = ["Queue mode: on", f"Awake: {g['awake']}"] if _queue_mode(g) else []
    running, status = g["engine"]
    out.append("Engine: running" if running else "Engine: not running")
    if status:
        out += _fence(status)
    return out


def _queue_lines(g):
    lines = []
    for t in filter(_is_run, g["tasks"]):
        meta = _meta(t)
        q = meta.get("queue")
        q = json.dumps(q, separators=(",", ":"), sort_keys=True) if isinstance(q, dict) else "-"
        rest = "; ".join(f"{k} {meta.get(k) or '-'}" for k in ("worktree", "branch", "plan", "outcome"))
        lines.append(f"#{t.get('id', '')} {t.get('subject', '')}: {t.get('status', 'pending')}; queue {q}; {rest}")
    return _list(lines)


def _open_lines(g):
    return _list([f"#{t.get('id', '')} [{t.get('status', 'pending')}] {t.get('subject', '')} "
                  f"(owner {t.get('owner') or '-'}, tier {planview._tier(t) or '-'})"
                  for t in g["tasks"] if t.get("status") != "completed" and not _is_run(t)])


def _ledger_lines(g):
    out = []
    for name, lines, where in g["ledgers"]:
        out.append(f"#### {name}")
        out += [f"no ledger at {where}"] if lines is None else _fence(lines)
    return out or ["none"]


def render_full(g):
    return "\n".join([
        "## State of the work", "", *_state_lines(g), "",
        "### Queue", *_queue_lines(g), "",
        "### Open tasks", *_open_lines(g), "",
        "### Ledgers", *_ledger_lines(g), "",
        "### Live teammates", *_list(g["teammates"]),
    ])


def render_boundary(g):
    batches = []
    for t in g["tasks"]:
        q = _meta(t).get("queue")
        b = q.get("batch") if isinstance(q, dict) and t.get("status") != "completed" else None
        if b and str(b) not in batches:
            batches.append(str(b))
    nxt = next((str(t["subject"])[len(PLAN_RUN):].strip() for t in g["tasks"]
                if _is_run(t) and t.get("status") == "pending"), "none")
    return "\n".join([
        "## Queue state", "", *_state_lines(g),
        f"Batch: {', '.join(batches) or 'none'}",
        f"Next spec: {nxt}", "",
        *_queue_lines(g), "",
        "## Live state", "",
        "Uncommitted files (main checkout):", *_list(g["dirty"]), "",
        "Worktrees:", *_list(g["worktrees"]), "",
        "Waiting on the user:", *_fence(g["waiting"]), "",
        "Live teammates:", *_list(g["teammates"]),
    ])


def main(argv=None):
    ap = argparse.ArgumentParser(prog="handoff-state")
    ap.add_argument("--session", required=True)
    ap.add_argument("--root", default=".")
    ap.add_argument("--boundary", action="store_true")
    a = ap.parse_args(argv)
    home = Path(os.environ.get("CLAUDE_CONFIG_DIR") or Path.home() / ".claude")
    tmux = paneclass.tmux_runner(("-u",))  # -u: without a UTF-8 locale tmux prints ✦ as _
    g = gather(a.session, main_root(a.root), home, tmux)
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    print(render_boundary(g) if a.boundary else render_full(g))
    return 0


if __name__ == "__main__":
    sys.exit(main())
