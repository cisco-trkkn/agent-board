"""engine_pause: the engine's per-project pause-state file, <engine dir>/<project>.pause.json, which
engine/lib/engine/pause.js writes on every change: {paused, reason, until, stopped_by_user, updated_at}.
quiet(project) says whether the board's lead-idle nag stays silent: the engine is paused (any kind) and that pause has
not run out, or the user stopped it. A missing or unreadable file is not quiet: a crashed engine leaves no mark, so the
nag still fires then (engine-desk-controls spec, Part 3).
busy(project) says whether the engine has the project's queue (quiet-discord-pings spec): its process is alive and the
queue is unfinished. The lock alone does not say so: an engine stays up after its queue's end while the desk has work
(core.js finish). Read-only; runs no command."""
import json
import os
import sqlite3
import time

from engine_lines import engine_dir

# engine/lib/engine/queue.js `unfinished` (OPEN, then the specs queued after the last queue_finished), as one row or none.
# board/tests/test_engine_pause.py compares the two on the engine's own schema.
UNFINISHED = """
SELECT 1 FROM specs WHERE state!='done' AND NOT (state='awaiting_you' AND outcome IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM inbox i WHERE i.spec=specs.id AND i.kind IN ('signal', 'drop') AND i.state='new')
  AND (EXISTS (SELECT 1 FROM waits w WHERE w.spec=specs.id AND w.answered_at IS NULL)
    OR NOT EXISTS (SELECT 1 FROM waits w WHERE w.spec=specs.id AND w.answered_at IS NOT NULL)))
UNION ALL
SELECT 1 FROM specs WHERE id IN (SELECT spec FROM events WHERE kind='spec_added' AND json_extract(detail, '$.queued')=1
  AND seq>(SELECT IFNULL(MAX(seq), 0) FROM events WHERE kind='queue_finished'))
LIMIT 1
"""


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


def running(project):
    """The engine's process is alive: cli.js engineRunning, on the first line of <project>.lock."""
    try:
        pid = int((engine_dir() / f"{project}.lock").read_text().split("\n")[0])
        if pid <= 0:
            return False
        os.kill(pid, 0)
    except PermissionError:
        return True
    except (OSError, ValueError, OverflowError):
        return False
    return True


def busy(project):
    """True while a live engine has an unfinished queue. A database that cannot be read is not busy, so the nag still
    fires. mode=ro: a writing connection that closes last removes the engine's -wal and -shm files."""
    if not running(project):
        return False
    try:
        db = sqlite3.connect((engine_dir() / f"{project}.sqlite").absolute().as_uri() + "?mode=ro", uri=True, timeout=1)
        try:
            return db.execute(UNFINISHED).fetchone() is not None
        finally:
            db.close()
    except sqlite3.Error:
        return False
