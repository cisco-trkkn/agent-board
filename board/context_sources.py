#!/usr/bin/env python3
"""context_sources: where a shared-context entry came from (spec: docs/superpowers/specs/2026-12-04-context-provenance-design.md).

A --source ref (commit, report line, session line or the user's words) becomes a redacted excerpt of at most MAX_LINES
lines, kept under a 6-character id in <project>.sources.jsonl beside the context file, one JSON record per line:
  {"id", "kind", "ref", "excerpt", "added_at"}

capture() reads the evidence, make_record() gives it an id (the same evidence keeps its id), append() stores it (the
caller holds context.locked(project)), and recall_text() prints a record with a check that its evidence is still there.
"""
import base64
import glob
import hashlib
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))  # python3 -I does not add the script dir
import context, redact  # noqa: E402,E401

MAX_LINES = 40
ID_RE = re.compile(r"[a-z2-7]{6}")
REF_FORMS = ('commit:<sha> | report:<path>[:<line>] | session:<session id>:<line> | '
             'user:<YYYY-MM-DD> (with --words "<the user\'s words>")')

_REFS = {
    "commit": re.compile(r"(?P<sha>[0-9a-f]{4,40})"),
    "report": re.compile(r"(?P<path>.+?)(?::(?P<line>\d+))?"),
    "session": re.compile(r"(?P<sid>[A-Za-z0-9_-]+):(?P<line>\d+)"),
    "user": re.compile(r"(?P<date>\d{4}-\d{2}-\d{2})"),
}


def sources_path(project):
    return context.context_path(project).with_name(f"{project}.sources.jsonl")


def parse_ref(ref):
    """(kind, parts) for one of the REF_FORMS; ValueError naming them otherwise."""
    bad = ValueError(f"bad source {ref!r}; one of: {REF_FORMS}")
    kind, _, rest = str(ref).partition(":")
    m = _REFS[kind].fullmatch(rest) if kind in _REFS else None
    if not m:
        raise bad
    parts = m.groupdict()
    if parts.get("line") is not None:
        parts["line"] = int(parts["line"])
        if parts["line"] < 1:
            raise bad
    if kind == "user":
        try:
            time.strptime(parts["date"], "%Y-%m-%d")
        except ValueError:
            raise bad
    return kind, parts


def excerpt_at(text, line):
    """The 1-based `line` of `text` plus the following lines that start with whitespace and are not blank."""
    lines = text.split("\n")   # not splitlines(): line numbers count newlines only
    if text.endswith("\n"):
        lines.pop()
    if not 1 <= line <= len(lines):
        raise ValueError(f"line {line} is past the end ({len(lines)} lines)")
    if not lines[line - 1].strip():
        raise ValueError(f"line {line} is blank")
    end = line
    while end < len(lines) and lines[end][:1].isspace() and lines[end].strip():
        end += 1
    return "\n".join(lines[line - 1:end])


def _git(cwd, *args):
    try:
        return subprocess.run(["git", "-C", str(cwd or "."), *args], capture_output=True, encoding="utf-8",
                              errors="replace", timeout=30)
    except (OSError, subprocess.SubprocessError) as e:
        raise ValueError(f"git failed: {e}")


def _report_path(path, cwd):
    return (Path(cwd or ".") / Path(path).expanduser()).resolve()


def _transcript(sid, home):
    base = Path(home or os.environ.get("CLAUDE_CONFIG_DIR") or Path.home() / ".claude")
    found = sorted(glob.glob(os.path.join(glob.escape(str(base)), "projects", "*", f"{sid}.jsonl")))
    return Path(found[0]) if found else None


def _texts(blocks):
    return [str(b.get("text") or "") for b in blocks if isinstance(b, dict) and b.get("type") == "text"]


def _message_text(content):
    """A string content as it is; else its text blocks; else what its tool_result blocks returned."""
    if isinstance(content, str):
        return content
    if not isinstance(content, list):
        return ""
    texts = _texts(content)
    if not texts:
        for b in content:
            if isinstance(b, dict) and b.get("type") == "tool_result":
                c = b.get("content")
                texts += [c] if isinstance(c, str) else _texts(c) if isinstance(c, list) else []
    return "\n".join(texts)


def _session_text(sid, line, home):
    p = _transcript(sid, home)
    if not p:
        raise ValueError(f"no transcript for session {sid}")
    with open(p, encoding="utf-8", errors="replace", newline="\n") as f:
        for n, raw in enumerate(f, 1):
            if n == line:
                break
        else:
            raise ValueError(f"line {line} is past the end of {p}")
    try:
        row = json.loads(raw)
        if row.get("type") == "attachment":   # a message typed or sent mid-turn: queued_command rows carry its prompt
            a = row["attachment"]
            if a["type"] == "queued_command" and isinstance(a.get("prompt"), str):
                return a["prompt"]
            raise ValueError(f"no message on line {line} of {p}")
        content = row["message"]["content"]
    except (ValueError, KeyError, TypeError, AttributeError):
        raise ValueError(f"no message on line {line} of {p}")
    return _message_text(content)


def capture(ref, words=None, cwd=None, home=None):
    """(kind, normalised ref, redacted excerpt) for a --source ref; ValueError when its evidence cannot be read."""
    kind, parts = parse_ref(ref)
    if kind == "commit":
        r = _git(cwd, "rev-parse", "--verify", "--quiet", parts["sha"] + "^{commit}")
        if r.returncode:
            raise ValueError(f"commit {parts['sha']} not found in {Path(cwd or '.').resolve()}")
        full = r.stdout.strip()
        ref = f"commit:{full}"
        text = _git(cwd, "show", "-s", "--format=%H %s", full).stdout + _git(cwd, "show", "--stat", "--format=", full).stdout
    elif kind == "report":
        p = _report_path(parts["path"], cwd)
        try:
            text = p.read_text(encoding="utf-8", errors="replace")
        except OSError as e:
            raise ValueError(f"cannot read report {p}: {e.strerror}")
        ref = f"report:{p}"
        text = redact.mask_pem_lines(text)   # before any cut: a line from inside a key is not recognised on its own
        if parts["line"] is not None:
            text = excerpt_at(text, parts["line"])
            ref += f":{parts['line']}"
    elif kind == "session":
        text = _session_text(parts["sid"], parts["line"], home)
        ref = f"session:{parts['sid']}:{parts['line']}"
    else:
        text = words or ""
        ref = f"user:{parts['date']}"
    # redact before the cap: a private-key block is only recognised with its first line
    text = redact.redact_text(text.encode("utf-8", "replace").decode("utf-8"))
    excerpt = "\n".join(text.split("\n")[:MAX_LINES]).rstrip()
    if not excerpt:
        hint = ' (give --words "<the user\'s words>")' if kind == "user" else ""
        raise ValueError(f"nothing to capture from {ref}{hint}")
    return kind, ref, excerpt


def load(project):
    """Every record in the sources file; lines that are not a JSON object with an id are skipped."""
    p = sources_path(project)
    if not p.is_file():
        return []
    out = []
    for line in p.read_text(encoding="utf-8", errors="replace").split("\n"):
        try:
            r = json.loads(line)
        except ValueError:
            continue
        if isinstance(r, dict) and "id" in r:
            out.append(r)
    return out


def new_id(kind, ref, excerpt, taken, n=0):
    while True:
        h = hashlib.sha1(f"{kind}\0{ref}\0{excerpt}\0{n}".encode()).digest()
        rid = base64.b32encode(h).decode().lower()[:6]
        if rid not in taken:
            return rid
        n += 1


def make_record(records, kind, ref, excerpt, now=None):
    """(id, new record), or (id, None) when `records` already holds this evidence."""
    for r in records:
        if (r.get("kind"), r.get("ref"), r.get("excerpt")) == (kind, ref, excerpt):
            return r["id"], None
    rid = new_id(kind, ref, excerpt, {r.get("id") for r in records})
    at = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() if now is None else now))
    return rid, {"id": rid, "kind": kind, "ref": ref, "excerpt": excerpt, "added_at": at}


def append(project, recs):
    """Add `recs` to the sources file. The caller holds context.locked(project); this takes no lock."""
    if not recs:
        return
    p = sources_path(project)
    p.parent.mkdir(parents=True, exist_ok=True)
    data = "".join(json.dumps(r, ensure_ascii=False) + "\n" for r in recs).encode("utf-8")
    with open(p, "a+b") as f:
        if f.seek(0, os.SEEK_END):
            f.seek(-1, os.SEEK_END)
            if f.read(1) != b"\n":   # a write that was cut short must not swallow the next record
                data = b"\n" + data
        f.write(data)


def live(rec, cwd=None, home=None):
    """One line saying whether the record's evidence is still there; None for the user's words."""
    kind, parts = parse_ref(rec["ref"])
    if kind == "commit":
        ok = _git(cwd, "cat-file", "-e", parts["sha"] + "^{commit}").returncode == 0
        return "live: commit present" if ok else "live: commit not in this repo"
    if kind == "report":
        return "live: file present" if _report_path(parts["path"], cwd).is_file() else "live: file gone"
    if kind == "session":
        return "live: transcript present" if _transcript(parts["sid"], home) else "live: transcript gone"
    return None


def recall_text(project, rid, cwd=None, home=None):
    """(text, 0) for a stored id, ("", 1) for an unknown one."""
    for r in load(project):
        if r["id"] == rid:
            lines = [f"src:{rid}  {r['kind']}  {r['ref']}", f"captured: {r['added_at']}", r["excerpt"]]
            status = live(r, cwd, home)
            return "\n".join(lines + ([status] if status else [])), 0
    return "", 1
