"""notify: code-driven events from successive overviews (board/overview.py records), delivered as macOS banners.

Rules (spec 2026-10-28-overseer-design.md): an event fires once when its condition first appears, not again while it
holds, again after it clears and comes back; at most one event of a kind per project every RATE_S seconds; the first
overview, and a project's first appearance, only seed the latch (nothing "appears" at startup). TC_NOTIFY=0 turns
banners off only; the events list and the sinks (the discord feed, TC_DISCORD_ALERTS=0 turns it off) still run. weekly_pace
is latched by usage instead (PACE_STEP). A named plan's plan_done is announced once per board process: clearing and coming
back does not announce it again, and one already finished at the first overview or a project's first appearance counts as
announced. Claude Code empties a finished task list within seconds, so the finish usually shows only in the plan's file
(active False): that file view is announced only when this process has seen the same (project, name) live and unfinished,
else it is ignored. A list with no name follows the general rule. The osascript call goes through an injected runner. Pure
except for the runner and the clock.
"""
import os
import subprocess
import sys
import time
from collections import deque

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


class Notifier:
    def __init__(self, runner=None, enabled=None, now=time.time, rate_s=RATE_S, keep=100, sinks=None):
        self.runner = runner or osascript_runner
        self.sinks = ([] if os.environ.get("TC_DISCORD_ALERTS") == "0" else [discord_sink]) if sinks is None else list(sinks)
        self.enabled = (os.environ.get("TC_NOTIFY") != "0") if enabled is None else enabled
        self.now, self.rate_s = now, rate_s
        self.events = deque(maxlen=keep)
        self._active = set()        # (project, kind, key) true in the last overview
        self._projects = None       # projects seen in the last overview; None before the first
        self._last = {}             # (project, kind) -> ts of the last event emitted
        self._pace = {}             # project -> {used, elapsed} of the last weekly_pace ping (or the startup seed); memory only
        self._announced = set()     # (project, plan name) never to announce again; memory only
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
        paces = {p["project"]: p.get("pace") for p in ov.get("projects") or []}
        for name, at in list(self._pace.items()):
            pace = paces.get(name)
            if pace and (pace["used"] < at["used"] or pace["elapsed"] < at["elapsed"]):
                del self._pace[name]   # the 7-day window rolled over: a new week clears the latch
        for p in ov.get("projects") or []:
            plan = p.get("plan") or {}
            seed = self._projects is None or p["project"] not in self._projects
            if seed and plan.get("name") and finished(plan):   # a file view counts too: its list may come back
                self._announced.add((p["project"], plan["name"]))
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
                self._announced.add((c["project"], c["key"]))
            self._seq += 1
            events.append({"id": self._seq, "ts": now, **c})
        self._active = set(cur)
        self._projects = {p["project"] for p in ov.get("projects") or []}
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
