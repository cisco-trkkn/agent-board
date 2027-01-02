"""discord_controls: the board side of the discord buttons and reactions.

step(project, record, now, run, add_line) consumes the bridge's react/click/reply/slash/source events from <dir>/events (dialog taps and
replies go to discord_dialogs, which presses through `tmux-ctl dialog`; a leftover `perm` event is audited `unknown`; /new-project's np_token,
np_result and `ab:np:` events count only on the agent-board bot; a scout source request and
the check mark on its prompt go to scout_sources) and saves <dir>/controls-state.json under flock. `run(argv) -> str` raises
RuntimeError(output) on a non-zero exit (server.run_script); `add_line(sess, text)` is COMMENTS.add_line. Test: tests/test_discord_controls.py."""
import fcntl
import json
import os
import shutil
import sys
import time
from datetime import datetime
from pathlib import Path

import analytics_post
import discord_commands
import discord_dialogs
import discord_feed
import discord_ideas
import discord_shape
import discover_post
import dream_discord
import improve_discord
import newproject
import scout_list
import scout_post
import scout_sources
import tc_env

BIN = Path(__file__).resolve().parent.parent / "bin"
EMOJI_LINES = {
    "✅": '[Discord] ✅ yes to your message "{}"',
    "❌": '[Discord] ❌ no to your message "{}"',
    "🛑": "[Discord] 🛑 pause the queue",
    "▶": "[Discord] ▶️ resume the queue",
    "⏭": "[Discord] ⏭️ skip the running spec",
}


class NoLead(RuntimeError):
    """A Discord click or reaction needs the lead and none runs (engine desk on): its line is refused, never held."""

    def __init__(self):
        super().__init__("no lead is running")


IDEAS_NO_LEAD = "no lead is running, so /ideas was not sent; start one with `/lead restart`, then run /ideas again"
IDEAS_FAILED = "/ideas was not sent: the board could not pass it to the lead; run it again, or ask the lead in this channel"


def refuse(project, line, held=False):
    """The reply for a line that is not passed on. An /ideas line is the board's own text: it is not quoted, and its request
    is closed. `held`: the line had waited for a lead that is gone, after its event was audited, so /ideas gets its row here."""
    rid = discord_ideas.request_of(line)
    if rid is None:
        say(project, f"no lead is running; not passed on: {line}")
        return
    say(project, IDEAS_NO_LEAD)
    try:
        discord_ideas.close(rid)
        if held:
            discord_feed.audit_append(tc_env.discord_dir(project), "", "ideas", f"ideas:{project}", "no lead running")
    except Exception as e:  # noqa: BLE001
        print(f"discord_controls: /ideas request not closed ({project}): {type(e).__name__}", file=sys.stderr, flush=True)


def say(project, text):
    """One line in the project's home channel. A failed post is logged, never raised."""
    try:
        d = tc_env.discord_dir(project)
        r = discord_shape.fit(text, "info")
        op = {"op": "post", "tier": "progress", "mention_user": False, "text": r["body"]}
        if r["files"]:
            tmp = Path(d) / "tmp"
            tmp.mkdir(parents=True, exist_ok=True)
            op["files"] = []
            for f in r["files"]:
                fp = tmp / f"{int(time.time() * 1000)}-{os.getpid()}-{f['name']}"
                fp.write_text(f["text"], encoding="utf-8")
                op["files"].append(str(fp))
            op["delete_files"] = True
        discord_feed.outbox_write(d, op)
    except Exception as e:  # noqa: BLE001
        print(f"discord_controls: refusal post failed ({project}): {type(e).__name__}: {e}", file=sys.stderr, flush=True)


def _load(p):
    try:
        v = json.loads(Path(p).read_text(encoding="utf-8"))
        return v if isinstance(v, dict) else {}
    except (OSError, ValueError):
        return {}


def _allow(d):
    a = _load(d / "access.json").get("allowFrom")
    return {str(x) for x in a} if isinstance(a, list) else set()


def _scout(project, ev, allow, add_line):
    """(audit action, target, result) for an `ab:scout:` click or reply (checked before the dialog consumer, which takes every reply), else None."""
    user, kind = str(ev.get("user") or ""), str(ev.get("type") or "")
    cid, key = str(ev.get("custom_id") or ""), str(ev.get("key") or "")
    if kind == "click" and cid.startswith("ab:scout:") and not scout_list.is_list_click(cid):   # /sources buttons: _scout_source
        return "click", cid, scout_post.click(user, cid, time.time(), add_line=lambda t: add_line(project, t)) if user in allow else "rejected"
    if kind == "reply" and key.startswith("ab:scout:"):
        return "scout-reply", key, scout_post.reply(user, key, ev.get("text"), time.time()) if user in allow else "rejected"
    return None


_LATER = object()        # _scout_source: leave the event file for the next tick
EVENT_RETRY_S = 900      # for this long; an older event is audited `busy` and dropped (the daily poll is the fallback)


def _scout_source(project, ev, allow):
    """(audit action, target, result) for a scout source request (a `source:` message in #scout or /source: a `source` event)
    or a check mark on a source prompt, else None. Only on the scout's own bot. A check mark counts when the bridge marked
    the event (`scout`) or the message is a pending prompt; it is checked before the react branch, so a check mark on a
    prompt in the home channel is never a yes to the lead. detect and the first fetch run here, in the board.
    _LATER while the daily poll holds the scout's lock: the event stays in the events dir and is tried again next tick."""
    if project != scout_sources.PROJECT:
        return None
    user, kind = str(ev.get("user") or ""), str(ev.get("type") or "")
    try:
        if kind == "source":
            target = str(ev.get("url") or ev.get("text") or "")
            return "scout-source", target, scout_sources.discord_request(ev, time.time()) if user in allow else "rejected"
        if kind == "sources":   # /sources
            return "scout-sources", "list", scout_list.list_event(ev) if user in allow else "rejected"
        if kind == "click" and scout_list.is_list_click(ev.get("custom_id")):
            cid = str(ev.get("custom_id"))
            if user not in allow:
                return "scout-sources", cid, "rejected"
            return ("scout-sources",) + scout_list.click(cid, ev.get("message_id"))
        if kind == "react" and str(ev.get("emoji") or "").replace("\ufe0f", "") == scout_sources.CHECK:
            mid = str(ev.get("message_id") or "")
            if ev.get("scout") is not True and not scout_sources.is_pending(mid):
                return None
            if user not in allow:
                return "scout-source", mid, "rejected"
            return ("scout-source",) + (scout_sources.discord_confirm(mid, user, time.time()) or (mid, "gone"))
    except scout_sources.Busy:
        ts = ev.get("ts")
        if isinstance(ts, (int, float)) and not isinstance(ts, bool) and time.time() - ts / 1000 < EVENT_RETRY_S:
            return _LATER
        return "scout-source", str(ev.get("url") or ev.get("text") or ev.get("message_id") or ""), "busy"
    except Exception as e:  # noqa: BLE001 -- a failed request never breaks the controls step
        print(f"discord_controls: scout source failed: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
        return "scout-source", str(ev.get("url") or ev.get("text") or ev.get("message_id") or ""), "error"
    return None


def _hm(created):
    try:
        return datetime.fromisoformat(str(created).replace("Z", "+00:00")).strftime("%H:%M")
    except ValueError:
        return "??:??"


def consume_events(d, project, state, run, add_line, lead_run=None, spawn=None):
    ev_dir = d / "events"
    allow = _allow(d)
    for f in sorted(ev_dir.glob("*.json")):
        try:
            ev = json.loads(f.read_text(encoding="utf-8"))
            if not isinstance(ev, dict):
                raise ValueError("not an object")
        except (OSError, ValueError):
            (ev_dir / "failed").mkdir(exist_ok=True)
            shutil.move(str(f), str(ev_dir / "failed" / f.name))
            continue
        user, kind = str(ev.get("user") or ""), str(ev.get("type") or "")
        keep = False
        try:
            dlg = _scout(project, ev, allow, add_line) or _scout_source(project, ev, allow)
            if dlg is _LATER:
                keep = True
                continue
            dlg = dlg or discord_dialogs.consume_event(d, ev, allow, run, time.time(), add_line=add_line)
            if dlg:
                discord_feed.audit_append(d, user, *dlg)
            elif kind == "perm":   # the old prompt buttons are gone: a leftover event is only audited
                discord_feed.audit_append(d, user, "perm", str(ev.get("key") or ""), "unknown" if user in allow else "rejected")
            elif kind == "react":
                emoji = str(ev.get("emoji") or "").replace("️", "")
                tpl = EMOJI_LINES.get(emoji)
                if user not in allow:
                    result = "rejected"
                elif tpl is None:
                    result = "ignored"
                else:
                    add_line(project, tpl.format(" ".join(str(ev.get("excerpt") or "").split())))
                    result = "queued"
                discord_feed.audit_append(d, user, "react", str(ev.get("emoji") or ""), result)
            elif kind == "missed":   # the user's own message, delivered late: typed to the lead like a plain message
                if user not in allow:
                    result = "rejected"
                else:
                    add_line(project, f"[Discord] missed while offline ({_hm(ev.get('created'))}Z): {' '.join(str(ev.get('text') or '').split())}")
                    result = "queued"
                discord_feed.audit_append(d, user, "missed", str(ev.get("message_id") or ""), result)
            elif kind in ("slash", "modal", "read", "rejected", "np_token"):
                try:
                    discord_commands.handle_event(project, d, ev, add_line, allow, run=lead_run or run, spawn=spawn)
                except Exception as e:  # noqa: BLE001 -- a failed command never breaks the controls step
                    print(f"discord_controls: command failed: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
            elif kind == "np_result" or (kind == "click" and str(ev.get("custom_id") or "").startswith("ab:np:")):
                _new_project(d, project, ev, allow)
            elif kind == "click" and str(ev.get("custom_id") or "").startswith("ab:dream:"):
                cid = str(ev.get("custom_id"))
                discord_feed.audit_append(d, user, "click", cid, dream_discord.click(project, user, cid, time.time()) if user in allow else "rejected")
            elif kind == "click" and str(ev.get("custom_id") or "").startswith("ab:improve:"):
                cid = str(ev.get("custom_id"))
                discord_feed.audit_append(d, user, "click", cid, improve_discord.click(project, user, cid, time.time(), add_line=lambda t: add_line(project, t)) if user in allow else "rejected")
            elif kind == "click" and str(ev.get("custom_id") or "").startswith("ab:ideas:"):
                cid = str(ev.get("custom_id"))
                discord_feed.audit_append(d, user, "click", cid, discord_ideas.click(user, cid, add_line, time.time()) if user in allow else "rejected")
            elif kind == "click" and str(ev.get("custom_id") or "").startswith("ab:discover:"):
                cid = str(ev.get("custom_id"))
                discord_feed.audit_append(d, user, "click", cid, discover_post.click(project, user, cid, time.time()) if user in allow else "rejected")
            elif kind == "click" and str(ev.get("custom_id") or "").startswith("ab:analytics:"):
                cid = str(ev.get("custom_id"))
                discord_feed.audit_append(d, user, "click", cid, analytics_post.click(d, user, cid, time.time()) if user in allow else "rejected")
            else:
                discord_feed.audit_append(d, user, kind or "unknown", str(ev.get("custom_id") or ""), "ignored" if user in allow else "rejected")
        except NoLead:   # the reply is posted by whoever refused the line; what the click changes stays as it was
            discord_feed.audit_append(d, user, kind, str(ev.get("custom_id") or ev.get("emoji") or ev.get("key") or ""), "no lead running")
        finally:
            if not keep:
                try:
                    f.unlink()
                except OSError:
                    pass


def _new_project(d, project, ev, allow):
    """/new-project's Retry clicks and the bridge's np_result answers (no user), taken from the host bot only. Audited."""
    user, kind = str(ev.get("user") or ""), str(ev.get("type") or "")
    result_event = kind == "np_result"
    target = f"{str(ev.get('name') or '')[:60]}:{ev.get('action')}" if result_event else str(ev.get("custom_id"))
    user = "" if result_event else user
    try:
        if not result_event and user not in allow:
            result = "rejected"
        elif project != tc_env.HOST_PROJECT:
            result = "refused: other project"
        else:
            result = newproject.on_result(d, ev) if result_event else newproject.on_click(d, user, target)
    except Exception as e:  # noqa: BLE001 -- a failed setup step never breaks the controls step
        print(f"discord_controls: new-project failed: {type(e).__name__}", file=sys.stderr, flush=True)
        result = "error"
    discord_feed.audit_append(d, user, kind, target, result)


SCOUT_RETRY_EVERY = 600


def _scout_retry(project, st, now, add_line):
    """Retry the scout's waiting approvals at most every SCOUT_RETRY_EVERY seconds (last call kept in st["scout_retry_at"])."""
    last = st.get("scout_retry_at")
    if isinstance(last, (int, float)) and 0 <= now - last < SCOUT_RETRY_EVERY:
        return
    st["scout_retry_at"] = now
    try:
        import dream
        import scout_decisions
        scout_decisions.retry_copies(dream.resolve_root(project, {"root": str(scout_post.REPO)}, None), now, lambda t: add_line(project, t))
    except Exception as e:  # noqa: BLE001 -- a failed retry never breaks the controls step
        print(f"discord_controls: scout retry failed: {type(e).__name__}: {e}", file=sys.stderr, flush=True)


def step(project, record, now, run, add_line, lead_run=None, spawn=None):
    d = tc_env.discord_dir(project)
    d.mkdir(parents=True, exist_ok=True)
    with open(d / "controls-state.lock", "w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        sp = d / "controls-state.json"
        st = _load(sp)
        try:
            consume_events(d, project, st, run, add_line, lead_run=lead_run, spawn=spawn)
            if project == scout_post.PROJECT:
                _scout_retry(project, st, now, add_line)
        finally:
            tmp = sp.with_name(sp.name + ".tmp")
            tmp.write_text(json.dumps(st, ensure_ascii=False), encoding="utf-8")
            os.replace(tmp, sp)
