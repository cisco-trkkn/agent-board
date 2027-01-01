"""notify: code-driven events from successive overviews (board/overview.py records), delivered as macOS banners.

Rules (spec 2026-10-28-overseer-design.md): an event fires once when its condition first appears, not again while it
holds, again after it clears and comes back; at most one event of a kind per project every RATE_S seconds; the first
overview, and a project's first appearance, only seed the latch (nothing "appears" at startup). TC_NOTIFY=0 turns
banners off only; the events list and the sinks (the discord feed, TC_DISCORD_ALERTS=0 turns it off) still run. weekly_pace
is latched by usage instead (PACE_STEP). A named plan's plan_done is announced once: clearing and coming back does
not announce it again, and one already finished at the first overview or a project's first appearance counts as announced.
With a store (the board gives announced_path()) that also holds across restarts: the names are written there before the
post goes out, so a crash in between loses a post and never repeats one. Claude Code empties a finished task list within seconds, so the finish usually shows only in the plan's file
(active False): that file view is announced only when this process has seen the same (project, name) live and unfinished,
else it is ignored. A list with no name follows the general rule. The osascript call goes through an injected runner. Pure
except for the runner, the clock and the store.
"""
import json
import os
import subprocess
import sys
import time
from collections import deque
from pathlib import Path

import tc_env

KINDS = ("needs_you", "plan_done", "test_failed", "context", "usage", "failing", "stuck", "weekly_pace", "limit_hold")
RATE_S = 300      # at most one event of a kind per project in this window
USAGE_KINDS = ("burn", "total", "day_total")
PACE_MARGIN = 15  # weekly usage this many points above the elapsed share of the week (queue mode only)
PACE_STEP = 15    # after a weekly_pace ping at usage U, none again until usage reaches U + PACE_STEP or the week resets


def finished(plan):
    """(done, total) of a plan with every task completed, else None."""
    total, done = plan.get("total") or 0, plan.get("done") or 0
    return (done, total) if total and done == total else None


def conditions(ov):
    """Every condition true in one overview: [{project, kind, key, title, text}]. Deterministic order."""
    out = []

    def add(project, kind, key, title, text):
        out.append({"project": project, "kind": kind, "key": str(key), "title": title, "text": text})

    for p in ov.get("projects") or []:
        name = p["project"]
        for n in p.get("needs_you") or []:
            add(name, "needs_you", n["pane"], f"{name}: needs you", f"{n['window']} is waiting for you")
        plan = p.get("plan") or {}
        counts = finished(plan)
        if counts:
            done, total = counts
            add(name, "plan_done", plan.get("name") or "", f"{name}: plan finished", f"{plan.get('name') or 'plan'} · {done}/{total} done")
            out[-1]["live"] = bool(plan.get("active"))   # False: the view shows a plan file from disk
        r = p.get("last_run")
        if r and r.get("exit") not in (None, 0):
            add(name, "test_failed", r["id"], f"{name}: test run failed", f"exit {r['exit']} · {(r.get('cmd') or '')[:80]}")
        pace = p.get("pace") if p.get("queue") else None
        if pace and pace["used"] - pace["elapsed"] > PACE_MARGIN:
            add(name, "weekly_pace", "seven_day", f"{name}: weekly usage ahead of pace",
                f"weekly usage {pace['used']:g}% with {pace['elapsed']:g}% of the week gone")
        for a in p.get("alerts") or []:
            who = a.get("session") or name
            if a.get("kind") == "context":
                add(name, "context", who, f"{name}: high context", f"{who} context at {a.get('context_pct')}%")
            elif a.get("kind") == "failing":
                add(name, "failing", who, f"{name}: agent failing", f"{who} failed {a.get('fail_streak')} tool calls in a row")
            elif a.get("kind") == "stuck":
                run = f" (running {a['tool']})" if a.get("tool") else ""
                add(name, "stuck", who, f"{name}: agent stuck",
                    f"{who} has been on one turn for {(a.get('turn_s') or 0) // 60} min and no tool call has finished for {(a.get('quiet_s') or 0) // 60} min{run}")
            elif a.get("kind") in USAGE_KINDS:
                add(name, "usage", f"{a['kind']}:{who}", f"{name}: high usage", f"{who} {a.get('label', '')}".strip())
    return out


def _esc(s):
    return str(s).replace("\\", "\\\\").replace('"', '\\"')


def banner_argv(title, text):
    return ["osascript", "-e", f'display notification "{_esc(text)}" with title "{_esc(title)}"']


def osascript_runner(argv):
    subprocess.run(argv, capture_output=True, text=True, timeout=10, check=True)


def discord_sink(ev):
    """Append the event to the project's discord feed (tier per kind, the running spec's thread when known), only when the
    project has a bridge.json channel. Never raises."""
    try:
        import discord_feed
        discord_feed.sink_event(ev)
    except Exception as e:   # noqa: BLE001
        print(f"notify: discord sink failed: {type(e).__name__}: {e}", file=sys.stderr, flush=True)


def announced_path():
    """The board's store. In agent_base(), not state_dir(): that one is under $TMPDIR and a reboot may empty it."""
    return tc_env.agent_base() / "plans-announced.json"


def _plan_exists(e):
    """The entry's plan (its .md or .md.tasks.json) is at its recorded path or, for a worktree since removed, in the repo."""
    try:
        files = [e["file"]] if e["file"] else []
        if e["root"]:
            files.append(str(Path(e["root"]) / "docs" / "superpowers" / "plans" / f"{e['name']}.md"))
        return any(Path(f + end).is_file() for f in files for end in ("", ".tasks.json"))
    except (OSError, ValueError):
        return True


def load_announced(path):
    """{(project, name): entry} without the plans whose file is gone; a missing or broken file is empty."""
    try:
        rows = json.loads(Path(path).read_text(encoding="utf-8"))["plans"]
        rows = [{k: str(r.get(k) or "") for k in ("project", "name", "file", "root")} for r in rows if isinstance(r, dict)]
    except (OSError, ValueError, KeyError, TypeError):
        return {}
    return {(r["project"], r["name"]): r for r in rows if r["project"] and r["name"] and _plan_exists(r)}


def save_announced(path, plans):
    """{"plans": [{"project", "name", "file", "root"}]}, tmp and rename."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps({"plans": [plans[k] for k in sorted(plans)]}, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, path)


class Notifier:
    def __init__(self, runner=None, enabled=None, now=time.time, rate_s=RATE_S, keep=100, sinks=None, store=None):
        self.runner = runner or osascript_runner
        self.sinks = ([] if os.environ.get("TC_DISCORD_ALERTS") == "0" else [discord_sink]) if sinks is None else list(sinks)
        self.enabled = (os.environ.get("TC_NOTIFY") != "0") if enabled is None else enabled
        self.now, self.rate_s = now, rate_s
        self.events = deque(maxlen=keep)
        self._active = set()        # (project, kind, key) true in the last overview
        self._projects = None       # projects seen in the last overview; None before the first
        self._last = {}             # (project, kind) -> ts of the last event emitted
        self._pace = {}             # project -> {used, elapsed} of the last weekly_pace ping (or the startup seed); memory only
        self.store = store          # file of the announced plans; None: memory only
        self._announced = load_announced(store) if store else {}   # (project, plan name) -> entry, never to announce again
        self._unsaved = False       # an announced plan is not in the store yet
        self._running = set()       # (project, plan name) seen live and unfinished; memory only
        self._seq = 0

    def observe(self, ov):
        """Compare one overview with the previous; return the events emitted (also appended to .events)."""
        now = self.now()
        for p in ov.get("projects") or []:
            plan = p.get("plan") or {}
            if plan.get("active") and plan.get("name") and plan.get("total") and not finished(plan):
                self._running.add((p["project"], plan["name"]))
        # a finished file of a plan never seen running is dropped here, so it never counts as "still true" for a live finish
        cur = {(c["project"], c["kind"], c["key"]): c for c in conditions(ov)
               if c.pop("live", True) or (c["project"], c["key"]) in self._running}
        records = {p["project"]: p for p in ov.get("projects") or []}
        paces = {p["project"]: p.get("pace") for p in ov.get("projects") or []}
        for name, at in list(self._pace.items()):
            pace = paces.get(name)
            if pace and (pace["used"] < at["used"] or pace["elapsed"] < at["elapsed"]):
                del self._pace[name]   # the 7-day window rolled over: a new week clears the latch
        for p in ov.get("projects") or []:
            plan = p.get("plan") or {}
            seed = self._projects is None or p["project"] not in self._projects
            if seed and plan.get("name") and finished(plan):   # a file view counts too: its list may come back
                self._announce(p, plan["name"])
        events = []
        fresh = set(cur) - self._active
        for k in sorted(cur):
            c = cur[k]
            pace = c["kind"] == "weekly_pace"
            if k not in fresh and not pace:
                continue   # still true since the last overview: fires once (weekly_pace is latched by usage instead)
            if self._projects is None or c["project"] not in self._projects:
                if pace:
                    self._pace[c["project"]] = dict(paces[c["project"]])
                continue   # first overview, or a project that just appeared: seed only
            if c["kind"] == "plan_done" and (c["project"], c["key"]) in self._announced:
                continue
            if pace and not self._pace_due(c["project"], paces[c["project"]]):
                continue
            last = self._last.get((c["project"], c["kind"]))
            if last is not None and now - last < self.rate_s:
                continue
            self._last[(c["project"], c["kind"])] = now
            if pace:
                self._pace[c["project"]] = dict(paces[c["project"]])
            if c["kind"] == "plan_done" and c["key"]:
                self._announce(records[c["project"]], c["key"])
            self._seq += 1
            events.append({"id": self._seq, "ts": now, **c})
        self._active = set(cur)
        self._projects = {p["project"] for p in ov.get("projects") or []}
        self._save()   # before any post
        for ev in events:
            self.events.append(ev)
            if self.enabled:
                self.banner(ev)
            for sink in self.sinks:
                try:
                    sink(ev)
                except Exception as e:   # noqa: BLE001 - one failing sink never blocks the next or the banner
                    print(f"notify: sink failed: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
        return events

    def _announce(self, record, name):
        key = (record["project"], name)
        if key not in self._announced:
            self._announced[key] = {"project": key[0], "name": name, "file": (record.get("plan") or {}).get("file") or "",
                                    "root": record.get("path") or ""}
            self._unsaved = True

    def _save(self):
        if not (self.store and self._unsaved):
            return
        try:
            save_announced(self.store, self._announced)
            self._unsaved = False
        except OSError as e:
            print(f"notify: announced plans not saved: {type(e).__name__}: {e}", file=sys.stderr, flush=True)

    def _pace_due(self, project, pace):
        """True when a weekly_pace ping may fire: no latch yet, or usage reached the latch's usage + PACE_STEP."""
        at = self._pace.get(project)
        return at is None or pace["used"] >= at["used"] + PACE_STEP

    def banner(self, ev):
        try:
            self.runner(banner_argv(ev["title"], ev["text"]))
        except Exception as e:   # noqa: BLE001 - a failed banner is logged and nothing else happens
            print(f"notify: banner failed: {type(e).__name__}: {e}", file=sys.stderr, flush=True)

    def recent(self):
        return list(self.events)
