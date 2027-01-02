"""proctree: does a process run under another one? Asks the kernel for one parent at a time (libproc on macOS, /proc on
Linux), so a check starts no process: a `ps` listing costs the overview about 100 ms (measured 2026-12-30). A system where
the direct read does not answer right for this very process uses `ps -o ppid=`."""
import ctypes
import os
import subprocess
import sys

PROC_PIDTBSDINFO, BSDINFO_SIZE, PPID_AT = 3, 136, 4   # sys/proc_info.h: struct proc_bsdinfo, pbi_ppid is the fifth uint32


def _darwin():
    lib = ctypes.CDLL("/usr/lib/libproc.dylib")

    def read(pid):
        buf = (ctypes.c_uint32 * (BSDINFO_SIZE // 4))()
        n = lib.proc_pidinfo(pid, PROC_PIDTBSDINFO, ctypes.c_uint64(0), buf, BSDINFO_SIZE)
        return buf[PPID_AT] if n == BSDINFO_SIZE else 0
    return read


def _linux():
    def read(pid):
        with open(f"/proc/{pid}/stat", encoding="utf-8", errors="replace") as f:
            return int(f.read().rpartition(")")[2].split()[1])   # the name in parentheses may hold spaces and parentheses
    return read


def _ps(pid):
    out = subprocess.run(["ps", "-o", "ppid=", "-p", str(pid)], capture_output=True, text=True, timeout=5).stdout
    return int(out.strip() or 0)


def _pick():
    try:
        read = {"darwin": _darwin, "linux": _linux}[sys.platform]()
        if read(os.getpid()) == os.getppid():
            return read
    except (KeyError, OSError, ValueError, IndexError, AttributeError):
        pass
    return _ps


_read = _pick()


def parent(pid):
    """The parent's pid; 0 when there is none, the process is gone or it cannot be read."""
    try:
        return _read(pid)
    except (OSError, ValueError, IndexError, OverflowError, ctypes.ArgumentError, subprocess.SubprocessError):
        return 0


def runs_under(pid, top, parent=parent):
    """pid is top or a descendant of it. False when a parent on the way cannot be read."""
    seen = set()
    while isinstance(pid, int) and not isinstance(pid, bool) and pid > 0 and pid not in seen:
        if pid == top:
            return True
        seen.add(pid)
        pid = parent(pid)
    return False
