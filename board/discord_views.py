"""discord_views: what every project bot reads about the projects, in _shared/views.json.

write() fills, for each project with a home channel: its status line, queue and tasks texts and its lead's state. The bridges
read the file to answer /status, /queue, /tasks and /lead. known() says whether a name is a project.
`approvals` is {} for now. Test: tests/test_discord_views.py."""
import fcntl
import json
import os
import re
import sys

import discord_feed
import sessions
import tc_env
import usage

QUEUE_MAX = 1800
PROJECT_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*$")
BLOCKING = ("failing", "stuck")


def _load(p):
    try:
        v = json.loads(p.read_text(encoding="utf-8"))
        return v if isinstance(v, dict) else {}
    except (OSError, ValueError):
        return {}


def _pct(v):
    if isinstance(v, dict):
        v = v.get("used_percentage", v.get("utilization"))
    return f"{round(v)}%" if isinstance(v, (int, float)) and not isinstance(v, bool) else "—"


def queue_text(lead_tasks, floor=None):
    """The /queue view: the queue line, then one line per `Plan & run:` task in id order."""
    tasks = [t for t in (lead_tasks or []) if isinstance(t, dict)]
    out = [discord_feed._queue(tasks, floor)]
    runs = sorted((t for t in tasks if str(t.get("subject", "")).startswith(discord_feed._PLAN_RUN)), key=discord_feed._tid)
    for t in runs:
        mark = {"completed": "✓", "in_progress": "▶"}.get(t.get("status"), "·")
        meta = t.get("metadata") if isinstance(t.get("metadata"), dict) else {}
        out.append(f"{mark} {discord_feed._spec_name(t['subject'])}" + (f" — {meta['outcome']}" if meta.get("outcome") else ""))
    return "\n".join(out)[:QUEUE_MAX]


def tasks_text(lead_tasks, floor):
    """The /tasks view: the running Plan & run task's own tasks, `#id status owner tier subject[:60]`, at most QUEUE_MAX chars.
    '' when the floor is unknown or the spec has no tasks."""
    if floor is None:
        return ""
    own = [t for t in (lead_tasks or []) if isinstance(t, dict) and not str(t.get("subject", "")).startswith(discord_feed._PLAN_RUN)
           and (discord_feed._num(t.get("id")) or 0) > floor]
    own.sort(key=discord_feed._tid)
    lines = [f"#{t.get('id')} {t.get('status') or '-'} {t.get('owner') or '-'} {discord_feed._tier(t) or '-'} {str(t.get('subject') or '')[:60]}"
             for t in own]
    return "\n".join(lines)[:QUEUE_MAX]


def lead_view(info, holders, tap, handoffs, now):
    """One project's views.json `leads` entry; every missing value is null."""
    sid = info.get("session_id") or None
    pct = usage._get(tap.get(sid), "context_window", "used_percentage") if sid else None
    doc = age = None
    if info.get("root"):
        doc = sessions.newest_handoff(info["root"], handoffs)
        if doc:
            try:
                age = max(0, int(now - os.path.getmtime(doc)))
            except OSError:
                doc = None
    return {"window": info.get("window") or None, "pane": info.get("pane") or None, "pid": info.get("pid") or None,
            "state": info.get("state") or None, "holds_bot": info.get("pane") in holders,
            "context_pct": pct if isinstance(pct, (int, float)) and not isinstance(pct, bool) else None,
            "session_id": sid, "doc": doc, "doc_age_s": age}


def _project_line(record, tasks, link, floor=None):
    p = record.get("project", "?")
    al = [a for a in record.get("alerts") or [] if isinstance(a, dict)]
    label = lambda a: str(a.get("label", a.get("kind", "?")))
    blockers = ", ".join(label(a) for a in al if a.get("kind") in BLOCKING) or "none"
    others = ", ".join(label(a) for a in al if a.get("kind") not in BLOCKING)
    queue = discord_feed._queue([t for t in (tasks or []) if isinstance(t, dict)], floor)
    line = (f"**{p}** · {queue} · blockers: {blockers}" + (f" · alerts: {others}" if others else "")
            + f" · waiting on you: {len(record.get('needs_you') or [])}")
    return line + (f" · <{link}>" if link else "")


def _link(project):
    """https://discord.com/channels/<guild>/<channel> for the project, '' when either is unknown."""
    d = tc_env.discord_dir(project)
    channel, guild = _load(d / "bridge.json").get("channel"), _load(d / "bridge-state.json").get("guild_id")
    return f"https://discord.com/channels/{guild}/{channel}" if channel and guild else ""


def _part(out, project, what, build):
    """out[project] = build(); a failure loses only this entry."""
    try:
        out[project] = build()
    except Exception as e:   # noqa: BLE001 -- one odd record never loses the file
        print(f"discord_views: {what} skipped ({project}): {type(e).__name__}: {e}", file=sys.stderr, flush=True)


def _listed(records):
    """{project: record} of the records that name a project with a home channel."""
    out = {}
    for r in records:
        p = r.get("project") if isinstance(r, dict) else None
        if not (isinstance(p, str) and PROJECT_RE.match(p)):
            continue
        try:
            if discord_feed.channel_of(p):
                out[p] = r
        except Exception as e:   # noqa: BLE001
            print(f"discord_views: project skipped ({p}): {type(e).__name__}: {e}", file=sys.stderr, flush=True)
    return out


def _leads(lead_info, now, holder_panes, handoffs):
    """The `leads` entries of the projects in lead_info."""
    out = {}
    if not lead_info:
        return out
    try:   # one holder lookup for every lead; a failure leaves the leads without the bot
        holders = holder_panes([(i.get("pane"), i.get("pane_pid")) for i in lead_info.values()]) if holder_panes else set()
    except Exception as e:   # noqa: BLE001
        print(f"discord_views: holder lookup skipped: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
        holders = set()
    try:
        tap = usage.tap_entries(now, 3600)
    except Exception:   # noqa: BLE001 -- no taps: context unknown
        tap = {}
    hd = handoffs or str(tc_env.agent_base() / "handoffs")
    for p, i in lead_info.items():
        _part(out, p, "lead", lambda: lead_view(i, holders, tap, hd, now))
    return out


def _build(records, tasks_by_project, now, lead_info, holder_panes, handoffs):
    listed = _listed(records)
    tasks_by_project = tasks_by_project or {}
    status, queue, tasks = {}, {}, {}
    for p, r in listed.items():
        try:
            floor = discord_feed.spec_floor(p)
        except Exception:   # noqa: BLE001 -- floor unknown
            floor = None
        own = tasks_by_project.get(p)
        _part(status, p, "status", lambda: _project_line(r, own, _link(p), floor))
        _part(queue, p, "queue", lambda: queue_text(own, floor))
        _part(tasks, p, "tasks", lambda: tasks_text(own, floor))
    leads = _leads({p: i for p, i in (lead_info or {}).items() if p in listed and isinstance(i, dict)}, now, holder_panes, handoffs)
    return {"ts": now, "projects": sorted(listed), "status": status, "queue": queue, "tasks": {p: t for p, t in tasks.items() if t},
            "leads": leads, "approvals": {}}


def write(records, tasks_by_project, now, lead_info=None, holder_panes=None, handoffs=None):
    """Write _shared/views.json; False, writing nothing, when another writer holds the lock."""
    d = tc_env.shared_dir()
    d.mkdir(mode=0o700, parents=True, exist_ok=True)
    d.chmod(0o700)
    with open(d / "views.lock", "w") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            return False
        data = _build(records, tasks_by_project, now, lead_info, holder_panes, handoffs)
        tmp = d / "views.json.tmp"
        tmp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        os.replace(tmp, d / "views.json")
    return True


def known(project):
    """A project of the last written views, or one with a folder under discord/."""
    if not project or PROJECT_RE.match(str(project)) is None:
        return False
    return project in (_load(tc_env.shared_dir() / "views.json").get("projects") or []) or tc_env.discord_dir(project).is_dir()
