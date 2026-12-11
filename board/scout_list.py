"""scout_list: /sources in Discord (spec docs/superpowers/specs/2026-12-04-discord-noise-and-scout-sources-design.md, goal 2).

The bridge turns /sources into a `sources` event (iid, message_id of its public reply) and a button click into a `click`
event; discord_controls hands both here for an allowlisted user. list_event answers the interaction with page 0 (an
ireply op); click handles `ab:scout:src-pg:<page>` (show that page) and `ab:scout:src-rm:<page>:<name>` (remove_source,
then that page with the removed row in place, marked removed, and the CLI command that re-adds it), both as an `edit` op keyed
scout-src:<message id> (the bridge noted the reply under that key). Test: tests/test_scout_list.py."""
import re
import shlex

import discord_feed
import scout_sources
import tc_env

PAGE = 5              # sources per page: one row of at most 5 Remove buttons, a second row for Prev / Next
URL_SHOWN = 120
_CID = re.compile(r"^ab:scout:src-(pg|rm):(\d{1,3})(?::([a-z0-9][a-z0-9._-]{0,39}))?$")


def is_list_click(cid):
    return bool(_CID.match(str(cid or "")))


def _line(n, s):
    return f"{n}. {s['name']} · {s['kind']} · {str(s['url'])[:URL_SHOWN]} · {str(s.get('added') or '')[:10]}"


def _re_add(s):
    """The CLI command that restores a removed row. /source cannot: it guesses the kind from the URL and takes no prefix."""
    argv = ["tmux-ctl", "scout", "source", "add", s["name"], "--kind", s["kind"], "--url", str(s["url"])]
    if s.get("prefix"):
        argv += ["--prefix", s["prefix"]]
    return shlex.join(argv)


def render(sources, page, removed=None):
    """(text, rows) for one page of the list. removed: (index, row) of a source just removed, shown at that index as
    `removed` with the command that re-adds it, and no button. page is clamped to the pages there are."""
    items = [dict(s) for s in sources]
    if removed is not None:
        at, row = removed
        items.insert(min(max(at, 0), len(items)), dict(row, _removed=True))
    if not items:
        return scout_sources._say(["no sources followed"], "add one with /source <url>"), []
    pages = (len(items) + PAGE - 1) // PAGE
    page = min(max(page, 0), pages - 1)
    lines, buttons = [], []
    for n, s in enumerate(items[page * PAGE:(page + 1) * PAGE], page * PAGE + 1):
        if s.get("_removed"):
            lines.append(f"{n}. {s['name']} · removed · re-add: {_re_add(s)}")
        else:
            lines.append(_line(n, s))
            buttons.append({"label": f"Remove {s['name']}"[:80], "style": 4, "custom_id": f"ab:scout:src-rm:{page}:{s['name']}"})
    rows = [buttons] if buttons else []
    nav = ([{"label": "Prev", "style": 2, "custom_id": f"ab:scout:src-pg:{page - 1}"}] if page > 0 else []) + \
          ([{"label": "Next", "style": 2, "custom_id": f"ab:scout:src-pg:{page + 1}"}] if page < pages - 1 else [])
    if nav:
        rows.append(nav)
    n = len(sources)
    return scout_sources._say(lines, f"page {page + 1}/{pages} · {n} source{'s' if n != 1 else ''}"), rows


def _sources():
    return scout_sources.load(create=False)["sources"]


def list_event(ev):
    """A `sources` event of an allowlisted user -> the audit result. Answers the interaction with page 1."""
    iid = str(ev.get("iid") or "")
    if not iid:
        return "ignored"
    text, rows = render(_sources(), 0)
    op = {"op": "ireply", "iid": iid, "content": text}
    if rows:
        op["components"] = rows
    discord_feed.outbox_write(tc_env.discord_dir(scout_sources.PROJECT), op)
    return "listed"


def click(cid, message_id):
    """A list button of an allowlisted user -> (audit target, result). Raises scout_sources.Busy while the daily poll
    holds the sources lock (nothing removed yet: the event is tried again)."""
    m = _CID.match(str(cid or ""))
    mid = str(message_id or "")
    if not m or not mid.isdigit():
        return str(cid), "ignored"
    act, page, name = m.group(1), int(m.group(2)), m.group(3)
    removed, result, target = None, "page", f"page {page + 1}"
    if act == "rm":
        if not name:
            return str(cid), "ignored"
        target = name
        try:
            removed, result = scout_sources.remove_source(name, wait=scout_sources.LOCK_WAIT), "removed"
        except scout_sources.Refusal:
            result = "gone"   # removed already (a second click, the CLI): show the list as it is
    text, rows = render(_sources(), page, removed)
    discord_feed.outbox_write(tc_env.discord_dir(scout_sources.PROJECT), {"op": "edit", "key": f"scout-src:{mid}", "text": text, "rows": rows})
    return target, result
