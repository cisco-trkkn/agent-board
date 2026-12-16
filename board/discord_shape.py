"""discord_shape: one Discord message shape (spec docs/superpowers/specs/2026-12-15-s4-a-discord-formatter-design.md).

The rules live in config/discord-shape/rules.json; engine/lib/discord/shape.js implements the same functions, and both pass
every case of config/discord-shape/examples.json. Stdlib only and no board imports: the reply hook loads this file with
`python3 -I`. Lengths count code points. The shape functions are pure; the reply check's refusal count (and the sent log)
write under state_base().
format(fields) -> {body, thread_parts, files: [{name, text}]}; fit(text, kind) -> the same; check(text, caps=, files=) ->
{ok, problems: [{code, message}]}; split(text, n) -> parts; spill(text, limit) -> {body, overflow}."""
import hashlib
import json
import os
import re
import time
from pathlib import Path

RULES = json.loads((Path(__file__).resolve().parent.parent / "config" / "discord-shape" / "rules.json").read_text(encoding="utf-8"))
ICONS = list(RULES["icons"].values())
BULLET_RE = re.compile(r"^\s*(?:[•*-]|\d{1,2}[.)])\s+")
FENCE_RE = re.compile(r"^\s*```")


def _flat(s):
    return re.sub(r"\s+", " ", "" if s is None else str(s)).strip()


def _has_icon(line):
    return any(line.startswith(i) for i in ICONS)


def clip(s, n):
    """(s, False) within n code points; else (the words that fit + '…', True)."""
    if len(s) <= n:
        return s, False
    cut = n - 1
    sp = s[:cut].rfind(" ")
    if sp > n / 2:
        cut = sp
    return s[:cut].rstrip() + "…", True


def split(text, n):
    """Parts of at most n code points, at line boundaries; a code fence open at a cut is closed and reopened."""
    parts, cur, open_ = [], [], False
    for line in str(text).split("\n"):
        pieces = [line[i:i + n - 8] for i in range(0, max(len(line), 1), n - 8)]
        for k, piece in enumerate(pieces):
            if cur and len("\n".join(cur)) + 1 + len(piece) > n - 4:
                parts.append("\n".join(cur + (["```"] if open_ else [])))
                cur = ["```"] if open_ else []
            cur.append(piece)
            if FENCE_RE.match(piece):
                open_ = not open_
            if k < len(pieces) - 1:   # a hard-split line: each piece but the last ends its part
                parts.append("\n".join(cur + (["```"] if open_ else [])))
                cur = ["```"] if open_ else []
    if cur and not (len(cur) == 1 and cur[0] == "```" and parts):
        parts.append("\n".join(cur))
    return parts


def check(text, caps="reply", files=None):
    c = RULES["post" if caps == "post" else "reply"]
    t = re.sub(r"\s+\Z", "", ("" if text is None else str(text)).replace("\r\n", "\n"))
    problems = []

    def add(code, message):
        problems.append({"code": code, "message": message})

    if not t.strip():
        if not files:
            add("empty", "the reply is empty: write line 1 (icon, subject, outcome)")
        return {"ok": not problems, "problems": problems}
    lines = t.split("\n")
    nonblank = [l for l in lines if l.strip()]
    if len(nonblank) <= RULES["reply"]["short_max_lines"] and len(t) <= RULES["reply"]["short_max_chars"]:
        return {"ok": True, "problems": problems}
    blocks, in_code, prose = [], None, []
    for i, l in enumerate(lines):
        if FENCE_RE.match(l):
            if in_code:
                blocks.append(in_code)
                in_code = None
            else:
                in_code = {"at": i + 1, "lines": []}
            continue
        if in_code:
            if l.strip():
                in_code["lines"].append(l)
            continue
        prose.append((i + 1, l))
    icons = RULES["icons"]
    first = nonblank[0].strip()
    if not _has_icon(first):
        add("icon", f"line 1 must start with a kind icon ({icons['needs_you']} needs you, {icons['done']} done, {icons['failed']} failed, {icons['info']} info), then the subject and the outcome")
    if first.startswith(icons["needs_you"]) and not (nonblank[1] if len(nonblank) > 1 else "").strip().startswith("**"):
        add("ask", "line 2 must say in bold what you need from the user (**…**)")
    total = len(t)
    if total > c["max_chars"]:
        add("length", f"{total} characters, the cap is {c['max_chars']}: move the detail into a .md file and attach it with files")
    bullets = sum(1 for _, l in prose if BULLET_RE.match(l))
    if bullets > c["max_bullets"]:
        add("bullets", f"{bullets} bullets, the cap is {c['max_bullets']}: keep the {c['max_bullets']} that matter, move the rest into an attached .md file")
    para, paras = None, []
    for n, l in prose:
        if not l.strip() or BULLET_RE.match(l):
            para = None
            continue
        if para is None:
            para = {"at": n, "lines": 0}
            paras.append(para)
        para["lines"] += max(1, -(-len(l) // RULES["wrap_chars"]))
    for p in paras:
        if p["lines"] > c["max_paragraph_lines"]:
            add("paragraph", f"the paragraph at line {p['at']} runs {p['lines']} lines, the cap is {c['max_paragraph_lines']}: split it into bullets or move it into an attached .md file")
    shown = sum(1 for _, l in prose if l.strip()) + len(blocks)
    if shown > c["max_lines"]:
        add("lines", f"{shown} lines, the cap is {c['max_lines']}: move the detail into an attached .md file")
    if in_code:
        add("code_open", f"the code block at line {in_code['at']} is not closed")
    long_code = next((b for b in blocks if len(b["lines"]) > 1), None)
    if len(blocks) > 1 or long_code:
        b = long_code or blocks[1]
        add("code", f"the code block at line {b['at']} holds {len(b['lines'])} lines ({len(blocks)} blocks): only one single-line command may be in a code block; move the rest into an attached .md file")
    return {"ok": not problems, "problems": problems}


def format(fields):   # noqa: A001 -- the spec's name
    P = RULES["post"]
    fields = fields or {}
    icon = RULES["icons"].get(fields.get("kind")) or RULES["icons"]["info"]
    subject, outcome = _flat(fields.get("subject")), _flat(fields.get("outcome"))
    full = []
    head, over = clip(f"{icon} {subject}: {outcome}" if subject and outcome else f"{icon} {subject or outcome}", P["max_head_chars"])
    if over:
        full.append(outcome)
    lines = [head]
    ask = _flat(fields.get("ask")) or (RULES["default_ask"] if fields.get("kind") == "needs_you" else "")   # a needs-you post always says what it needs
    if ask:
        a, o = clip(ask, P["max_head_chars"] - 4)
        if o:
            full.append(ask)
        lines.append(f"**{a}**")
    allb = [b for b in (_flat(x) for x in (fields.get("bullets") or [])) if b]
    shown, moved = [], allb[P["max_bullets"]:]
    for b in allb[:P["max_bullets"]]:
        c, o = clip(b, P["max_bullet_chars"])
        if o:
            full.append(b)
        shown.append(c)
    command = []
    cmd = ("" if fields.get("command") is None else str(fields.get("command"))).strip()
    if cmd:
        if "\n" in cmd or len(cmd) > P["max_command_chars"] or "```" in cmd:
            full.append(cmd)
        else:
            command = ["```", cmd, "```"]
    given = ("" if fields.get("detail") is None else str(fields.get("detail"))).strip()

    def has_detail():
        return bool(full or moved or given)

    def build(with_detail):
        return "\n".join(lines + [RULES["bullet"] + b for b in shown] + command + ([RULES["detail_line"]] if with_detail else []))

    while shown and len(build(has_detail())) > P["max_chars"]:
        moved.insert(0, shown.pop())
    body = build(has_detail())
    if not has_detail():
        return {"body": body, "thread_parts": [], "files": []}
    detail = "\n".join(full + [RULES["bullet"] + b for b in moved] + ([given] if given else []))
    return {"body": body, "thread_parts": split(detail, RULES["part_chars"]), "files": [{"name": RULES["detail_name"], "text": detail + "\n"}]}


def fit(text, kind):
    t = ("" if text is None else str(text)).replace("\r\n", "\n").strip()
    icon = RULES["icons"].get(kind) or RULES["icons"]["info"]
    shaped = t if _has_icon(t) else f"{icon} {t}"
    if check(shaped, caps="post")["ok"]:
        return {"body": shaped, "thread_parts": [], "files": []}
    head, *rest = t.split("\n")
    known = next((i for i in ICONS if head.startswith(i)), None)
    k = next(x for x, v in RULES["icons"].items() if v == known) if known else kind
    outcome = head[len(known):].strip() if known else head
    # the following lines become bullets (format moves only the overflow); from a code block on they are detail
    fence = next((n for n, l in enumerate(rest) if FENCE_RE.match(l)), len(rest))
    lines = [l.strip() for l in rest[:fence] if l.strip()]
    ask = ""
    bold = re.match(r"^\*\*([^*]+)\*\*$", lines[0]) if lines else None
    if bold:
        ask = bold.group(1)
        lines.pop(0)
    listed = bool(BULLET_RE.match(outcome))   # no headline: line 1 is the first item of the list
    if listed:
        lines.insert(0, outcome)
    bullets = [re.sub(r"^[•*-]\s+", "", l) for l in lines]   # numbers stay: a reply may name them
    if listed:
        outcome = f"{len(bullets)} lines"
    return format({"kind": k, "outcome": outcome, "ask": ask, "bullets": bullets, "detail": "\n".join(rest[fence:])})


def spill(text, limit=None):
    limit = RULES["hard_max"] if limit is None else limit
    t = "" if text is None else str(text)
    if len(t) <= limit:
        return {"body": t, "overflow": None}
    first = split(t, limit - len(RULES["spill_line"]) - 1)[0]
    return {"body": f"{first}\n{RULES['spill_line']}", "overflow": t}


# ---- the reply check's helpers (remote-ask-guard.sh): the refusal note and the per-text refusal count ----
def text_hash(text):
    return hashlib.sha1(("" if text is None else str(text)).encode("utf-8")).hexdigest()[:12]


def state_base():
    """Same base as tc_env.agent_base: $TC_STATE, else $HOME/.local/state/agent-board."""
    return Path(os.environ.get("TC_STATE") or f"{os.environ.get('HOME', '')}/.local/state/agent-board")


def _refusals_file():
    return state_base() / "discord" / "sent-state.json"


def _load_refusals():
    try:
        v = json.loads(_refusals_file().read_text(encoding="utf-8"))
        return v if isinstance(v, dict) else {}
    except (OSError, ValueError):
        return {}


def _save_refusals(st):
    f = _refusals_file()
    f.parent.mkdir(parents=True, exist_ok=True)
    tmp = f.with_name(f"{f.name}.{os.getpid()}.tmp")
    tmp.write_text(json.dumps(st), encoding="utf-8")
    os.replace(tmp, f)


def refusals(h):
    """How many times the reply with this text hash was refused (entries older than a day do not count)."""
    e = _load_refusals().get(h)
    return int(e.get("n", 0)) if isinstance(e, dict) and time.time() - float(e.get("ts", 0)) <= 86400 else 0


def note_refusal(h, now=None):
    now = time.time() if now is None else now
    st = {k: v for k, v in _load_refusals().items() if isinstance(v, dict) and now - float(v.get("ts", 0)) <= 86400}
    st[h] = {"n": refusals(h) + 1, "ts": now}
    if len(st) > 200:
        st = dict(sorted(st.items(), key=lambda kv: kv[1]["ts"])[-200:])
    _save_refusals(st)


def forget_refusals(h):
    st = _load_refusals()
    if h in st:
        del st[h]
        _save_refusals(st)


def note(problems):
    """The deny text for a refused reply: each problem with its fix, then the shape in one paragraph."""
    i = RULES["icons"]
    return ("Discord reply not sent: it is not in the message shape. Fix these and send it again:\n"
            + "\n".join(f"- {p['message']}" for p in problems)
            + f"\nThe shape: line 1 = a kind icon ({i['needs_you']} needs you, {i['done']} done, {i['failed']} failed, {i['info']} info), "
              "the subject and the outcome; line 2 = what you need from the user in **bold**, or nothing; then at most 6 short bullets; "
              "evidence, logs and long lists go in a .md file attached with files. A reply of at most 2 lines and 200 characters passes as it is.")


# ---- the sent-text log (same file and fields as engine/lib/discord/sent_log.js) ----
def sent_log_path():
    return Path(os.environ.get("AB_SENT_LOG") or state_base() / "discord" / "sent.jsonl")


def log_sent(via, writer, text, passed, refusals=0, forced=False, now=None):
    """One JSON line per sent message, never the text: {ts, path, writer, length, hash, headline, passed, refusals, forced}.
    Rotates to sent.jsonl.1 at rules sent_log_max_bytes. Never raises: a failed write loses one line, never a post."""
    try:
        f = sent_log_path()
        f.parent.mkdir(parents=True, exist_ok=True)
        try:
            if f.stat().st_size >= RULES["sent_log_max_bytes"]:
                os.replace(f, f.with_name(f.name + ".1"))
        except OSError:
            pass
        t = "" if text is None else str(text)
        head = next((l.strip() for l in t.split("\n") if l.strip()), "")
        row = {"ts": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now)), "path": via, "writer": str(writer), "length": len(t),
               "hash": text_hash(t), "headline": clip(head, 120)[0], "passed": bool(passed), "refusals": int(refusals), "forced": bool(forced)}
        with open(f, "a", encoding="utf-8") as fh:
            fh.write(json.dumps(row, ensure_ascii=False) + "\n")
    except Exception:   # noqa: BLE001
        pass
