#!/usr/bin/env python3
"""taskwin: the tasks window renderer (the `tasks` window of a dev session).

render(view, timing, width, height, now, frame, color, session="", tier_model=None, ui=None, ctx=None) -> str
  view    planview.view() output: {"name", "active", "tasks": [{"id","subject","status","owner","state","tier","blockedBy"}]}
  timing  taskwin_state state ({} when unknown): {"tasks": {id: {"since","started",…}}, "events": [...]}
  color   "truecolor" | "256" | "none" (color_mode(env) picks one from NO_COLOR / COLORTERM)
  ui      taskwin_ui state ({"view", "cursor", "filter", "collapsed", "help"}); None keeps the plain plan screen.
          With it, line 0 is the tab header `[1 queue] 2 plan 3 history  <name>` and one of three views is drawn:
          queue (one row per `Plan & run:` item), plan (today's graph or list) and history; ui["help"] adds
          HELP as the last of `height` lines. The cursor is clamped here, so a stale one is safe.
  ctx     {"titles": {spec: title}, "report": path, "history": [entry]} for the queue and history views
Pure: no I/O, no clock, no tmux. Lines joined by "\\n", at most `height` of them, each at most `width` display cells.

Width ≥ 80: cards in columns by dependency depth, box-drawing connectors from blocker to dependent, the critical
path (longest unfinished chain) in the accent colour; when too wide (cards under CARD_MIN) or too tall, all-completed
columns collapse into one `● first–last done` row above the graph, and if it still does not fit the list layout is
used. Width < 80: one line per task with `⇠ 2,3` blocker hints. No ✗ anywhere.
"""
import argparse
import json
import os
import re
import shutil
import signal
import sys
import time
import unicodedata
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))  # python3 -I does not add the script dir

import taskwin_hist  # noqa: E402
import taskwin_state  # noqa: E402
import taskwin_ui  # noqa: E402
import taskwin_views  # noqa: E402

HEADER_ROWS = 3
CARD_H, GAP, GUTTER = 4, 1, 4
CARD_MAX, CARD_MIN = 32, 16
GRAPH_MIN_WIDTH = 80
DONE_TTL, PLAN_DONE_TTL = 2.0, 5.0

SPIN = "◐◓◑◒"
GLYPH = {"completed": "●", "pending": "○", "blocked": "◌ 🔒"}
STATUS_STYLE = {"completed": "green", "in_progress": "amber", "pending": "grey", "blocked": "dim"}
TIER_STYLE = {"haiku": "cyan", "sonnet": "blue", "fable": "violet"}
TIER_MODEL = {"mechanical": "haiku", "standard": "sonnet", "frontier": "fable"}  # plan modelTier -> badge
STATE_WORD = {"waiting": "needs you", "ready": "idle", "gone": "gone"}
STATE_STYLE = {"working": "amber", "waiting": "red", "ready": "grey", "gone": "dim"}
IDLE_LINE = "No tasks yet — the lead's list shows up here"
CONFETTI = "✦✧∘⁘✺❋"
CONFETTI_STYLES = ("amber", "violet", "green", "cyan", "red", "blue")

# style name -> (truecolor params, 256-colour params); tuned to read on dark and light backgrounds
SGR = {
    "green": ("38;2;63;185;80", "38;5;71"),
    "amber": ("38;2;219;154;4", "38;5;178"),
    "red": ("38;2;229;83;75", "38;5;167"),
    "grey": ("38;2;139;148;158", "38;5;245"),
    "dim": ("2;38;2;139;148;158", "2;38;5;245"),
    "accent": ("1;38;2;197;112;236", "1;38;5;171"),
    "cyan": ("38;2;57;186;200", "38;5;44"),
    "blue": ("38;2;88;140;255", "38;5;75"),
    "violet": ("38;2;160;118;249", "38;5;141"),
    "bold": ("1", "1"),
    "inverse": ("7", "7"),
}

_SGR_RE = re.compile(r"\x1b\[[0-9;]*m")


# ---------------------------------------------------------------- text measuring

def cells(s):
    """Display cells of `s`: East Asian Wide/Fullwidth and emoji count 2, combining marks and selectors 0."""
    n = 0
    for ch in s:
        if unicodedata.combining(ch) or ch in ("​", "‌", "‍") or "︀" <= ch <= "️":
            continue
        n += 2 if unicodedata.east_asian_width(ch) in ("W", "F") else 1
    return n


def _cw(ch):
    if unicodedata.combining(ch) or ch in ("​", "‌", "‍") or "︀" <= ch <= "️":
        return 0
    return 2 if unicodedata.east_asian_width(ch) in ("W", "F") else 1


def truncate(s, room):
    """`s` cut to `room` cells with a trailing `…` when something was cut."""
    if room <= 0:
        return ""
    if cells(s) <= room:
        return s
    out, used = [], 0
    for ch in s:
        w = _cw(ch)
        if used + w > room - 1:
            break
        out.append(ch)
        used += w
    return "".join(out) + "…"


def strip(s):
    """`s` without SGR escape sequences."""
    return _SGR_RE.sub("", s)


def fmt_dur(secs):
    secs = max(0, int(secs))
    if secs < 60:
        return "<1m"
    m, h, d = (secs // 60) % 60, (secs // 3600) % 24, secs // 86400
    if secs < 3600:
        return f"{m}m"
    if secs < 86400:
        return f"{h}h" + (f" {m}m" if m else "")
    return f"{d}d" + (f" {h}h" if h else "")


def color_mode(env):
    if "NO_COLOR" in env:
        return "none"
    if str(env.get("COLORTERM", "")).lower() in ("truecolor", "24bit"):
        return "truecolor"
    return "256"


# ---------------------------------------------------------------- canvas

class Canvas:
    """A width×height grid of (char, style); a wide char owns its cell and a "" placeholder to its right."""

    def __init__(self, width, height):
        self.w, self.h = width, height
        self.ch = [[" "] * width for _ in range(height)]
        self.st = [[()] * width for _ in range(height)]

    def put(self, x, y, text, style=()):
        """Write `text` at (x, y); returns the x after it. Clipped to the canvas."""
        if not (0 <= y < self.h):
            return x + cells(text)
        for c in text:
            w = _cw(c)
            if w == 0:
                continue  # combining marks and selectors are dropped: one cell, one char
            if x + w > self.w:
                break
            if x >= 0:
                self.ch[y][x], self.st[y][x] = c, tuple(style)
                if w == 2:
                    self.ch[y][x + 1], self.st[y][x + 1] = "", tuple(style)
            x += w
        return x

    def put_segs(self, x, y, segs, room, extra=()):
        """Write (text, style) segments at (x, y) within `room` cells, ending with `…` when cut."""
        total = sum(cells(t) for t, _ in segs)
        if total <= room:
            for t, s in segs:
                x = self.put(x, y, t, s + extra)
            return x
        used = 0
        for t, s in segs:
            for c in t:
                w = _cw(c)
                if used + w > room - 1:
                    return self.put(x, y, "…", s + extra)
                x = self.put(x, y, c, s + extra)
                used += w
        return x

    def invert_row(self, y):
        """Add `inverse` to every cell of row y up to its last non-blank one (the cursor row in colour)."""
        if not (0 <= y < self.h):
            return
        end = self.w
        while end > 0 and self.ch[y][end - 1] in (" ", ""):
            end -= 1
        for x in range(end):
            self.st[y][x] = tuple(self.st[y][x]) + ("inverse",) if "inverse" not in self.st[y][x] else self.st[y][x]

    def get(self, x, y):
        return self.ch[y][x] if 0 <= x < self.w and 0 <= y < self.h else None

    def lines(self, color):
        out = []
        for y in range(self.h):
            row, sty = self.ch[y], self.st[y]
            end = self.w
            while end > 0 and row[end - 1] in (" ", "") and not (row[end - 1] == "" and row[end - 2] != " "):
                end -= 1
            if color == "none":
                out.append("".join(row[:end]))
                continue
            parts, cur, seen = [], (), False
            for x in range(end):
                c = row[x]
                if c == "":
                    continue
                s = sty[x]
                if s != cur:
                    if cur:
                        parts.append("\x1b[0m")
                    if s:
                        parts.append("\x1b[" + _sgr(s, color) + "m")
                        seen = True
                    cur = s
                parts.append(c)
            if seen:
                parts.append("\x1b[0m")
            out.append("".join(parts))
        return out


def _sgr(style, color):
    i = 0 if color == "truecolor" else 1
    names = sorted(style, key=lambda n: n != "inverse")  # inverse first: \x1b[7;38;…m
    return ";".join(p for p in (SGR[n][i] for n in names) if p)


# ---------------------------------------------------------------- graph helpers

def _known_blockers(tasks):
    ids = {t["id"] for t in tasks}
    return {t["id"]: [b for b in t.get("blockedBy") or [] if b in ids and b != t["id"]] for t in tasks}


def _longest(ids, edges):
    """Longest chain ending at each id over `edges` (id -> blockers); a cycle's back edge counts 0."""
    memo = {}

    def go(i, stack):
        if i in memo:
            return memo[i]
        if i in stack:
            return 0
        stack.add(i)
        v = max((go(b, stack) + 1 for b in edges[i]), default=0)
        stack.discard(i)
        memo[i] = v
        return v

    for i in ids:
        go(i, set())
    return memo


def depths(tasks):
    """{id: depth}: the longest blockedBy chain to a root; unknown blocker ids ignored, cycles broken."""
    edges = _known_blockers(tasks)
    return _longest([t["id"] for t in tasks], edges)


def critical_path(tasks):
    """Ids of the longest chain of unfinished tasks, blocker first; [] when no chain has two tasks."""
    unfinished = [t["id"] for t in tasks if t["status"] != "completed"]
    us = set(unfinished)
    edges = {i: [b for b in bs if b in us] for i, bs in _known_blockers(tasks).items() if i in us}
    best = _longest(unfinished, edges)
    if not best:
        return []
    end = max(unfinished, key=lambda i: best[i])
    if best[end] < 1:
        return []
    path, cur, seen = [end], end, {end}
    while best[cur] > 0:
        nxt = next((b for b in edges[cur] if best[b] == best[cur] - 1 and b not in seen), None)
        if nxt is None:
            break
        path.append(nxt)
        seen.add(nxt)
        cur = nxt
    path.reverse()
    return path if len(path) >= 2 else []


# ---------------------------------------------------------------- pieces

def _badge(t, tier_model=None):
    """(model name, style) for the task's tier; None when there is no badge."""
    raw = t.get("tier") or ""
    tm = TIER_MODEL if tier_model is None else {**TIER_MODEL, **tier_model}
    if raw in tm:
        model = tm[raw]
        if not isinstance(model, str) or not model or model == "inherit":
            return None
        return (model, (TIER_STYLE[model],) if model in TIER_STYLE else ())
    return (raw, (TIER_STYLE[raw],)) if raw in TIER_STYLE else None


def load_tier_model(root):
    """{tier: model} from <root>/docs/superpowers/model-routing.json; TIER_MODEL per tier on any problem."""
    try:
        data = json.loads((Path(root) / "docs" / "superpowers" / "model-routing.json").read_text())
    except (OSError, ValueError):
        data = {}
    if not isinstance(data, dict):
        data = {}
    return {k: (data[k] if isinstance(data.get(k), str) else v) for k, v in TIER_MODEL.items()}


def _status_glyph(t, frame):
    return SPIN[frame % 4] if t["status"] == "in_progress" else GLYPH.get(t["status"], "○")


def _owner_segs(t, frame):
    if not t.get("owner"):
        return []
    state = t.get("state") or ""
    style = (STATE_STYLE.get(state, "grey"),)
    star = "✦" if (state != "working" or frame % 2 == 0) else "✧"
    segs = [(f"{star} {t['owner']}", style)]
    if state in STATE_WORD:
        segs.append((" " + STATE_WORD[state], style))
    return segs


def _since(timing, t, now):
    k = ((timing or {}).get("tasks") or {}).get(t["id"]) or {}
    s = k.get("since")
    return fmt_dur(now - s) if isinstance(s, (int, float)) else ""


def _young(timing, kind, now, ttl):
    for e in (timing or {}).get("events") or []:
        if isinstance(e, dict) and e.get("kind") == kind and 0 <= now - (e.get("at") or 0) < ttl:
            return e
    return None


def _young_ids(timing, now):
    """Ids of every task with a `done` event younger than DONE_TTL."""
    return {str(e.get("id")) for e in (timing or {}).get("events") or []
            if isinstance(e, dict) and e.get("kind") == "done" and 0 <= now - (e.get("at") or 0) < DONE_TTL}


def _summary(tasks):
    return f"● {tasks[0]['id']}–{tasks[-1]['id']} done" if len(tasks) > 1 else f"● {tasks[0]['id']} done"


# ---------------------------------------------------------------- header

def _header(cv, view, tasks, timing, width, now, frame, tabs=None, name=None, note=""):
    name = name if name is not None else (view.get("name") or "Tasks")
    x0 = cv.put_segs(0, 0, tabs, width) + 2 if tabs else 0
    done, total = sum(t["status"] == "completed" for t in tasks), len(tasks)
    starts = [k.get("started") for k in ((timing or {}).get("tasks") or {}).values()
              if isinstance(k, dict) and isinstance(k.get("started"), (int, float))]
    elapsed = fmt_dur(now - min(starts)) if starts else "—"
    right = f"{done}/{total} done   elapsed {elapsed}"
    room = width - cells(right) - 2 - x0
    def fit(room):  # the plan name gives way before the filter note does
        if not note:
            return truncate(name, room)
        return truncate(name, room - cells(note) - 3) + " · " + note if room - cells(note) - 3 >= 4 else truncate(note, room)

    if room >= 6 and (not note or room - cells(note) - 3 >= 4):
        cv.put(x0, 0, fit(room), ("bold",))
        cv.put(width - cells(right), 0, right, ("grey",))
    else:
        cv.put(x0, 0, fit(width - x0), ("bold",))
    filled = round(width * done / total) if total else 0
    cv.put(0, 1, "━" * filled, ("green",))
    cv.put(filled, 1, "─" * (width - filled), ("grey",))
    plan_done = _young(timing, "plan_done", now, PLAN_DONE_TTL)
    done_ev = _young(timing, "done", now, DONE_TTL)
    if plan_done:
        _confetti(cv, 2, width, total, frame)
    elif done_ev:
        line = f"✦ Task {done_ev.get('id')} done ✦"
        cv.put(max(0, (width - cells(line)) // 2), 2, line, ("amber", "bold"))
    elif total and done == total:
        line = "Plan done ✓"
        cv.put(max(0, (width - cells(line)) // 2), 2, line, ("green", "bold"))
    return done_ev


def _confetti(cv, y, width, total, frame):
    text = f" ✺ Plan done ✺ all {total} tasks completed ✺ "
    x0 = max(0, (width - cells(text)) // 2)
    for x in range(width):
        if x0 <= x < x0 + cells(text):
            continue
        if (x * 7 + frame * 3) % 4 == 0:
            k = (x * 5 + frame) % len(CONFETTI)
            cv.put(x, y, CONFETTI[k], (CONFETTI_STYLES[(x + frame) % len(CONFETTI_STYLES)],))
    cv.put(x0, y, text, ("green", "bold"))


# ---------------------------------------------------------------- graph layout

def _card_width(ncol, width):
    return min(CARD_MAX, (width - GUTTER * (ncol - 1)) // ncol) if ncol else CARD_MAX


def _plan_graph(tasks, width, avail):
    """First fit of `_plan_graph_h` with full (CARD_H) then compact (2-row) cards: (columns, collapsed, card
    width, card height) or None."""
    for card_h in (CARD_H, 2):
        plan = _plan_graph_h(tasks, width, avail, card_h)
        if plan is not None:
            return plan
    return None


def _plan_graph_h(tasks, width, avail, card_h):
    """Column layout: (columns to draw, collapsed tasks, card width, card height) or None when the graph cannot fit.

    All-completed columns collapse into one `● first–last done` row: lowest depth first until the remaining
    columns fit at CARD_MIN, then tallest first until the remaining rows fit `avail`. The collapsed columns
    leave the grid, so the summary row costs one line and the rest of the graph shifts left.
    """
    dep = depths(tasks)
    cols = [[] for _ in range(max(dep.values(), default=0) + 1)]
    for t in tasks:
        cols[dep[t["id"]]].append(t)
    live = [c for c in cols if c]
    collapsed = []

    def all_done(col):
        return all(t["status"] == "completed" for t in col)

    def need(col):
        return len(col) * (card_h + GAP) - GAP

    while live and _card_width(len(live), width) < CARD_MIN:
        cands = [col for col in live if all_done(col)]
        if not cands:
            return None
        collapsed.append(cands[0])  # lowest depth first
        live.remove(cands[0])
    while max((need(col) for col in live), default=0) + (1 if collapsed else 0) > avail:
        cands = [col for col in live if all_done(col)]
        if not cands:
            return None
        pick = max(cands, key=lambda col: (need(col), -live.index(col)))  # tallest first, ties leftmost
        collapsed.append(pick)
        live.remove(pick)
    gone = {t["id"] for col in collapsed for t in col}
    return live, [t for t in tasks if t["id"] in gone], _card_width(len(live), width), card_h


def _draw_card(cv, x, y, cw, t, timing, now, frame, accent, flash, tier_model=None, color=""):
    border = ("accent",) if accent else ("grey",)
    extra = ("inverse",) if flash else ()
    inner = cw - 2
    st = t["status"]
    # top: ╭─ ◐ 3 ─────╮
    cv.put(x, y, "╭─ ", border + extra)
    xx = cv.put(x + 3, y, _status_glyph(t, frame), (STATUS_STYLE.get(st, "grey"),) + extra)
    mark = "*" if accent and color == "none" else ""
    xx = cv.put(xx, y, " " + mark + t["id"] + " ", ("bold",) + extra)
    cv.put(xx, y, "─" * max(0, x + cw - 1 - xx), border + extra)
    cv.put(x + cw - 1, y, "╮", border + extra)
    # subject
    cv.put(x, y + 1, "│ ", border + extra)
    sub_style = ("grey",) if st == "completed" else ("dim",) if st == "blocked" else ()
    cv.put(x + 2, y + 1, truncate(t["subject"], inner - 2), sub_style + extra)
    cv.put(x + cw - 1, y + 1, "│", border + extra)
    # tier and owner
    cv.put(x, y + 2, "│ ", border + extra)
    segs = []
    badge = _badge(t, tier_model)
    if badge:
        segs.append(badge)
    owner = _owner_segs(t, frame)
    if segs and owner:
        segs.append(("  ", ()))
        if sum(cells(t) for t, _ in segs + owner) > inner - 2:
            segs = []  # the owner's state matters more than the badge
    segs += owner
    cv.put_segs(x + 2, y + 2, segs, inner - 2, extra)
    cv.put(x + cw - 1, y + 2, "│", border + extra)
    # bottom: ╰──── 12m ─╯
    dur = _since(timing, t, now)
    tail = f" {dur} ─╯" if dur else "╯"
    cv.put(x, y + 3, "╰" + "─" * (cw - 1 - cells(tail)), border + extra)
    cv.put(x + cw - cells(tail), y + 3, tail, border + extra)
    if dur:
        cv.put(x + cw - cells(tail) + 1, y + 3, dur, ("grey",) + extra)
    # pad the inner rows so an inverse card is a solid block
    for yy in (y + 1, y + 2):
        for xx in range(x + 1, x + cw - 1):
            if cv.ch[yy][xx] == " " and not cv.st[yy][xx]:
                cv.st[yy][xx] = extra


def _draw_compact(cv, x, y, cw, t, timing, now, frame, accent, flash, tier_model=None, color=""):
    """Two-row card: ╭─ ◐ 3 subject… ─╮ over ╰─ model · ✦ owner · 12m ─╯ (badge, owner, duration dropped in that order)."""
    border = ("accent",) if accent else ("grey",)
    extra = ("inverse",) if flash else ()
    st = t["status"]
    cv.put(x, y, "╭─ ", border + extra)
    xx = cv.put(x + 3, y, _status_glyph(t, frame), (STATUS_STYLE.get(st, "grey"),) + extra)
    mark = "*" if accent and color == "none" else ""
    xx = cv.put(xx, y, " " + mark + t["id"] + " ", ("bold",) + extra)
    sub_style = ("grey",) if st == "completed" else ("dim",) if st == "blocked" else ()
    xe = cv.put(xx, y, truncate(t["subject"], max(0, x + cw - 1 - xx - 2)), sub_style + extra)
    cv.put(xe, y, " " + "─" * max(0, x + cw - 1 - xe - 1), border + extra)
    cv.put(x + cw - 1, y, "╮", border + extra)
    groups = []
    badge = _badge(t, tier_model)
    if badge:
        groups.append([badge])
    owner = _owner_segs(t, frame)
    if owner:
        groups.append(owner)
    dur = _since(timing, t, now)
    if dur:
        groups.append([(dur, ("grey",))])
    room = cw - 6

    def join(gs):
        segs = []
        for g in gs:
            if segs:
                segs.append((" · ", ("grey",)))
            segs.extend(g)
        return segs
    segs = join(groups)
    while groups and sum(cells(s) for s, _ in segs) > room and len(groups) > 1:
        groups.pop(0)  # badge first, then owner; the duration goes last
        segs = join(groups)
    cv.put(x, y + 1, "╰─ " if segs else "╰", border + extra)
    xe = cv.put_segs(x + 3, y + 1, segs, max(0, room), extra) if segs else x + 1
    cv.put(xe, y + 1, (" " if segs else "") + "─" * max(0, x + cw - 1 - xe - (1 if segs else 0)), border + extra)
    cv.put(x + cw - 1, y + 1, "╯", border + extra)


_L, _R, _U, _D = 1, 2, 4, 8
_LINE = {3: "─", 12: "│", 10: "╭", 9: "╮", 6: "╰", 5: "╯", 11: "┬", 7: "┴", 14: "├", 13: "┤", 15: "┼",
         1: "─", 2: "─", 4: "│", 8: "│"}


def _segment(bits, a, b):
    (x1, y1), (x2, y2) = a, b
    if y1 == y2:
        lo, hi = sorted((x1, x2))
        for x in range(lo, hi + 1):
            v = (0 if x == lo else _L) | (0 if x == hi else _R)
            bits[(x, y1)] = bits.get((x, y1), 0) | v
    else:
        lo, hi = sorted((y1, y2))
        for y in range(lo, hi + 1):
            v = (0 if y == lo else _U) | (0 if y == hi else _D)
            bits[(x1, y)] = bits.get((x1, y), 0) | v


def _draw_edges(cv, cols, cw, pos, card_h=CARD_H):
    """Connectors blocker → dependent through the gutters; spanning edges travel along a gap row.

    Each distinct blocker feeding a gutter gets its own vertical lane (xs+1, xs+2, ...; the last lane is shared
    by the rest), and every edge ends in ▸ just left of its dependent."""
    # full cards: edges leave on the subject row (+1) and enter on the badge row (+2), so one blocker's exit never
    # shares a row with another's entry; compact cards use the top row (+0) for both
    off_out, off_in = (1, 2) if card_h == CARD_H else (0, 0)
    edges = []  # (blocker, (a, ra), (c, rb), dependent)
    users = {}  # gutter -> blockers using it vertically
    for c, col in enumerate(cols):
        for t in col:
            for b in t.get("blockedBy") or []:
                if b not in pos or pos[b][0] >= c:
                    continue
                a = pos[b][0]
                edges.append((b, pos[b], pos[t["id"]], c))
                for g in (a, c - 1) if c > a + 1 else (a,):
                    users.setdefault(g, set()).add(b)
    lane = {}
    for g, bs in users.items():
        for k, b in enumerate(sorted(bs, key=lambda b: pos[b])):
            lane[(g, b)] = g * (cw + GUTTER) + cw + min(k, GUTTER - 2)
    bits, arrows = {}, set()
    for b, (a, ra), (_, rb), c in edges:
        xs, ys = a * (cw + GUTTER) + cw - 1, ra * (card_h + GAP) + off_out
        xd, yd = c * (cw + GUTTER), rb * (card_h + GAP) + off_in
        bus_a, bus_b = lane[(a, b)], lane.get((c - 1, b))
        if c == a + 1:
            pts = [(xs, ys), (bus_a, ys), (bus_a, yd), (xd - 1, yd)]
        else:
            top = rb * (card_h + GAP)
            g = top - 1 if top > 0 else top + card_h
            pts = [(xs, ys), (bus_a, ys), (bus_a, g), (bus_b, g), (bus_b, yd), (xd - 1, yd)]
        for p, q in zip(pts, pts[1:]):
            _segment(bits, p, q)
        arrows.add((xd - 1, yd))
    for (x, y), v in bits.items():
        cur = cv.get(x, y)
        if cur is None:
            continue
        if cur == " ":
            cv.put(x, y, _LINE[v], ("grey",))
        elif cur == "│" and v & _R and not v & _L:
            cv.ch[y][x] = "├"
        elif cur == "│" and v & _L and not v & _R:
            cv.ch[y][x] = "┤"
    for x, y in arrows:
        if cv.get(x, y) is not None:
            cv.put(x, y, "▸", ("grey",))


def _graph_lines(tasks, timing, width, avail, now, frame, color, flash_ids, tier_model=None, crit=None, sel=None):
    plan = _plan_graph(tasks, width, avail)
    if plan is None:
        return None
    cols, collapsed, cw, card_h = plan
    head = []
    if collapsed:
        top = Canvas(width, 1)
        top.put(0, 0, truncate(_summary(collapsed), width), ("green",))
        head = top.lines(color)
        avail -= 1
    rows = max((len(col) * (card_h + GAP) - GAP for col in cols), default=0)
    pos = {t["id"]: (c, r) for c, col in enumerate(cols) for r, t in enumerate(col)}
    spans_top = any(pos[b][0] < c - 1 for c, col in enumerate(cols)
                    for t in col[:1] for b in t.get("blockedBy") or [] if b in pos)
    if spans_top and rows + 1 <= avail:
        rows += 1
    cv = Canvas(width, rows)
    crit = set(critical_path(tasks)) if crit is None else crit
    for c, col in enumerate(cols):
        x = c * (cw + GUTTER)
        for r, t in enumerate(col):
            draw = _draw_card if card_h == CARD_H else _draw_compact
            draw(cv, x, r * (card_h + GAP), cw, t, timing, now, frame, t["id"] in crit, t["id"] in flash_ids,
                       tier_model, color)
    _draw_edges(cv, cols, cw, pos, card_h)
    if sel in pos:  # heavy corners on the cursor's card, after the edges so nothing overwrites them
        c, r = pos[sel]
        x0, y0 = c * (cw + GUTTER), r * (card_h + GAP)
        for (cx, cy), ch in (((x0, y0), "┏"), ((x0 + cw - 1, y0), "┓"),
                             ((x0, y0 + card_h - 1), "┗"), ((x0 + cw - 1, y0 + card_h - 1), "┛")):
            old = cv.st[cy][cx] if 0 <= cy < cv.h and 0 <= cx < cv.w else ()
            cv.put(cx, cy, ch, tuple(old) + (("bold",) if "bold" not in old else ()))
    return head + cv.lines(color)


# ---------------------------------------------------------------- list layout

def _list_line(cv, y, width, t, timing, now, frame, flash, tier_model=None, mark=False, sel=False, sel_mark=False):
    extra = ("inverse",) if flash or sel else ()
    st = t["status"]
    head = [(_status_glyph(t, frame), (STATUS_STYLE.get(st, "grey"),)), (" " + (">" if sel_mark else "") + ("*" if mark else "") + t["id"] + "  ", ("bold",))]
    # tail pieces in display order; `drop` is the order they go when the line is too narrow
    parts = {}
    badge = _badge(t, tier_model)
    if badge:
        parts["tier"] = [badge]
    owner = _owner_segs(t, frame)
    if owner:
        parts["owner"] = owner
    dur = _since(timing, t, now)
    if dur:
        parts["time"] = [(dur, ("grey",))]
    if t.get("blockedBy"):
        parts["hint"] = [("⇠ " + ",".join(t["blockedBy"]), ("dim",) if st == "blocked" else ("grey",))]
    hw = sum(cells(s) for s, _ in head)

    def tail_of():
        segs = []
        for k in ("tier", "owner", "time", "hint"):
            if k in parts:
                segs.append(("  ", ()))
                segs.extend(parts[k])
        return segs

    tail = tail_of()
    for k in ("tier", "time", "owner", "hint"):
        if width - hw - sum(cells(s) for s, _ in tail) >= 8:
            break
        parts.pop(k, None)
        tail = tail_of()
    tw = sum(cells(s) for s, _ in tail)
    room = width - hw - tw
    sub_style = ("grey",) if st == "completed" else ("dim",) if st == "blocked" else ()
    x = cv.put_segs(0, y, head, width, extra)
    cv.put(x, y, truncate(t["subject"], room), sub_style + extra)
    cv.put_segs(width - tw, y, tail, tw, extra)  # right-aligned, so the hints line up at the edge


def _list_lines(tasks, timing, width, avail, now, frame, color, flash_ids, tier_model=None, crit=None,
                sel=None, summarize=True):
    rows = list(tasks)
    summary = None
    if summarize and len(rows) > avail:
        done = [t for t in tasks if t["status"] == "completed"]
        if done:
            summary = _summary(done)
            rows = [t for t in tasks if t["status"] != "completed"]
    n = min(avail, len(rows) + (1 if summary else 0))
    cv = Canvas(width, max(0, n))
    y = 0
    if summary and y < n:
        cv.put(0, y, truncate(summary, width), ("green",))
        y += 1
    crit = set(critical_path(tasks)) if crit is None else crit
    room = n - y
    show, first = rows, 0
    if len(rows) > room:
        cap = max(0, room - 1)  # the last line is `+N more` while rows follow
        if sel is None:  # no cursor: the base's top-anchored list
            show = rows[:cap]
        else:
            at = next((i for i, t in enumerate(rows) if t["id"] == sel), 0)
            first = 0 if at < cap else at - cap + 1
            if len(rows) - first <= room:  # the tail fits: no `+N more`, show it all
                first = max(0, len(rows) - room)
                show = rows[first:]
            else:
                show = rows[first:first + cap]
    for t in show:
        _list_line(cv, y, width, t, timing, now, frame, t["id"] in flash_ids, tier_model,
                   color == "none" and t["id"] in crit, t["id"] == sel, color == "none" and t["id"] == sel)
        y += 1
    if first + len(show) < len(rows) and y < n:
        cv.put(0, y, truncate(f"+{len(rows) - first - len(show)} more", width), ("grey",))
    return cv.lines(color)


# ---------------------------------------------------------------- idle

def _idle(view, width, height, color, session):
    cv = Canvas(width, max(1, min(height, max(6, height))))
    cv.put(0, 0, truncate(view.get("name") or "Tasks", width), ("bold",))
    y = max(2, height // 2 - 1)
    cv.put(max(0, (width - cells(IDLE_LINE)) // 2), y, truncate(IDLE_LINE, width), ())
    sub = f"watching session {session}" if session else "waiting for a session"
    cv.put(max(0, (width - cells(sub)) // 2), y + 1, truncate(sub, width), ("grey",))
    return _trim(cv.lines(color), height)


def _trim(lines, height):
    while lines and strip(lines[-1]) == "":
        lines.pop()
    return lines[:height]


# ---------------------------------------------------------------- entry point

def _plan_lines(view, tasks, timing, width, height, now, frame, color, tier_model, tabs=None):
    cv = Canvas(width, HEADER_ROWS)
    _header(cv, view, tasks, timing, width, now, frame, tabs)
    flash_ids = _young_ids(timing, now)
    crit = set(critical_path(tasks))
    avail = max(0, height - HEADER_ROWS)
    body = None
    if width >= GRAPH_MIN_WIDTH:
        body = _graph_lines(tasks, timing, width, avail, now, frame, color, flash_ids, tier_model, crit)
    if body is None:
        body = _list_lines(tasks, timing, width, avail, now, frame, color, flash_ids, tier_model, crit)
    return cv.lines(color) + body


def render(view, timing, width, height, now, frame, color, session="", tier_model=None, ui=None, ctx=None):
    width, height = max(1, int(width)), max(1, int(height))
    if ui is not None:
        return "\n".join(_render_ui(view or {}, timing, width, height, now, frame, color, session, tier_model,
                                    ui, ctx or {}))
    tasks = list((view or {}).get("tasks") or [])
    if not tasks:
        return "\n".join(_idle(view or {}, width, height, color, session))
    return "\n".join(_trim(_plan_lines(view, tasks, timing, width, height, now, frame, color, tier_model), height))


# ---------------------------------------------------------------- ui screens

HELP = "Tab/1 2 3 view · j/k move · Enter open/fold · f filter · c fold done · ? help · q queue"
FILTER_NOTE = {"hide_done": "filter: hide done", "active": "filter: active"}


def _tabs(active):
    segs = []
    for i, v in enumerate(taskwin_ui.VIEWS, 1):
        if segs:
            segs.append((" ", ()))
        segs.append((f"[{i} {v}]", ("bold",)) if v == active else (f"{i} {v}", ("grey",)))
    return segs


def _scroll(lines, at, avail):
    """The `avail` lines of `lines` that keep line `at` visible (top-anchored until it would fall off)."""
    if avail <= 0:
        return []
    start = 0 if at < avail else min(at - avail + 1, max(0, len(lines) - avail))
    return lines[start:start + avail]


def _render_ui(view, timing, width, height, now, frame, color, session, tier_model, ui, ctx):
    tasks = list(view.get("tasks") or [])
    ui = taskwin_ui.normalize(ui, tasks)
    model = taskwin_views.model(tasks, ui, ctx.get("history") or [])
    ui = taskwin_ui.clamp(ui, model)
    body_h = height - 1 if ui["help"] and height > 1 else height
    v = ui["view"]
    if v == "queue":
        lines = _queue_screen(tasks, timing, width, body_h, now, frame, color, ui, ctx)
    elif v == "plan":
        lines = _plan_screen(view, tasks, timing, width, body_h, now, frame, color, session, tier_model, ui, model)
    else:
        lines = _history_screen(tasks, timing, width, body_h, now, frame, color, ui, ctx)
    lines = _trim(lines, body_h)
    if body_h < height:
        lines += [""] * (body_h - len(lines)) + [truncate(HELP, width)]
    return lines


def _plan_screen(view, tasks, timing, width, height, now, frame, color, session, tier_model, ui, model):
    plan = taskwin_views.split(tasks)[1]
    tabs = _tabs("plan")
    if not plan:  # today's idle screen, line 0 replaced by the tabs and the name
        lines = _idle(view, width, height, color, session)
        top = Canvas(width, 1)
        x = top.put_segs(0, 0, tabs, width) + 2
        top.put(x, 0, truncate(view.get("name") or "Tasks", max(0, width - x)), ("bold",))
        return [top.lines(color)[0]] + lines[1:]
    ndone, shown = taskwin_views.plan_tasks(tasks, ui)
    rows = model["rows"]["plan"]
    sel = rows[ui["cursor"]["plan"]] if rows else None
    note = FILTER_NOTE.get(ui["filter"], "")
    cv = Canvas(width, HEADER_ROWS)
    _header(cv, view, plan, timing, width, now, frame, tabs, note=note)
    avail = max(0, height - HEADER_ROWS)
    head = []
    if ndone:
        on = sel == taskwin_views.DONE_KEY
        text = f"{'> ' if on and color == 'none' else ''}✓ {ndone} done"

        def draw(c):
            c.put(0, 0, truncate(text, width), ("green",))
            if on:
                c.invert_row(0)
        head = [_line(width, color, draw)]
        avail -= 1
    if not shown:
        body = [] if ndone else [_line(width, color, lambda c: c.put(0, 0, f"no tasks match {note}", ("grey",)))]
    else:
        flash_ids = _young_ids(timing, now)
        crit = set(critical_path(shown))
        sid = sel[2:] if sel and sel != taskwin_views.DONE_KEY else None
        body = None
        if width >= GRAPH_MIN_WIDTH:
            body = _graph_lines(shown, timing, width, avail, now, frame, color, flash_ids, tier_model, crit, sid)
        if body is None:
            body = _list_lines(shown, timing, width, avail, now, frame, color, flash_ids, tier_model, crit,
                               sid, False)
    return cv.lines(color) + head + body


def _history_row(e, width, color, cursor):
    n = len(e.get("tasks") or [])
    outcome = str(e.get("outcome") or "") or "—"
    left = e["name"] + (f" · {n} task{'' if n == 1 else 's'}" if n else "") + " · "

    def draw(cv):
        cv.put(0, 0, "▸ " if cursor else "  ", ())
        end = cv.put(2, 0, truncate(left, max(0, width - 2)), ())
        cv.put(end, 0, truncate(outcome, max(0, width - end)), ("red",) if outcome.startswith("failed") else ())
        if cursor:
            cv.invert_row(0)
    return _line(width, color, draw)


def _history_children(e, width, color):
    out = []
    for t in e.get("tasks") or []:
        parts = [f"✓ #{t.get('id', '')} {t.get('subject', '')}"] + [t[k] for k in ("owner", "tier") if t.get(k)]
        parts.append(taskwin_hist.hm(t["at"]))
        out.append(" · ".join(parts))
    if not out:
        out = [e.get("ledger") or e.get("spec") or ""]
    return [_line(width, color, lambda cv, s=s: cv.put(4, 0, truncate(s, max(0, width - 4)), ("grey",)))
            for s in out if s]


def _history_screen(tasks, timing, width, height, now, frame, color, ui, ctx):
    cv = Canvas(width, HEADER_ROWS)
    _header(cv, {}, tasks, timing, width, now, frame, _tabs("history"), "History")
    entries = ctx.get("history") or []
    body, at, day = [], 0, None
    if not entries:
        body = [_line(width, color, lambda c: c.put(0, 0, "no history yet", ("grey",)))]
    cursor = ui["cursor"]["history"]
    for i, e in enumerate(entries):
        if e["day"] != day:
            day = e["day"]
            body.append(_line(width, color, lambda c, d=day: c.put(0, 0, d, ("bold",))))
        if i == cursor:
            at = len(body)
        body.append(_history_row(e, width, color, i == cursor))
        if not taskwin_ui.is_collapsed(ui, "h:" + e["key"]):
            body += _history_children(e, width, color)
    return cv.lines(color) + _scroll(body, at, height - HEADER_ROWS)


def _line(width, color, draw):
    cv = Canvas(width, 1)
    draw(cv)
    return cv.lines(color)[0]


def _stale_min(stale, spec):
    """The minutes `spec` has been awaiting the user, or None. An entry and a queue item match when their names are equal,
    or when one of them names no `#part` and the file is the same."""
    base = spec.split("#")[0]
    for key, mins in stale.items():
        if spec and (key == spec or key == base or key.split("#")[0] == spec):
            return mins
    return None


def _queue_row(t, timing, width, color, ctx, cursor, frame):
    k = ((timing or {}).get("tasks") or {}).get(t["id"]) or {}
    started, done = k.get("started"), k.get("done")
    if not isinstance(started, (int, float)):
        times = "—"
    else:
        times = f"{taskwin_hist.hm(started)} → " + (taskwin_hist.hm(done) if isinstance(done, (int, float)) else "…")
    outcome = str(t.get("outcome") or "")
    right = [(times, ("grey",))]
    if outcome:
        right += [("  ", ()), (outcome, ("red",) if outcome.startswith("failed") else ())]
    stale = _stale_min(ctx.get("stale") or {}, taskwin_state.spec_of(t["subject"]))
    if stale is not None:  # first, so that a narrow window cuts the rest and not this
        right = [(f"awaiting you {stale} min", ("red",)), ("  ", ())] + right
    glyph = _status_glyph(t, frame)
    label = taskwin_views.queue_label(t["subject"], ctx.get("titles") or {})
    x = 2 + cells(glyph) + 1
    room = max(min(cells(label), 12), width - x - sum(cells(s) for s, _ in right) - 2)
    label = truncate(label, room)

    def draw(cv):
        cv.put(0, 0, "▸ " if cursor else "  ", ())
        cv.put(2, 0, glyph, (STATUS_STYLE.get(t["status"], "grey"),))
        style = ("bold",) if t["status"] == "in_progress" else ()
        end = cv.put(x, 0, label, style + (("red",) if stale is not None else ()))
        cv.put_segs(end + 2, 0, right, max(0, width - end - 2))
        if cursor:
            cv.invert_row(0)
    return _line(width, color, draw)


def _queue_detail(tasks, timing, width, color, now):
    """The summary line and one line per running task of the plan, under the running queue item."""
    plan = taskwin_views.split(tasks)[1]
    if not plan:
        return []
    running = [t for t in plan if t["status"] == "in_progress"]
    blocked = sum(t["status"] == "blocked" for t in plan)
    done = sum(t["status"] == "completed" for t in plan)
    out = [f"{done}/{len(plan)} · {len(running)} running · {blocked} blocked"]
    for t in running:
        started = (((timing or {}).get("tasks") or {}).get(t["id"]) or {}).get("started")
        parts = [f"#{t['id']} {t['subject']}"]
        if t.get("owner"):
            parts.append(t["owner"])
        if isinstance(started, (int, float)):
            parts.append(fmt_dur(now - started))
        out.append(" · ".join(parts))
    return [_line(width, color, lambda cv, s=s: cv.put(4, 0, truncate(s, width - 4), ("grey",))) for s in out]


def _queue_screen(tasks, timing, width, height, now, frame, color, ui, ctx):
    queue = taskwin_views.split(tasks)[0]
    report = ctx.get("report")
    cv = Canvas(width, HEADER_ROWS)
    _header(cv, {}, queue, timing, width, now, frame, _tabs("queue"), "Queue" + (f" · {report}" if report else ""))
    body, at = [], 0
    if not queue:
        body = [_line(width, color, lambda c: c.put(0, 0, "no queue", ("grey",))),
                _line(width, color, lambda c: c.put(0, 0, "2: plan", ("grey",)))]
    cursor = ui["cursor"]["queue"]
    for i, t in enumerate(queue):
        if i == cursor:
            at = len(body)
        body.append(_queue_row(t, timing, width, color, ctx, i == cursor, frame))
        if t["status"] == "in_progress" and not taskwin_ui.is_collapsed(ui, "q:" + t["id"]):
            body += _queue_detail(tasks, timing, width, color, now)
    return cv.lines(color) + _scroll(body, at, height - HEADER_ROWS)


# ---------------------------------------------------------------- watch loop and CLI

HIDE, SHOW, HOME_, EOL, EOS = "\x1b[?25l", "\x1b[?25h", "\x1b[H", "\x1b[K", "\x1b[J"


def _fetch(session, root, home):
    """One tick's data: (view, lead id, project key)."""
    import paneclass
    import planview
    import tc_env
    tmux = paneclass.tmux_runner()
    view = planview.view(session, root, home, tc_env.state_dir(), tmux)
    return view, planview.lead_session(session, home, tmux), planview.project_of(session, tmux)


def _read_stale(project):
    """{spec: minutes} from the engine's <project>.stale.json (queue-fixes D14); {} for a missing or bad file."""
    if not project:
        return {}
    import engine_lines
    try:
        data = json.loads((engine_lines.engine_dir() / f"{project}.stale.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    if not isinstance(data, dict):
        return {}
    return {spec: e["min"] for spec, e in data.items() if isinstance(e, dict) and type(e.get("min")) is int}


def _ctx(root, view, ui, journal, project=None):
    queue, _ = taskwin_views.split(view.get("tasks") or [])
    titles = {}
    for t in queue:
        spec = taskwin_state.spec_of(t["subject"])
        title = taskwin_hist.spec_title(root, spec)
        if title:
            titles[spec] = title
    return {"titles": titles, "report": taskwin_hist.queue_report(root, queue), "stale": _read_stale(project),
            "history": taskwin_hist.entries(root, journal) if ui["view"] == "history" else []}


def _draw(text, err=""):
    lines = text.split("\n") if text else []
    if err:
        lines.append("\x1b[31m" + err + "\x1b[0m")
    sys.stdout.write(HOME_ + "".join(ln + EOL + "\n" for ln in lines[:-1]) + (lines[-1] + EOL if lines else "") + EOS)
    sys.stdout.flush()


def watch(session, root, home, interval=1.0, frames=None, stdin=None):
    import select
    import termios
    import tty
    import tc_env
    stdin = sys.stdin if stdin is None else stdin
    try:
        tty_fd = stdin.fileno() if stdin.isatty() else None
    except (AttributeError, ValueError, OSError):
        tty_fd = None
    read_fd, saved = tty_fd, None
    view, tasks, ctx, ui, journal = {}, [], {"titles": {}, "report": "", "history": []}, None, None
    spath = taskwin_state.path_for(tc_env.state_dir(), session)
    st = taskwin_state.load(spath)
    last, n, tick = "", 0, 0
    tm, tm_for = None, object()
    old = {s: signal.signal(s, lambda *_: sys.exit(0)) for s in (signal.SIGTERM, signal.SIGHUP)} \
        if _main_thread() else {}
    sys.stdout.write(HIDE)
    sys.stdout.flush()
    try:
        if tty_fd is not None:
            try:
                saved = termios.tcgetattr(tty_fd)
                # TCSANOW: TCSAFLUSH would drop a key already pending, and DRAIN/FLUSH block on a pty nobody drains
                tty.setcbreak(tty_fd, termios.TCSANOW)
            except (termios.error, OSError):  # no usable terminal: behave as without a TTY
                if saved is not None:
                    termios.tcsetattr(tty_fd, termios.TCSANOW, saved)
                    saved = None
                read_fd = None
        while frames is None or n < frames:
            n += 1
            try:
                view, lead, project = _fetch(session, root, home)
                tasks = view.get("tasks") or []
                journal = taskwin_state.journal_path(tc_env.state_dir(), project)
                if view.get("name") != tm_for:
                    tm, tm_for = load_tier_model(root), view.get("name")
                now = time.time()
                before = json.dumps(st, sort_keys=True)
                taskwin_state.update(st, lead, tasks, now, journal=journal, plan=view.get("name") or "")
                ui = taskwin_ui.normalize(st.get("ui"), tasks)
                if tasks or "ui" in st:
                    st["ui"] = ui
                if json.dumps(st, sort_keys=True) != before:
                    taskwin_state.save(spath, st)
                ctx = _ctx(root, view, ui, journal, project)
                cols, rows = shutil.get_terminal_size()
                last = render(view, st, cols, rows - 1 if rows > 1 else rows, now, tick, color_mode(os.environ),
                              session, tm, ui=ui, ctx=ctx)
                tick += 1
                _draw(last)
            except Exception as e:  # one bad tick must not kill the window
                _draw(last, "taskwin: " + (str(e).splitlines() or [type(e).__name__])[0][:200])
            if frames is not None and n >= frames:
                break
            if read_fd is None:
                time.sleep(interval)
                continue
            try:
                if not select.select([read_fd], [], [], interval)[0]:
                    continue
                data = os.read(read_fd, 64)
                if not data:  # EOF: stop reading, keep the terminal mode to restore
                    read_fd = None
                    continue
                ui = ui or taskwin_ui.normalize(st.get("ui"), tasks)
                for k in taskwin_ui.decode(data.decode("utf-8", "replace")):
                    new = taskwin_ui.handle_key(ui, k, taskwin_views.model(tasks, ui, ctx.get("history") or []))
                    if new["view"] != ui["view"]:
                        ctx = _ctx(root, view, new, journal)  # history rows for the next key
                    ui = new
                st["ui"] = ui
                taskwin_state.save(spath, st)
            except OSError as e:  # select/read failed: stop reading keys, sleep from now on
                read_fd = None
                _draw(last, "taskwin: " + str(e)[:200])
            except Exception as e:  # a key that breaks the handler is dropped, the window lives on
                _draw(last, "taskwin: " + (str(e).splitlines() or [type(e).__name__])[0][:200])
    except KeyboardInterrupt:
        pass
    finally:
        if saved is not None:
            termios.tcsetattr(tty_fd, termios.TCSANOW, saved)
        sys.stdout.write(SHOW)
        sys.stdout.flush()
        for s, h in old.items():
            signal.signal(s, h)


def _main_thread():
    import threading
    return threading.current_thread() is threading.main_thread()


def main(argv=None):
    ap = argparse.ArgumentParser(prog="taskwin")
    sub = ap.add_subparsers(dest="cmd")
    for name in ("watch", "render"):
        sp = sub.add_parser(name)
        sp.add_argument("--session", required=True)
        sp.add_argument("--root", default=".")
        sp.add_argument("--home", default=os.path.expanduser("~/.claude"))
        if name == "watch":
            sp.add_argument("--interval", type=float, default=1.0)
        else:
            sp.add_argument("--width", type=int, default=0)
            sp.add_argument("--height", type=int, default=0)
    a = ap.parse_args(argv)
    if a.cmd is None:  # test_taskwin.ImportTest runs the bare script and expects a quiet exit 0
        ap.print_usage(sys.stderr)
        return 0
    if a.cmd == "watch":
        watch(a.session, a.root, a.home, a.interval)
        return 0
    view, lead, _ = _fetch(a.session, a.root, a.home)
    cols, rows = shutil.get_terminal_size()
    print(render(view, {}, a.width or cols, a.height or rows, time.time(), 0, color_mode(os.environ), a.session,
                 load_tier_model(a.root)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
