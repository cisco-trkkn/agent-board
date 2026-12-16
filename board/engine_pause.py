"""engine_pause: the engine's per-project pause-state file, <engine dir>/<project>.pause.json, which
engine/lib/engine/pause.js writes on every change: {paused, reason, until, stopped_by_user, updated_at}.
quiet(project) says whether the board's lead-idle nag stays silent: the engine is paused (any kind) and that pause has
not run out, or the user stopped it. A missing or unreadable file is not quiet: a crashed engine leaves no mark, so the
nag still fires then (engine-desk-controls spec, Part 3). Read-only; runs no command."""
import json
import time

from engine_lines import engine_dir


def state(project):
    try:
        s = json.loads((engine_dir() / f"{project}.pause.json").read_text())
    except (OSError, ValueError):
        return None
    return s if isinstance(s, dict) else None


def quiet(project, now=None):
    s = state(project)
    if not s:
        return False
    if s.get("stopped_by_user"):
        return True
    if not s.get("paused"):
        return False
    until = s.get("until")
    return until is None or until > (time.time() if now is None else now)
