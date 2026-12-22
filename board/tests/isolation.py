"""Keeps every board test off the real engine directory. Imported once per test process: by __init__.py for
`python3 -m unittest board.tests.<file>`, by test_000_isolation.py for `discover -s board/tests`.

TC_ENGINE_DIR points at a temp dir that every test and child process inherits, so a test that names no engine dir
cannot reach the real one. An audit hook is the check: a write, sqlite connect or engine child aimed at the real dir
raises EngineLeak and the run exits 1."""
import atexit
import os
import pwd
import shutil
import sys
import tempfile

TAIL = ".local/state/agent-board/engine"


class EngineLeak(BaseException):
    """Not an Exception: the board's tick steps swallow those."""


REAL = {os.path.realpath(os.path.join(h, TAIL)) for h in (os.environ.get("HOME"), pwd.getpwuid(os.getuid()).pw_dir) if h}
SANDBOX = tempfile.mkdtemp(prefix="board-engine-")
LEAKS = []


def _inside(path):
    if not isinstance(path, (str, bytes, os.PathLike)):
        return False   # a file descriptor
    p = os.path.realpath(os.fsdecode(path))
    return any(p == d or p.startswith(d + os.sep) for d in REAL)


def _engine_child(args):
    a = [os.fsdecode(x) for x in args] if isinstance(args, (list, tuple)) else [os.fsdecode(args)]
    return os.path.basename(a[0]) == "node" or any(os.path.basename(x) == "tmux-ctl" and a[i + 1:i + 2] == ["engine"]
                                                  for i, x in enumerate(a))


def _reaches(event, args):
    if event == "open":
        return bool(args[2] & (os.O_WRONLY | os.O_RDWR | os.O_CREAT)) and _inside(args[0])
    if event == "sqlite3.connect":
        db = os.fsdecode(args[0])
        return "mode=ro" not in db and _inside(db.removeprefix("file://").removeprefix("file:").split("?")[0])
    if event in ("os.mkdir", "os.remove", "os.rmdir", "os.truncate"):
        return _inside(args[0])
    if event == "os.rename":
        return _inside(args[0]) or _inside(args[1])
    if event == "subprocess.Popen":
        env = os.environ if args[3] is None else args[3]
        d = env.get("TC_ENGINE_DIR") or os.path.join(env.get("HOME") or "", TAIL)
        return _engine_child(args[1]) and _inside(d)
    return False


def _hook(event, args):
    if _reaches(event, args):
        LEAKS.append(f"{event}: {args[1] if event == 'subprocess.Popen' else args[0]}")
        raise EngineLeak(f"a board test reached the real engine dir ({LEAKS[-1]})")


def _verdict():
    if LEAKS:   # also the ones raised in a thread or caught by a test
        print("ENGINE LEAK: " + "; ".join(LEAKS), file=sys.stderr, flush=True)
        os._exit(1)


atexit.register(_verdict)   # registered first, so it runs after the cleanup below
atexit.register(shutil.rmtree, SANDBOX, True)
os.environ["TC_ENGINE_DIR"] = SANDBOX
sys.addaudithook(_hook)
