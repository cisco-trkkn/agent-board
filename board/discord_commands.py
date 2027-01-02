"""discord_commands: the slash, form, read and rejected events of one project.

The agent-board bot's bridge writes them into the folder of the project whose channel the command was typed in.
handle_event() acts and audits in that project's <dir>/audit.jsonl (discord_controls calls it after reading the events);
an event that names another project is refused. Answers to an interaction (`ireply`) go to the agent-board outbox. The slow steps of /lead and /gauth run in a worker. Pending sign-ins live in
_shared/gauth-pending.json; gauth_sweep() closes the ones whose code window has passed. Test: tests/test_discord_commands.py."""
import json
import os
import re
import sys
import threading
import time

import discord_controls
import discord_dialogs
import discord_feed
import discord_ideas
import discord_shape
import discord_views
import gauth
import ideas
import newproject
import paneclass
import sessions
import tc_env

FIELD_MAX = 300
DETAIL_MAX = 4000
PAUSE_LINE = "[Discord] 🛑 pause the queue"
RESUME_LINE = "[Discord] ▶️ resume the queue"
GAUTH_WINDOW_S = 600   # the code is accepted this long after the URL was sent
GAUTH_URL_WAIT_S = 30
GAUTH_RESULT_WAIT_S = 60
_clock, _sleep = time.time, time.sleep   # seams: tests drive the URL poll and the result wait without waiting
_PEND_LOCK = threading.Lock()   # the worker, the events step and the sweep all read-modify-write gauth-pending.json


def _load(p):
    try:
        v = json.loads(p.read_text(encoding="utf-8"))
        return v if isinstance(v, dict) else {}
    except (OSError, ValueError):
        return {}


def _collapse(v, n=FIELD_MAX):
    return " ".join(str(v or "").split())[:n]


def _shaped(text):
    """An interaction reply in shape; over the caps, the whole icon-prefixed text, which the bridge's last hop spills."""
    t = str(text)
    try:
        r = discord_shape.fit(t, "info")
    except Exception as e:   # noqa: BLE001 -- a formatting error never drops the reply
        print(f"discord_commands: shaping failed, posting raw text: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
        return t
    if not r["files"]:
        return r["body"]
    t = t.replace("\r\n", "\n").strip()
    return t if discord_shape._has_icon(t) else f"{discord_shape.RULES['icons']['info']} {t}"


def _spawn_thread(fn):
    threading.Thread(target=fn, daemon=True).start()


def _ireply(iid, content, **kw):
    """Answer a kept interaction. Only the process that received it can: the host's bridge, whatever the project."""
    if iid:
        discord_feed.outbox_write(tc_env.discord_dir(tc_env.HOST_PROJECT), {"op": "ireply", "iid": str(iid), "content": _shaped(content), **kw})


def _pending_path():
    return tc_env.shared_dir() / "gauth-pending.json"


def _pending_load():
    return {k: v for k, v in _load(_pending_path()).items() if isinstance(v, dict)}


def _pending_save(pend):
    tc_env.ensure_shared_dir()
    p = _pending_path()
    tmp = p.with_name(p.name + ".tmp")
    with os.fdopen(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as f:
        json.dump(pend, f, ensure_ascii=False)
    os.replace(tmp, p)


def _pending_update(project, fn):
    """Read-modify-write one project's record under the lock; fn(rec_or_None) returns the new record or None to delete it."""
    with _PEND_LOCK:
        pend = _pending_load()
        new = fn(pend.get(project))
        if new is None:
            pend.pop(project, None)
        else:
            pend[project] = new
        _pending_save(pend)


def _worker(d, user, kind, target, iid, fn):
    """Run fn() -> (result, reply_or_None, reply_kw); any exception becomes a failed result. Audits and replies once."""
    try:
        result, reply, kw = fn()
    except Exception as e:   # noqa: BLE001 -- the text can echo the code: only the class leaves the worker
        result, reply, kw = "failed", f"failed ({type(e).__name__})", {}
    try:
        if reply:
            _ireply(iid, reply, **kw)
    finally:
        discord_feed.audit_append(d, user, kind, target, result)


def _tmux(*args, check=False):
    return paneclass.tmux_runner()(*args, check=check)


def _lead_event(d, project, user, ev, run, spawn):
    action, iid = ev.get("action"), ev.get("iid")
    if action not in ("restart", "handoff"):
        return "ignored"
    if run is None:
        _ireply(iid, "not available here")
        return "ignored"
    try:
        found = sessions.lead_pane(_tmux, project)
    except Exception:   # noqa: BLE001 -- no tmux server: the same answer as no lead pane
        found = None
    ctl = str(discord_dialogs.BIN / "tmux-ctl")
    if action == "restart":
        if not found:
            try:
                _tmux("has-session", "-t", f"={project}", check=True)
            except Exception:   # noqa: BLE001 -- no session, or no tmux server: both are closed
                _ireply(iid, f"the {project} session is closed; open it with `agent-board dev` and retry")
                return "no session"
        if found:
            argv = [ctl, "engine", "pane", "restart", found[1], "--project", project]
        else:
            argv = [ctl, "engine", "pane", "start", "--role", "lead", "--session", project, "--project", project]
    else:
        doc = ((_load(tc_env.shared_dir() / "views.json").get("leads") or {}).get(project) or {}).get("doc")
        if not doc:
            _ireply(iid, f"no handoff doc for {project}")
            return "no handoff doc"
        if not found:
            _ireply(iid, f"no lead pane for {project}")
            return "no lead pane"
        argv = [ctl, "engine", "pane", "swap", found[1], "--doc", str(doc), "--project", project]

    def go():
        try:
            out = str(run(argv) or "").strip()
        except Exception as e:   # noqa: BLE001 -- the tool's own error text goes back to the user
            return "failed", f"lead restart failed: {_collapse(e, 500) or type(e).__name__}", {}
        return "restarted", out.splitlines()[-1] if out else f"restarted {project}", {}
    spawn(lambda: _worker(d, user, "slash", f"{project}:lead:{action}", iid, go))
    return "started"


def _gauth_close(project):
    try:
        gauth.close(project)
    except Exception as e:   # noqa: BLE001
        print(f"discord_commands: gauth close failed ({project}): {type(e).__name__}", file=sys.stderr, flush=True)
    _pending_update(project, lambda r: None)


def _gauth_slash(d, project, user, ev, spawn):
    iid = ev.get("iid")
    try:
        gauth.load_config(project)
    except gauth.GauthError as e:
        _ireply(iid, str(e), private=True)
        return "no config"
    except Exception as e:   # noqa: BLE001
        _ireply(iid, f"gauth failed ({type(e).__name__})", private=True)
        return "failed"
    try:
        busy = gauth.status(project) == "waiting" or project in _pending_load()
    except Exception as e:   # noqa: BLE001
        _ireply(iid, f"gauth failed ({type(e).__name__})", private=True)
        return "failed"
    if busy:
        _ireply(iid, f"a /gauth for {project} is already waiting for its code", private=True)
        return "busy"
    # the record exists before the worker runs: a worker that dies leaves it for the sweep to close
    _pending_update(project, lambda r: {"project": project, "user": user, "iid": str(iid or ""), "url_ts": _clock()})

    def go():
        try:
            gauth.start(project)
            url, end = None, _clock() + GAUTH_URL_WAIT_S
            while True:
                url = gauth.read_url(project, timeout=0)
                if url or _clock() >= end:
                    break
                _sleep(1)
        except gauth.GauthError as e:
            _gauth_close(project)
            return "failed", str(e), {"private": True}
        except Exception as e:   # noqa: BLE001
            _gauth_close(project)
            return "failed", f"gauth failed ({type(e).__name__}); closed", {"private": True}
        if not url:
            _gauth_close(project)
            return "failed", f"no sign-in URL appeared within {GAUTH_URL_WAIT_S} s; closed", {"private": True}
        _pending_update(project, lambda r: {**(r or {"project": project, "user": user, "iid": str(iid or "")}), "url_ts": _clock()})
        return ("url sent",
                f"Open this URL, sign in with Google, then press Enter code and paste the code (valid 10 min):\n{url}",
                {"components": [[{"label": "Enter code", "style": 1, "custom_id": f"ab:gauth:code:{project}"}]], "private": True})
    spawn(lambda: _worker(d, user, "slash", f"{project}:gauth", iid, go))
    return "started"


def _gauth_modal(d, project, user, ev, spawn):
    with _PEND_LOCK:
        pend = _pending_load()
        rec = pend.get(project)
        if not rec or rec.get("user") != user or rec.get("sending"):
            return "ignored"
        late = _clock() - (rec.get("url_ts") or 0) > GAUTH_WINDOW_S
        if not late:
            rec["sending"] = True
            _pending_save(pend)
    iid = rec.get("iid")
    if late:
        _gauth_close(project)
        _ireply(iid, f"gauth for {project} timed out; run /gauth again", private=True)
        return "timed out"
    code = str(ev.get("text") or "").strip()

    def go():
        try:
            cfg = gauth.load_config(project)
            gauth.send_code(project, code)
            res, end = None, _clock() + GAUTH_RESULT_WAIT_S
            while True:
                res = gauth.result(project)
                if res or _clock() >= end:
                    break
                _sleep(1)
            if res and res[0] == "ok":
                outcome, result = f"authenticated: {gauth.token_check(cfg)}", "authenticated"
            else:
                outcome, result = "auth failed: " + (str(res[1]) if res else f"no result in {GAUTH_RESULT_WAIT_S} s"), "auth failed"
            outcome = outcome.replace(code, "***") if code else outcome
        except Exception as e:   # noqa: BLE001 -- the text can echo the code: only the class leaves this function
            outcome, result = f"auth failed ({type(e).__name__}); run /gauth again", "auth failed"
        _gauth_close(project)
        return result, outcome, {"private": True}
    spawn(lambda: _worker(d, user, "modal", f"{project}:gauth", iid, go))
    return "started"


def gauth_sweep(now):
    """Close every waiting sign-in whose code window has passed, tell its interaction, audit it in its project."""
    with _PEND_LOCK:
        pend = _pending_load()
    for project, rec in pend.items():
        try:
            if now - (rec.get("url_ts") or 0) <= GAUTH_WINDOW_S:
                continue
            if not discord_views.PROJECT_RE.match(project):   # not a name a bot can have: drop it, touch nothing else
                _pending_update(project, lambda r: None)
                continue
            d = tc_env.discord_dir(project)
            _gauth_close(project)
            _ireply(rec.get("iid"), f"gauth for {project} timed out; run /gauth again", private=True)
            discord_feed.audit_append(d, str(rec.get("user") or ""), "gauth", f"{project}:gauth", "timed out")
        except Exception as e:   # noqa: BLE001 -- one bad record never stops the others
            print(f"discord_commands: gauth sweep skipped a record: {type(e).__name__}", file=sys.stderr, flush=True)


def _passed(add_line, project, line):
    """Whether <project>'s lead got the line: with no lead running it is refused (discord_controls.NoLead)."""
    try:
        add_line(project, line)
    except discord_controls.NoLead:
        return False
    return True


def _ideas(project, add_line):
    """/ideas: the user was told "asked the lead", so a request that fails is told too, once. With no lead running the
    refusal (discord_controls.refuse) has told them."""
    try:
        result = discord_ideas.request(project, project, lambda p, line: _passed(add_line, p, line), time.time())
    except Exception as e:   # noqa: BLE001 -- request() has closed it
        print(f"discord_commands: /ideas failed ({project}): {type(e).__name__}", file=sys.stderr, flush=True)
        result = "failed"
    if result not in ("asked", "no lead running"):
        discord_controls.say(project, discord_controls.IDEAS_FAILED)
    return result


def handle_event(project, d, ev, add_line, allow, run=None, spawn=None):
    """One slash / modal / read / rejected / np_token event of `project`, whose dir is `d`: act, audit there, return the result."""
    user, kind = str(ev.get("user") or ""), str(ev.get("type") or "")
    what = str(ev.get("command") or ev.get("form") or ev.get("what") or "")
    target = what
    other = next((str(v) for v in (ev.get("project"), ev.get("bridge")) if v and v != project), "")
    spawn = spawn or _spawn_thread
    if kind == "np_token" or (kind == "modal" and ev.get("form") == "new-project") or (kind == "slash" and ev.get("command") == "new-project"):
        return _new_project(project, d, ev, user, kind, allow, other)
    if kind == "rejected" or user not in allow:
        result = "rejected"
    elif other:
        discord_feed.audit_append(d, user, kind, f"{other}:{what}", "refused: other project")
        return "refused: other project"
    elif kind == "read":
        result = "answered"
    elif kind == "slash" and ev.get("command") == "ideas":
        result = _ideas(project, add_line)
        discord_feed.audit_append(d, user, kind, f"ideas:{ev.get('project') or 'all'}", result)
        return result
    elif not discord_views.known(project):
        result = "unknown project"
        if kind == "slash" and ev.get("command") in ("lead", "gauth"):
            _ireply(ev.get("iid"), "unknown project")
    elif kind == "slash" and ev.get("command") == "lead":
        result = _lead_event(d, project, user, ev, run, spawn)
        target = f"lead:{ev.get('action')}"
    elif kind == "slash" and ev.get("command") == "gauth":
        result = _gauth_slash(d, project, user, ev, spawn)
    elif kind == "modal" and ev.get("form") == "gauth":
        result = _gauth_modal(d, project, user, ev, spawn)
    elif kind == "slash":
        line = {"pause": PAUSE_LINE, "resume": RESUME_LINE}.get(ev.get("command"))
        result = "ignored"
        if line:
            result = "queued" if _passed(add_line, project, line) else "no lead running"
    elif kind == "modal":
        f = ev.get("fields") if isinstance(ev.get("fields"), dict) else {}
        if ev.get("form") == "idea":
            title = _collapse(f.get("title"))
            try:
                ideas.add(project, title, detail=str(f.get("text") or "")[:DETAIL_MAX])
                result = "idea added"
            except ValueError:
                result = "invalid"
        elif ev.get("form") == "new-spec":
            new, why = _collapse(f.get("what")), _collapse(f.get("why"))
            result = "invalid"
            if new:
                result = "queued" if _passed(add_line, project, f"[Discord] new spec request: {new} — {why}") else "no lead running"
        else:
            result = "ignored"
    else:
        result = "ignored"
    if result == "started":   # a worker audits the final result itself
        return result
    discord_feed.audit_append(d, user, kind, f"{project}:{target}" if target else str(project or ""), result)
    return result


def _new_project(project, d, ev, user, kind, allow, other):
    """/new-project's form, its resume and its pasted token (board/newproject.py), taken from the host bot only. A token
    file named by an event that is not acted on is deleted. Audited here, never with the token."""
    f = ev.get("fields") if isinstance(ev.get("fields"), dict) else {}
    name = str(ev.get("name") or f.get("name") or "")[:60]
    try:
        if user not in allow:
            result = "rejected"
        elif other or project != tc_env.HOST_PROJECT:
            result = "refused: other project"
        elif kind == "np_token":
            result = newproject.on_token(d, ev)
        elif kind == "slash":
            result = newproject.on_slash(d, ev)
        else:
            result = newproject.on_modal(d, ev)
    except Exception as e:   # noqa: BLE001 -- the text can echo a token or a URL: only the class is printed
        print(f"discord_commands: new-project failed: {type(e).__name__}", file=sys.stderr, flush=True)
        result = "error"
    if kind == "np_token" and result in ("rejected", "refused: other project"):
        newproject.drop_token_file(ev)
    discord_feed.audit_append(d, user, kind, f"{name}:new-project", result)
    return result
