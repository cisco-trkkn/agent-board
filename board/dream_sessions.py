#!/usr/bin/env python3
"""dream_sessions: the lead transcripts the nightly condense reads (spec 2026-12-11-nightly-transcript-observer-design.md).

select() picks this project's lead sessions whose transcript changed since `since`; extract() keeps the messages that
carry the lead's and the user's words; write_inputs() writes them as inputs/sessions/<session id>.md, one line per
message, `L<jsonl line>: <role>: <text>`, newest first under a byte cap. Pure file reads: no model, no network."""
import calendar
import json
import re
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import redact  # noqa: E402

CAP = 200 * 1024        # bytes of message lines (`L…`) a night, all sessions together; headings and cut lines are extra
FIRST_RUN_DAYS = 3      # how far back the first night with transcripts reads
HEAD_LINES = 50         # rows read to classify a transcript
LINE_RE = re.compile(r"^L(\d+): ")
_CHANNEL = re.compile(r"<channel\b[^>]*>\n?(.*?)\n?</channel>", re.S)
_DROP = ("[Engine]", "[Watch]")


def is_lead(path):
    """False for a teammate's transcript (any head row carries agentName) or a headless `claude -p` run
    (entrypoint sdk-cli); True otherwise, also for an unreadable head (the extractor then finds nothing)."""
    try:
        with open(path, "rb") as f:
            for i, raw in enumerate(f):
                if i >= HEAD_LINES:
                    break
                try:
                    d = json.loads(raw)
                except ValueError:
                    continue
                if isinstance(d, dict) and ("agentName" in d or d.get("entrypoint") == "sdk-cli"):
                    return False
    except OSError:
        return False
    return True


def select(tdir, since, extra_ids=()):
    """Paths of lead transcripts in tdir (top level only) modified after `since` (epoch seconds): every *.jsonl
    there, plus `extra_ids` (lineage and live-lead session ids), each kept only when is_lead()."""
    tdir = Path(tdir)
    if not tdir.is_dir():
        return []
    cands = set(tdir.glob("*.jsonl")) | {tdir / f"{sid}.jsonl" for sid in extra_ids if sid}
    out = []
    for p in sorted(cands):
        try:
            if p.stat().st_mtime <= since:
                continue
        except OSError:
            continue
        if is_lead(p):
            out.append(p)
    return out


def _origin(d):
    o = d.get("origin")
    if not isinstance(o, dict) and isinstance(d.get("attachment"), dict):
        o = d["attachment"].get("origin")
    return o.get("kind") if isinstance(o, dict) else None


def _user_text(kind, text):
    """(role, text) for a message from the user, or None."""
    if kind == "channel":
        inner = "\n".join(m.strip() for m in _CHANNEL.findall(text)) or text
        return "user (Discord)", inner
    if kind == "human":
        if text.startswith(_DROP):
            return None
        if text.startswith("[Discord] missed while offline"):
            return "user (Discord)", text
        return "user", text
    return None


def kept(d):
    """(role, raw text) of a transcript row worth reading, else None. Kept: the lead's text blocks; what the user typed
    or sent from Discord (user rows and queued_command attachments); AskUserQuestion answers."""
    if not isinstance(d, dict) or d.get("isSidechain"):
        return None
    t = d.get("type")
    m = d.get("message") if isinstance(d.get("message"), dict) else {}
    c = m.get("content")
    if t == "assistant":
        if m.get("model") == "<synthetic>" or not isinstance(c, list):
            return None
        text = "\n".join(b["text"] for b in c if isinstance(b, dict) and b.get("type") == "text"
                         and isinstance(b.get("text"), str))
        return ("assistant", text) if text.strip() else None
    if t == "user":
        r = d.get("toolUseResult")
        if isinstance(r, dict) and "answers" in r and isinstance(c, list):
            parts = []
            for b in c:
                if isinstance(b, dict) and b.get("type") == "tool_result":
                    v = b.get("content")
                    parts += [v] if isinstance(v, str) else [x.get("text", "") for x in v if isinstance(x, dict)] \
                        if isinstance(v, list) else []
            text = "\n".join(parts)
            return ("user (answer)", text) if text.strip() else None
        if isinstance(c, list):
            if any(isinstance(b, dict) and b.get("type") == "tool_result" for b in c):
                return None
            c = "\n".join(b["text"] for b in c if isinstance(b, dict) and b.get("type") == "text"
                          and isinstance(b.get("text"), str))
        if not isinstance(c, str) or not c.strip():
            return None
        kind = _origin(d)
        if kind == "human" and d.get("isMeta"):
            return None
        return _user_text(kind, c)
    if t == "attachment":
        a = d.get("attachment")
        if isinstance(a, dict) and a.get("type") == "queued_command" and isinstance(a.get("prompt"), str) \
                and a["prompt"].strip():
            return _user_text(_origin(d), a["prompt"])
    return None


def clean(text):
    """Redacted (PEM lines masked over the whole message first, then redact_text) and folded onto one line."""
    text = text.encode("utf-8", "replace").decode("utf-8")   # a lone surrogate would fail the UTF-8 write
    text = redact.redact_text(redact.mask_pem_lines(text))
    return " ⏎ ".join(l.strip() for l in text.split("\n") if l.strip())


def extract(path, after=0, not_before=""):
    """([(jsonl line, timestamp, role, one-line text)], last line number). Only lines after `after`, and only rows whose
    timestamp is not before `not_before` (an ISO string; "" keeps all)."""
    msgs, n = [], 0
    try:
        with open(path, "rb") as f:
            for n, raw in enumerate(f, 1):
                if n <= after:
                    continue
                try:
                    d = json.loads(raw.decode("utf-8", "replace"))
                except ValueError:
                    continue
                k = kept(d)
                if not k:
                    continue
                ts = d.get("timestamp") if isinstance(d.get("timestamp"), str) else ""
                if not ts and isinstance(d.get("attachment"), dict):
                    ts = str(d["attachment"].get("timestamp") or "")
                if not_before and ts and ts < not_before:
                    continue
                text = clean(k[1])
                if text:
                    msgs.append((n, ts, k[0], text))
    except OSError:
        return [], after
    return msgs, max(n, after)


def write_inputs(out_dir, sessions, cap=CAP):
    """Write <out_dir>/<sid>.md for each sid in `sessions` ({sid: [(line, ts, role, text)]}) that keeps a message.
    The newest messages across all sessions are kept until `cap` bytes; a session that lost older messages ends with a
    `[cut: …]` line. A `## <YYYY-MM-DD>` line goes before the first message of each day. -> {sid: kept count}."""
    rows = sorted(((ts, sid, ln, role, text) for sid, ms in sessions.items() for ln, ts, role, text in ms), reverse=True)
    keep, used, cut = {}, 0, {}
    for i, (ts, sid, ln, role, text) in enumerate(rows):
        line = f"L{ln}: {role}: {text}\n"
        size = len(line.encode("utf-8"))
        if used + size > cap:
            # the rows are newest first: nothing after the first one that does not fit may be kept
            for _ts, rsid, _ln, _role, _text in rows[i:]:
                cut[rsid] = cut.get(rsid, 0) + 1
            break
        used += size
        keep.setdefault(sid, []).append((ln, ts, line))
    out_dir = Path(out_dir)
    for sid, items in keep.items():
        items.sort()
        out, day = [f"# session {sid}\n"], None
        for ln, ts, line in items:
            if ts[:10] != day:
                day = ts[:10]
                out.append(f"## {day or 'undated'}\n")
            out.append(line)
        if cut.get(sid):
            out.append(f"[cut: {cut[sid]} older message(s) left out, over the nightly cap of {cap} bytes]\n")
        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / f"{sid}.md").write_text("".join(out), encoding="utf-8")
    return {sid: len(v) for sid, v in keep.items()}


def jsonl_line(md_path, n):
    """The JSONL line number that line `n` of an inputs/sessions file stands for; ValueError for a line that is not
    a message line (a heading, the cut line, blank, past the end)."""
    lines = Path(md_path).read_text(encoding="utf-8", errors="replace").split("\n")
    if not 1 <= n <= len(lines):
        raise ValueError(f"line {n} is past the end")
    m = LINE_RE.match(lines[n - 1])
    if not m:
        raise ValueError(f"line {n} is not a message line")
    return int(m.group(1))


def since_of(state, now):
    """Epoch seconds the night reads from: dream.json's last_run once a night has read sessions (`session_lines`
    is there), else FIRST_RUN_DAYS back."""
    if isinstance(state.get("session_lines"), dict):
        try:
            return calendar.timegm(time.strptime(state.get("last_run"), "%Y-%m-%dT%H:%M:%SZ"))
        except (TypeError, ValueError):
            pass
    return now - FIRST_RUN_DAYS * 86400


def signature(tdir, since):
    """[(file name, size, mtime_ns)] of the transcripts select() picks: the skip digest's share of the sessions."""
    out = []
    for p in select(tdir, since):
        try:
            st = p.stat()
        except OSError:
            continue
        out.append((p.name, st.st_size, st.st_mtime_ns))
    return out


def gather(tdir, state, now, extra_ids=()):
    """Read the sessions for one night. state is dream.json (`last_run`, `session_lines`: {sid: last JSONL line read}).
    -> ({sid: messages}, {sid: last line now}) for every selected session, also those that kept nothing."""
    since = since_of(state, now)
    lines = state.get("session_lines") if isinstance(state.get("session_lines"), dict) else {}
    not_before = time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(since))
    msgs, marks = {}, {}
    for p in select(tdir, since, extra_ids):
        sid = p.name[:-6]
        after = lines.get(sid, 0)
        ms, end = extract(p, after if isinstance(after, int) and not isinstance(after, bool) else 0, not_before)
        marks[sid] = end
        if ms:
            msgs[sid] = ms
    return msgs, marks
