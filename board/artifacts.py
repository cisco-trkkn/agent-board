"""artifacts: the session artifact manifest written by claude/hooks/artifact-register.sh.

summary() for the board's panel, read() of allowlisted files only, save() with a hash check,
and CommentQueue: plan comments typed into the lead's pane, never while it shows a prompt.
"""
import hashlib
import re
import json
import os
import shutil
import subprocess
import sys
import threading
import time
import uuid
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import tc_env  # noqa: E402

HOOK = Path(__file__).resolve().parent.parent / "claude" / "hooks" / "artifact-register.sh"


def state_dir():
    return tc_env.state_dir()


def jsonl(path):
    try:
        lines = Path(path).read_text().splitlines()
    except FileNotFoundError:
        return []
    out = []
    for line in lines:
        try:
            out.append(json.loads(line))
        except ValueError:
            pass
    return out


def entries(project):
    return jsonl(state_dir() / f"artifacts-{project}.jsonl")


def lineage(project):
    return jsonl(tc_env.lineage_dir() / f"{project}.jsonl")


def _is_mark(e):
    """A dismiss/restore line from the board, not a write by an agent."""
    return "dismissed" in e and "kind" not in e


def _moved(project):
    """Paths whose latest manifest entry is a move to another project."""
    gone = set()
    for e in entries(project):
        if _is_mark(e):
            continue
        key = e.get("url") or e.get("path")
        if not key:
            continue
        if e.get("moved_to"):
            gone.add(key)
        else:
            gone.discard(key)
    return gone


SECTION_OF = {"plan": "plans", "spec": "specs", "doc": "docs", "published": "docs"}
SECTIONS = ("plans", "specs", "docs", "other")


def _sections(items, active):
    """Items (newest write first) split by type; plans re-sorted newest registered first; the pinned plan left out."""
    out = {n: [] for n in SECTIONS}
    for it in items:
        if it["path"] == active and not it["url"]:
            continue
        out[SECTION_OF.get(it["kind"], "other")].append(it)
    out["plans"].sort(key=lambda i: i["first_ts"], reverse=True)
    return [{"name": n, "items": [i["url"] or i["path"] for i in out[n]]} for n in SECTIONS if out[n]]


def summary(project):
    by, hidden = {}, {}
    gone = _moved(project)
    for e in entries(project):
        key = e.get("url") or e.get("path")
        if not key or key in gone or e.get("moved_to"):
            continue
        if _is_mark(e):   # dismiss/restore: the latest line of a key decides, a later write lifts a dismissal
            hidden[key] = bool(e["dismissed"])
            continue
        hidden[key] = False
        it = by.setdefault(key, {"path": e.get("path", ""), "kind": e.get("kind", "other"), "url": e.get("url", ""), "title": "", "history": []})
        it["history"].append({k: e.get(k) for k in ("ts", "agent", "hash", "epoch")})
        if e.get("title"):
            it["title"] = e["title"]
    items = []
    for it in by.values():
        it["latest"] = it["history"][-1]
        it["first_ts"] = it["history"][0]["ts"] or 0
        items.append(it)
    items.sort(key=lambda i: i["latest"]["ts"] or 0, reverse=True)
    lin = lineage(project)
    epoch = len(lin)
    plans = [i for i in items if i["kind"] == "plan"]
    # a worker's plan in its own worktree must not take the pin: prefer the lead's plans, then this epoch, then the newest
    lead = [i for i in plans if i["latest"].get("agent") in ("claude", "you") or "/.claude/worktrees/" not in i["path"]]
    plans = [i for i in lead if (i["latest"].get("epoch") or 0) == epoch] or lead   # no lead plan: no pin
    active = plans[0]["path"] if plans else None
    for i in items:
        i["dismissed"] = bool(hidden.get(i["url"] or i["path"])) and not (i["path"] == active and not i["url"])
    shown = [i for i in items if not i["dismissed"]]
    return {"epoch": len(lin), "lineage": lin, "items": items,
            "active_plan": active,
            "sections": _sections(shown, active),
            "dismissed": [i["url"] or i["path"] for i in items if i["dismissed"]],
            "started_from": lin[-1].get("doc") if lin else None}


def _sha(data):
    return hashlib.sha256(data).hexdigest()


def read(project, path):
    if path in _moved(project) or not any(e.get("path") == path and not e.get("url") and not _is_mark(e) for e in entries(project)):
        raise FileNotFoundError(path)
    data = Path(path).read_bytes()
    return {"path": path, "text": data.decode("utf-8", "replace"), "hash": _sha(data)}


class Conflict(Exception):
    def __init__(self, current):
        super().__init__("the file changed since you loaded it")
        self.current = current


def save(project, path, base_hash, text):
    cur = read(project, path)  # also the allowlist check
    if cur["hash"] != base_hash:
        raise Conflict(cur)
    p = Path(path)
    tmp = p.with_name(f".{p.name}.tmux-dash.tmp")
    tmp.write_text(text)
    os.replace(tmp, p)
    subprocess.run([str(HOOK), "--path", path, "--agent", "you", "--project", project, "--session", ""],
                   capture_output=True, timeout=10, env={**os.environ, "TC_STATE": str(state_dir())})
    return read(project, path)


DOC_DIRS = ("docs/superpowers/plans/", "docs/superpowers/specs/")


def move(project, path, target, source_repo, target_repo):
    """Move a plan or spec (and its .tasks.json) to the same path in another project's repo.
    No git commands: both repos are left with the change uncommitted."""
    if target == project:
        raise ValueError("the document is already in that project")
    if path in _moved(project) or not any(e.get("path") == path and not e.get("url") and not _is_mark(e) for e in entries(project)):
        raise FileNotFoundError(path)
    rel = os.path.relpath(path, source_repo)
    if not rel.startswith(DOC_DIRS) or any("/.claude/worktrees/" in f"{p}/" for p in (path, source_repo, target_repo)):
        raise ValueError("only plans and specs under docs/superpowers/ in the project's own checkout can move")
    src, dst = Path(path), Path(target_repo) / rel
    side, dside = Path(f"{src}.tasks.json"), Path(f"{dst}.tasks.json")
    for p in (dst, dside) if side.exists() else (dst,):
        if p.exists():
            raise ValueError(f"{p} already exists in {target}")
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.move(str(src), str(dst))
    if side.exists():
        try:
            shutil.move(str(side), str(dside))
        except OSError:
            shutil.move(str(dst), str(src))   # put the document back: nothing moved, nothing recorded
            raise
    with open(state_dir() / f"artifacts-{project}.jsonl", "a") as f:
        f.write(json.dumps({"ts": time.time(), "path": path, "moved_to": str(dst), "agent": "you"}) + "\n")
    try:   # best-effort: the move is already recorded even if the register hook is slow or missing
        subprocess.run([str(HOOK), "--path", str(dst), "--agent", "you", "--project", target, "--session", ""],
                       capture_output=True, timeout=10, env={**os.environ, "TC_STATE": str(state_dir())})
    except (subprocess.TimeoutExpired, OSError):
        pass
    return f"moved {rel} to {target}; commit it in both repos"


def _mark(project, keys, dismissed):
    now = time.time()
    with open(state_dir() / f"artifacts-{project}.jsonl", "a") as f:
        for k in keys:
            f.write(json.dumps({"ts": now, ("url" if re.match(r"https?://", k) else "path"): k,
                                "dismissed": dismissed, "agent": "you"}) + "\n")


def dismiss(project, keys, dismissed=True):
    """Hide (or restore) items in the panel. Only the manifest changes, never a file. The pinned plan can't be hidden."""
    s = summary(project)
    known = {i["url"] or i["path"] for i in s["items"]}
    keys = list(dict.fromkeys(keys))
    for k in keys:
        if k not in known:
            raise FileNotFoundError(k)
    if dismissed and s["active_plan"] in keys:
        raise ValueError("the pinned plan can't be dismissed")
    _mark(project, keys, bool(dismissed))
    return len(keys)


def dismiss_session(project, epoch):
    """Dismiss every shown, unpinned item whose latest write is from this session (epoch)."""
    s = summary(project)
    keys = [i["url"] or i["path"] for i in s["items"]
            if not i["dismissed"] and (i["latest"].get("epoch") or 0) == epoch and not (i["path"] == s["active_plan"] and not i["url"])]
    _mark(project, keys, True)
    return len(keys)


def _flat(s, limit):
    return " ".join(re.sub(r"[\x00-\x1f\x7f]", " ", str(s or "")).split())[:limit]


class CommentQueue:
    """Plan comments and plain [Board] lines (agent-control requests) waiting for the lead, per session. Delivered by typing one line into the claude pane."""

    def __init__(self):
        self._lock = threading.Lock()
        self._items = {}

    def add(self, sess, path, anchor, quote, note):
        note = _flat(note, 2000)
        if not note:
            raise ValueError("write a note")
        c = {"id": uuid.uuid4().hex[:8], "path": path, "anchor": _flat(anchor, 80), "quote": _flat(quote, 200),
             "note": note, "ts": time.time()}
        with self._lock:
            self._items.setdefault(sess, []).append(c)
        return c

    def drop_discord(self, sess):
        """Take out the waiting lines a Discord click or reaction made -> their texts."""
        with self._lock:
            items = self._items.get(sess, [])
            self._items[sess] = [c for c in items if not c.get("discord")]
            if not self._items[sess]:
                del self._items[sess]
        return [c["text"] for c in items if c.get("discord")]

    def add_line(self, sess, text, discord=False):
        """Queue one literal line for the lead (board requests). A line already waiting is not queued twice."""
        text = _flat(text, 2000)
        if not text:
            raise ValueError("empty line")
        with self._lock:
            items = self._items.setdefault(sess, [])
            for c in items:
                if c.get("text") == text:
                    return c
            c = {"id": uuid.uuid4().hex[:8], "text": text, "ts": time.time(), **({"discord": True} if discord else {})}
            items.append(c)
        return c

    def pending(self, sess):
        with self._lock:
            return list(self._items.get(sess, []))

    @staticmethod
    def line(c):
        if "text" in c:
            return c["text"]
        where = f" § {c['anchor']}" if c["anchor"] else ""
        quote = f' "{c["quote"]}"' if c["quote"] else ""
        return f"[Plan comment] {_flat(Path(c['path']).name, 120)}{where}:{quote} — {c['note']}"

    def deliver(self, sess, pane, kind, status, send, input_has_text=None):
        """send(pane, text) types text + Enter. Holds everything while the lead shows a prompt or is not running."""
        if kind != "claude" or status == "waiting":
            return 0
        if input_has_text and input_has_text(pane):   # never glue a comment onto what the user is typing
            return 0
        with self._lock:
            items = self._items.pop(sess, [])
        for n, c in enumerate(items):
            try:
                send(pane, self.line(c))
            except Exception:
                with self._lock:
                    self._items[sess] = items[n:] + self._items.get(sess, [])
                return n
        return len(items)
