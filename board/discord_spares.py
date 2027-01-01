#!/usr/bin/env python3
"""discord_spares: spare Discord bots, made and invited in advance, that /new-project hands to a project.

One folder per spare, <agent_base>/discord/_spare/<name>/ (700): .env (DISCORD_BOT_TOKEN=…, 600) and spare.json (600:
app_id, bot_id, added, state ok|claimed|bad, project, error). .env is written first, so a folder without spare.json is a
half-written spare: not listed, not claimed. Writes run under _spare/.lock. A token is read from stdin and leaves this
module only through token(); no message, exception text or command line holds it. Test: tests/test_discord_spares.py.

  discord_spares.py add [<name>]   the token on stdin
  discord_spares.py list
  discord_spares.py release <name>   a claimed spare is free again (unclaim(); release() deletes a spare)

TC_DISCORD_API, for a test's fake Discord, replaces the API address only when it is http://127.0.0.1:<port>[/path]."""
import base64
import contextlib
import fcntl
import getpass
import json
import os
import re
import shutil
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))   # python3 -I drops it
import newproject  # noqa: E402
import tc_env  # noqa: E402

NAME_RE = re.compile(r"[a-z0-9][a-z0-9-]{0,31}")
PROJECT_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]*")   # no `_spare`, `_shared` or other folder of the board's own
TOKEN_RE = re.compile(r"[A-Za-z0-9._-]+")   # anything else could break a header, and urllib's error would quote it
LOCAL_API_RE = re.compile(r"http://127\.0\.0\.1:[0-9]+(/[A-Za-z0-9/._-]*)?")   # as a whole: `127.0.0.1:x@host` is another host
USAGE = "usage: discord_spares.py add [<name>] (the token is read from stdin) | list | release <name>"


class SpareError(Exception):
    pass


_asked = {}   # {token: bot id or None}: what add() asked Discord before it took the lock; set and read under the lock


def _root():
    return tc_env.agent_base() / "discord" / "_spare"


def _folder(name):
    if not (isinstance(name, str) and NAME_RE.fullmatch(name)):
        raise SpareError("bad spare name")   # the value is not echoed: it may be a token
    return _root() / name


def _private(d):
    d.mkdir(mode=0o700, parents=True, exist_ok=True)
    d.chmod(0o700)
    return d


@contextlib.contextmanager
def _locked():
    with open(_private(_root()) / ".lock", "a") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        yield


def _write(p, text):
    tmp = p.with_name(p.name + ".tmp")
    with os.fdopen(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as f:
        os.fchmod(f.fileno(), 0o600)
        f.write(text)
    os.replace(tmp, p)


def _meta(name):
    """spare.json of a whole spare, else None."""
    try:
        v = json.loads((_folder(name) / "spare.json").read_text(encoding="utf-8"))
        return v if isinstance(v, dict) and isinstance(v.get("added"), (int, float)) else None
    except (OSError, ValueError):
        return None


def _save(name, meta):
    _write(_folder(name) / "spare.json", json.dumps(meta, ensure_ascii=False))


def _all():
    """[(name, meta)] of the whole spares, the oldest first."""
    try:
        names = [d.name for d in _root().iterdir() if d.is_dir() and NAME_RE.fullmatch(d.name)]
    except OSError:
        return []
    out = [(n, _meta(n)) for n in names]
    return sorted(((n, m) for n, m in out if m), key=lambda x: (x[1]["added"], x[0]))


def token(name):
    try:
        text = (_folder(name) / ".env").read_text(encoding="utf-8")
    except OSError:
        raise SpareError(f"no token for {name}") from None
    m = re.search(r"^DISCORD_BOT_TOKEN=(.*)$", text, re.M)
    if not m:
        raise SpareError(f"no token for {name}")
    return m.group(1).strip()


def _get(path, tok):
    """(status, body) of a GET with the bot's token. A failure names its class only, and keeps no context that quotes it."""
    failed = None
    try:
        code, body = newproject._http("GET", path, tok)
    except OSError as e:
        failed = f"Discord unreachable ({type(e).__name__})"
    except Exception as e:  # noqa: BLE001 -- the text of any other error may quote the header
        failed = f"the Discord call failed ({type(e).__name__})"
    if failed:
        raise SpareError(failed)
    return code, body


def _ask(path, tok, kind):
    code, body = _get(path, tok)
    if code == 401:
        raise SpareError("token rejected")
    if code != 200 or not isinstance(body, kind):
        raise SpareError(f"Discord answered {code} for {path}")
    return body


def _guild():
    f = tc_env.discord_dir(tc_env.HOST_PROJECT) / "bridge-state.json"
    try:
        guild = str(json.loads(f.read_text(encoding="utf-8")).get("guild_id") or "")
    except (OSError, ValueError, AttributeError):
        guild = ""
    if not guild:
        raise SpareError(f"no server id: connect {tc_env.HOST_PROJECT}'s bot first")
    return guild


def _local_id(tok):
    """The bot user id a token names itself, as its first part in base64; else None."""
    head = tok.split(".")[0]
    with contextlib.suppress(ValueError):
        got = base64.urlsafe_b64decode(head + "=" * (-len(head) % 4)).decode("ascii")
        if got.isdigit():
            return got
    return None


def _asked_id(tok):
    """The bot user id Discord names for a token; None when it rejects the token. SpareError when it does not say (429,
    5xx, unreachable)."""
    try:
        code, me = _get("/users/@me", tok)
    except SpareError as e:
        raise SpareError(f"could not check the projects' bots: {e}; try again") from None
    if code == 200 and isinstance(me, dict) and me.get("id"):
        return str(me["id"])
    if code == 401:
        return None
    raise SpareError(f"could not check the projects' bots: Discord answered {code}; try again")


def _saved_tokens():
    """(project, token) of every project that saved one."""
    try:
        names = sorted(d.name for d in (tc_env.agent_base() / "discord").iterdir() if PROJECT_RE.fullmatch(d.name))
    except OSError:
        return
    for p in names:
        try:
            tok = newproject._env_token(p)
        except ValueError:
            continue
        if tok:
            yield p, tok


def _needs_asking(tok):
    return not _local_id(tok) and bool(TOKEN_RE.fullmatch(tok))


def _project_of(bot_id):
    """The project whose saved token belongs to this bot, else None. Makes no Discord call (the store's lock is held):
    a token that does not name its bot is looked up in `_asked`, and one saved since refuses."""
    for p, tok in _saved_tokens():
        got = _local_id(tok)
        if _needs_asking(tok):
            if tok not in _asked:
                raise SpareError(f"{p}'s bot token changed while this bot was checked: try again")
            got = _asked[tok]
        if got == bot_id:
            return p
    return None


def add(tok, name=""):
    """Check the bot with Discord and file it; returns the spare's name. Nothing is filed when a check fails. A bot that
    is a `bad` spare gets the new token there, and is `ok` again."""
    global _asked
    if name:
        _folder(name)
    if not (isinstance(tok, str) and TOKEN_RE.fullmatch(tok)):
        raise SpareError("that does not look like a bot token")
    guild = _guild()
    bot_id = str(_ask("/users/@me", tok, dict).get("id") or "")
    app = _ask("/applications/@me", tok, dict)
    if not bot_id:
        raise SpareError("Discord named no bot user")
    if not int(app.get("flags") or 0) & newproject.INTENT_FLAGS:
        raise SpareError("turn on Message Content Intent for this bot first")
    if not any(isinstance(g, dict) and str(g.get("id")) == guild for g in _ask("/users/@me/guilds", tok, list)):
        raise SpareError("the bot is not in the server: invite it first")
    asked = {t: _asked_id(t) for _, t in _saved_tokens() if _needs_asking(t)}   # before the lock: no call under it
    with _locked():   # release() takes it too: a spare cannot move to a project between the two checks
        _asked = asked
        project = _project_of(bot_id)
        if project:
            raise SpareError(f"already used by {project}")
        own, meta = next(((n, m) for n, m in _all() if m.get("bot_id") == bot_id), ("", None))
        if own:
            if meta.get("state") != "bad" or name not in ("", own):
                raise SpareError(f"already used by {own}")
            name = own
        elif not name:
            n = 1
            while _meta(f"spare-{n}"):
                n += 1
            name = f"spare-{n}"
        elif _meta(name):
            raise SpareError(f"the spare name is taken: {name}")
        d = _private(_folder(name))
        _write(d / ".env", f"DISCORD_BOT_TOKEN={tok}\n")
        _save(name, {"app_id": str(app.get("id") or bot_id), "bot_id": bot_id,
                     "added": meta["added"] if meta else time.time(), "state": "ok",
                     "project": "", "error": ""})
    return name


def listing():
    return [{"name": n, "state": str(m.get("state") or ""), "project": str(m.get("project") or ""),
             "error": str(m.get("error") or "")} for n, m in _all()]


def left():
    return sum(s["state"] == "ok" for s in listing())


def claim(project):
    """{"name", "app_id", "bot_id"} of the spare this project already holds, else of the oldest ok one, else None."""
    with _locked():
        spares = _all()
        got = next(((n, m) for n, m in spares if m.get("state") == "claimed" and m.get("project") == project), None)
        if got is None:
            got = next(((n, m) for n, m in spares if m.get("state") == "ok"), None)
            if got is None:
                return None
            _save(got[0], {**got[1], "state": "claimed", "project": project})
    name, meta = got
    return {"name": name, "app_id": meta.get("app_id"), "bot_id": meta.get("bot_id")}


def mark_bad(name, error):
    _folder(name)
    with _locked():
        meta = _meta(name)
        if meta is None:
            raise SpareError(f"no such spare: {name}")
        text = " ".join(str(error).split())
        with contextlib.suppress(SpareError):
            text = newproject._scrub(text, token(name))
        _save(name, {**meta, "state": "bad", "error": text[:200]})


def unclaim(name):
    """A claimed spare of an abandoned setup is `ok` again, with no project. Refused while the project uses the bot or its
    setup is saving it."""
    _folder(name)
    with _locked():
        meta = _meta(name)
        if meta is None:
            raise SpareError(f"no such spare: {name} (see `tmux-ctl discord spare list`)")
        if meta.get("state") != "claimed":
            raise SpareError(f"{name} is not claimed: nothing to release (see `tmux-ctl discord spare list`)")
        project = str(meta.get("project") or "")
        st = newproject.load(project)   # before the token: a step that ended since then has its token in .env already
        if st and newproject._step(st, "bot")["state"] == "running":
            raise SpareError(f"{project}'s setup is working on this bot: try again when its Bot step has ended")
        if newproject._env_token(project) == token(name):
            raise SpareError(f"the bot of {name} is in use by {project}: it stays with that project, delete {_folder(name)}")
        _save(name, {**meta, "state": "ok", "project": "", "error": ""})


def release(name):
    """Delete the spare's folder, once its token is with the project; nothing to do when it is already gone."""
    d = _folder(name)
    with _locked():
        if d.exists():
            (d / "spare.json").unlink(missing_ok=True)   # first: a delete that stops halfway leaves no listed spare
            shutil.rmtree(d)


def _command(argv):
    if argv[:1] == ["add"] and len(argv) <= 2:
        name = argv[1] if len(argv) == 2 else ""
        if name:
            _folder(name)   # refused before the token is asked for
        tok = getpass.getpass("Bot token: ") if sys.stdin.isatty() else sys.stdin.readline()
        print(f"added {add(tok.strip(), name)}\n{left()} left")
    elif argv == ["list"]:
        for s in listing():
            print("  ".join(x for x in (s["name"], s["state"], s["error"] or s["project"]) if x))
        print(f"{left()} left")
    elif argv[:1] == ["release"] and len(argv) == 2:
        unclaim(argv[1])
        print(f"released {argv[1]}\n{left()} left")
    else:
        print(USAGE, file=sys.stderr)   # no argument is echoed
        return 1
    return 0


def api_base(value):
    """The API address for TC_DISCORD_API's value: the value when it is a local fake, else Discord's."""
    return value if LOCAL_API_RE.fullmatch(value) else newproject.API


def main(argv=None):
    try:
        return _command(list(sys.argv[1:] if argv is None else argv))
    except SpareError as e:
        print(f"discord_spares: {e}", file=sys.stderr)
    except (Exception, KeyboardInterrupt) as e:  # noqa: BLE001 -- a traceback or a message could quote the token
        print(f"discord_spares: failed ({type(e).__name__})", file=sys.stderr)
    return 1


if __name__ == "__main__":   # the script only: the board imports this module and always calls Discord
    newproject.API = api_base(os.environ.get("TC_DISCORD_API", ""))
    if newproject.API.startswith("http://127.0.0.1:"):
        os.environ["no_proxy"] = "127.0.0.1"   # a proxy would carry the token off the machine
    sys.exit(main())
