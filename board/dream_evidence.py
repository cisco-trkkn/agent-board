#!/usr/bin/env python3
"""dream_evidence: what the nightly model is shown about an open pair
(spec docs/superpowers/specs/2026-12-31-memory-self-resolve-design.md, "Evidence").

A pack holds pieces from the branch main (else master) of the project's repo and from the provenance records:
the lines of the cited files, the commits that touched them, cited files a commit removed, records of other
entries that share a cited file, and the pair's own records (background, never evidence). Every piece carries the
day it dates from, the older one where there are two. Nothing is read from the working tree, and all text is
redacted. The pack stays in memory; write_inputs only shows it to the model."""
import hashlib
import json
import posixpath
import re
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import code_comments  # noqa: E402
import context_sources  # noqa: E402
import dream_check  # noqa: E402
import dream_paths as P  # noqa: E402
import redact  # noqa: E402

FILES, FILE_BYTES, FILE_LIMIT = 6, 3000, 400000
COMMITS, COMMIT_CHARS, RECORDS = 15, 400, 5
PACK_BYTES, RUN_BYTES = 8000, 40000
BLAME_SECONDS, GATHER_SECONDS = 10, 120   # per file, and for all pairs of a run
HISTORY_SECONDS = 10   # one history_refusal call: the searches of the whole history for the quoted lines
WORD_RE = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_./:-]{3,}|\d{2,}")
# rule 1 of history_refusal: numbers (with their sign), names and paths are words; case and other punctuation do not count
_PLAIN_WORD = re.compile(r"(?:(?<!\w)-(?=\d))?\w+(?:[./-]\w+)*")
_DATE_TAIL = re.compile(r" · \d{4}-\d{2}-\d{2}( · src:\S+)?$")
_TRAILER = re.compile(r"(?:[A-Za-z][A-Za-z-]*: |🤖 )")


def _git(root, *args, timeout=30):
    """The stdout bytes of a read-only git call in `root`, or None when it fails or takes too long."""
    try:
        r = subprocess.run(["git", "-C", str(root), "--literal-pathspecs", *args], capture_output=True, timeout=timeout)
    except (OSError, ValueError, subprocess.SubprocessError):   # ValueError: a NUL in a cited name
        return None
    return r.stdout if r.returncode == 0 else None


def _text(out):
    return (out or b"").decode("utf-8", "replace")


def _branch(name):
    return f"refs/heads/{name}"   # git reads a bare `main` as a tag of that name first


def main_ref(root):
    """"main", else "master", else None."""
    for name in ("main", "master"):
        if _git(root, "rev-parse", "--verify", "--quiet", f"{_branch(name)}^{{commit}}") is not None:
            return name
    return None


def _clean(text):
    return redact.redact_text(redact.mask_pem_lines(text))


def _local_day(seconds):
    return time.strftime("%Y-%m-%d", time.localtime(seconds))


def _older_day(author, committer):
    return _local_day(min(int(author), int(committer)))


def _iso_day(stamp):
    """The local day of a UTC timestamp such as 2026-11-04T12:00:00.000Z, or None."""
    seconds = P.parse_iso(str(stamp)[:19] + "Z")
    return None if seconds is None else _local_day(seconds)


def _session_day(sid, line, home):
    path = context_sources._transcript(sid, home)
    if not path:
        return None
    try:
        with open(path, encoding="utf-8", errors="replace", newline="\n") as f:
            for n, raw in enumerate(f, 1):
                if n == line:
                    return _iso_day(json.loads(raw)["timestamp"])
    except (OSError, ValueError, KeyError, TypeError):
        return None
    return None


def _is_day(text):
    try:
        time.strptime(text, "%Y-%m-%d")
    except ValueError:
        return False
    return True


def record_day(rec, root, home=None):
    """The oldest of the day the record was stored and the day its source names (a report: in its path); None when the source (a commit
    or a session message) cannot be read any more."""
    try:
        kind, parts = context_sources.parse_ref(rec["ref"])
    except (ValueError, KeyError):
        return None
    days = [_iso_day(rec.get("added_at"))]
    if kind == "user":
        days.append(parts["date"])
    elif kind == "report":   # an old report sourced today must not count as new
        days += [d for d in re.findall(r"\d{4}-\d{2}-\d{2}", parts["path"]) if _is_day(d)]
    elif kind == "commit":
        out = _git(root, "log", "-1", "--no-show-signature", "--format=%at %ct", parts["sha"] + "^{commit}", "--")
        if not out:
            return None
        days.append(_older_day(*_text(out).split()))
    elif kind == "session":
        day = _session_day(parts["sid"], parts["line"], home)
        if not day:
            return None
        days.append(day)
    return min((d for d in days if d), default=None)


def _cited(*lines):
    """The cited paths that lie inside the repository, sorted."""
    out = set()
    for f in set().union(*map(dream_check.files_of, lines)) - {"none"}:
        p = posixpath.normpath(f)
        if not (p.startswith("/") or p.startswith("~") or p == "." or p == ".." or p.startswith("../")):
            out.add(p)
    return sorted(out)


def _words(*lines):
    facts = (_DATE_TAIL.sub("", dream_check.base(l)) for l in lines)
    return {w.rstrip("./:-") for f in facts for w in WORD_RE.findall(dream_check.FILES_RE.sub("", f).lower())}


def _excerpt(texts, words):
    """{line number: score} of the lines shown: those sharing the rarest words, with 2 lines around each."""
    low = [t.lower() for t in texts]
    seen = {w: sum(w in t for t in low) for w in words}
    score = [sum(1 / seen[w] for w in words if w in t) for t in low]
    chosen, used = {}, 0
    for i in sorted((i for i in range(len(texts)) if score[i]), key=lambda i: -score[i]):
        for j in (i, i - 1, i + 1, i - 2, i + 2):
            if not 0 <= j < len(texts) or j + 1 in chosen:
                continue
            size = len(texts[j].encode("utf-8")) + 1
            if used + size <= FILE_BYTES:
                chosen[j + 1] = score[j]
                used += size
    return chosen


def _ranges(numbers):
    """The `-L` arguments that cover exactly these line numbers."""
    runs = []
    for n in sorted(numbers):
        if runs and n == runs[-1][1] + 1:
            runs[-1][1] = n
        else:
            runs.append([n, n])
    return [arg for first, last in runs for arg in ("-L", f"{first},{last}")]


def _blame_days(root, ref, name, shown, deadline):
    """{line number: day} of the `shown` lines of a file on `ref`; a re-indented line, or one moved inside the file
    or from another one, keeps its old day. The low scores err towards older. Only those lines are blamed: the two
    -C on a whole large file take minutes. {} when git fails or takes longer than BLAME_SECONDS or than is left
    until `deadline`."""
    seconds = BLAME_SECONDS if deadline is None else min(BLAME_SECONDS, deadline - time.monotonic())
    if not shown or seconds <= 0:
        return {}
    out = _git(root, "blame", "-w", "-M1", "-C1", "-C1", "--line-porcelain", *_ranges(shown), ref, "--", name,
               timeout=seconds)
    n, author, days = 0, 0, {}
    for line in _text(out).split("\n"):
        head = re.match(r"[0-9a-f]{40,64} \d+ (\d+)", line)
        if head:
            n = int(head.group(1))
        elif line.startswith("author-time "):
            author = line.split()[1]
        elif line.startswith("committer-time "):
            days[n] = _older_day(author, line.split()[1])
    return days


def _file_piece(root, ref, name, words, scores, deadline):
    size = _git(root, "cat-file", "-s", f"{ref}:{name}")
    if size is None or int(size) > FILE_LIMIT:
        return None
    blob = _git(root, "cat-file", "blob", f"{ref}:{name}")
    if blob is None or b"\0" in blob:
        return None
    texts = _clean(_text(blob)).split("\n")
    if texts and not texts[-1]:
        texts.pop()
    shown = _excerpt(texts, words)
    days = _blame_days(root, ref, name, shown, deadline)
    lines = []
    for n in sorted(shown):
        if n in days:
            lines.append({"n": n, "day": days[n], "text": " ".join(texts[n - 1].splitlines())})
            scores[(name, n)] = shown[n]
    return {"kind": "file", "ref": name, "lines": lines} if lines else None


def _gone_piece(root, ref, name):
    out = _text(_git(root, "log", "-1", "--no-show-signature", "--no-renames", "--diff-filter=D", "--format=%H%x09%at%x09%ct%x09%s",
                     ref, "--", name)).rstrip("\n")   # the tab before an empty subject stays
    if not out:
        return None
    sha, author, committer, subject = out.split("\t", 3)
    if _text(_git(root, "cat-file", "-t", f"{sha}^:{name}")).strip() != "blob":
        return None
    day = _older_day(author, committer)
    return {"kind": "gone", "ref": name, "sha": sha, "day": day,
            "text": f'{name} was removed by commit {sha[:12]} "{_clean(subject)}" on {day}'}


def _holds_all(old, line):
    """True when a passage of `old` holds every word of `line`. A passage is a run of words, whatever the line breaks, half
    as long again as the line: a rewording that added or moved a few words still finds its old self."""
    need = [w.lower() for w in _PLAIN_WORD.findall(line)]
    words = [w.lower() for w in _PLAIN_WORD.findall(old)]
    wanted, size, seen, missing = set(need), len(need) + len(need) // 2, {}, len(set(need))
    if not missing:
        return True   # a line without a word says nothing new
    for i, w in enumerate(words):
        if w in wanted:
            seen[w] = seen.get(w, 0) + 1
            missing -= seen[w] == 1
        if i >= size and words[i - size] in wanted:
            seen[words[i - size]] -= 1
            missing += seen[words[i - size]] == 0
        if not missing:
            return True
    return False


def _nothing_new(root, branch, name, texts, since, deadline):
    """Why the lines `texts` of the file `name` say nothing new after the day `since`, or None. They are compared with
    the file as it stood on `branch` at the end of that day; a file that did not exist then refuses nothing."""
    def git(*args):
        left = deadline - time.monotonic()
        return None if left <= 0 else _git(root, *args, timeout=left)
    unread = f"the file as it stood on {since} cannot be read"
    # the first parents: what the branch itself held that day, not a side branch merged later
    sha = git("rev-list", "-1", "--first-parent", f"--until={since}T23:59:59", _branch(branch), "--")
    if sha is None:
        return unread
    commit = _text(sha).strip()
    if not commit:
        return None
    entry = git("ls-tree", "--full-tree", commit, "--", name)
    if entry is None:
        return unread
    if _text(entry).split()[1:2] != ["blob"]:
        return None
    blob = git("cat-file", "blob", f"{commit}:{name}")
    if blob is None:
        return unread
    old = _clean(_text(blob))
    if any(_holds_all(old, t) for t in texts):
        return f"the quoted line only rewords what the file said on {since}"
    return None


def _only_comment(root, branch, name, texts, quote, deadline):
    """Why the quote, taken from the lines `texts` of the file `name`, is only a comment, or None: a comment says what
    the code does, it does not decide it. Prose and data files have no comments."""
    left = deadline - time.monotonic()
    blob = None if left <= 0 else _git(root, "cat-file", "blob", f"{_branch(branch)}:{name}", timeout=left)
    if blob is None:
        return "the quoted file cannot be read"
    lines = _clean(_text(blob)).split("\n")
    style = code_comments.style_of(name, lines[0])
    if not style:
        return None
    lines = [" ".join(l.splitlines()) for l in lines]   # as in _file_piece
    held = [(l, m) for l, m in zip(lines, code_comments.comment_masks(lines, style)) if l.strip() in texts]
    if any(code_comments.code_holds(l, m, quote) for l, m in held):
        return None
    return f"the quote is only a comment in {name}"


def history_refusal(root, pack, loser, evidence):
    """Why the `settled` verdict on `evidence` (from dream_judge.judge) must not be applied to `loser` ("a" or "b"), or
    None when it may. Blame of an excerpt's lines can date old text new, so each file line that holds the quote is
    searched in the whole history of the pack's branch: its oldest commit must be newer than the losing entry. No
    hit or a search that fails or times out refuses. The line must also say something the file did not say at the end
    of the losing entry's day (_nothing_new), and in a code file the quote must hold code (_only_comment).
    HISTORY_SECONDS count for everything together. Other kinds of evidence are not searched."""
    if evidence.get("kind") != "file":
        return None
    since = dream_check.date_of(pack[loser])
    texts = {l["text"].strip() for p in pack["pieces"] if p["kind"] == "file" and p["ref"] == evidence["ref"]
             for l in p["lines"] if evidence["quote"] in " ".join(l["text"].split())}
    deadline = time.monotonic() + HISTORY_SECONDS
    for text in sorted(texts):
        left = deadline - time.monotonic()
        out = None if left <= 0 else _git(root, "log", "--no-show-signature", "--no-textconv", "--format=%at %ct",
                                          f"-S{text}", _branch(pack["branch"]), "--", timeout=left)
        days = [_older_day(*row.split()) for row in _text(out).splitlines() if row]
        if not days:
            return "the history of the quoted line cannot be read"
        if min(days) <= since:
            return f"the quoted line stood in the history on {min(days)}, not newer than {since}"
    if not texts:
        return "the quoted line is not in the evidence"
    return (_nothing_new(root, pack["branch"], evidence["ref"], sorted(texts), since, deadline)
            or _only_comment(root, pack["branch"], evidence["ref"], texts, evidence["quote"], deadline))


def _message(body):
    """Subject and body without the trailer paragraph, redacted, at most COMMIT_CHARS."""
    parts = _clean(body.strip()).split("\n\n")
    while len(parts) > 1 and all(_TRAILER.match(l) for l in parts[-1].split("\n")):
        parts.pop()
    return "\n\n".join(parts)[:COMMIT_CHARS]


def _commit_pieces(root, ref, names, since):
    # NUL separated: the one byte a commit message cannot hold
    fields = _text(_git(root, "log", "--no-show-signature", "-z", f"-{COMMITS}", f"--since={since}T00:00:00", "--format=%H%x00%at%x00%ct%x00%B",
                        ref, "--", *names)).split("\0")
    return [{"kind": "commit", "ref": sha, "day": _older_day(author, committer), "text": _message(body)}
            for sha, author, committer, body in zip(*[iter(fields)] * 4)]


def _record_pieces(root, line_a, line_b, lines, records, home):
    """(records of other entries sharing a cited file, the pair's own records), newest first."""
    by_id = {r["id"]: r for r in records}
    sides = {}
    for side, line in (("a", line_a), ("b", line_b)):
        for i in sorted(dream_check.ids_of(line)):
            sides.setdefault(i, side)
    pair = {dream_check.base(line_a), dream_check.base(line_b)}
    files = dream_check.files_of(line_a) | dream_check.files_of(line_b)
    near = set()
    for l in lines:
        if dream_check.base(l) not in pair and not dream_check.superseded_by(l) \
                and dream_check.files_of(l) & (files - {"none"}):
            near |= dream_check.ids_of(l)

    def piece(rid, extra):
        rec = by_id.get(rid)
        day = record_day(rec, root, home) if rec else None
        return day and {"ref": rec["ref"], "src": rid, "day": day, "text": _clean(rec.get("excerpt")), **extra}

    own = [p for p in (piece(i, {"kind": "own", "side": s}) for i, s in sides.items()) if p]
    own.sort(key=lambda p: (p["side"], p["src"]))
    said = {" ".join(str(by_id[i].get("excerpt")).split()) for i in sides if i in by_id}
    other = [p for p in (piece(i, {"kind": "record"}) for i in sorted(near - set(sides))
                         if i in by_id and " ".join(str(by_id[i].get("excerpt")).split()) not in said) if p]
    other.sort(key=lambda p: p["day"], reverse=True)
    return other[:RECORDS], own


def _number(pieces):
    n = {"e": 0, "own": 0}
    for p in pieces:
        key = "own" if p["kind"] == "own" else "e"
        n[key] += 1
        p["id"] = f"{key}{n[key]}"


def _quoted(text):
    return [f"| {l}" for l in str(text).splitlines() or [""]]


def _render(pack):
    out = [f"# pair {pack['pair']}"]
    for label, key in (("A:", "a"), ("B:", "b")):
        out += [label, *_quoted(redact.redact_text(pack[key]))]
    for p in pack["pieces"]:
        ref = " ".join(p["ref"].split())
        if p["kind"] == "file":
            out.append(f"## {p['id']} file {ref} on {pack['branch']}")
            out += [f"| L{l['n']} {l['day']} | {l['text']}" for l in p["lines"]]
            continue
        if p["kind"] == "own":
            out.append(f"## {p['id']} record {ref} (belongs to {p['side'].upper()}, never evidence)")
        else:
            out.append(f"## {p['id']} {p['kind']} {ref[:12] if p['kind'] == 'commit' else ref} {p['day']}")
        out += _quoted(p["text"])
    return "\n".join(out) + "\n"


def _drop_one(pieces, scores):
    """Remove the least useful thing: a record of another entry, an own record, the oldest commit, the lowest-scored
    line, a gone piece. False when nothing is left to remove."""
    for kind in ("record", "own", "commit"):
        found = [i for i, p in enumerate(pieces) if p["kind"] == kind]
        if found:
            del pieces[found[-1]]   # each kind stands newest first
            return True
    lines = [(scores[(p["ref"], l["n"])], -i, -l["n"]) for i, p in enumerate(pieces) if p["kind"] == "file"
             for l in p["lines"]]
    if lines:
        _, i, n = min(lines)
        piece = pieces[-i]
        piece["lines"] = [l for l in piece["lines"] if l["n"] != -n]
        if not piece["lines"]:
            del pieces[-i]
        return True
    if pieces:
        pieces.pop()
        return True
    return False


def gather(root, pair, line_a, line_b, lines, records, both_archived, home=None, deadline=None):
    """The evidence pack of `pair`, whose entries are `line_a` and `line_b`; `lines` are the entry lines of the core
    and the archive, `records` the project's provenance records. `sig` changes when the evidence does; with
    `both_archived` the records of other entries do not count for it."""
    branch = main_ref(root)
    ref = branch and _branch(branch)
    names = _cited(line_a, line_b) if ref else []
    words, scores, files, gone = _words(line_a, line_b), {}, [], []
    for name in names:
        kind = _text(_git(root, "cat-file", "-t", f"{ref}:{name}")).strip()
        if kind == "blob" and len(files) < FILES:
            piece = _file_piece(root, ref, name, words, scores, deadline)
            files += [piece] if piece else []
        elif not kind:
            piece = _gone_piece(root, ref, name)
            gone += [piece] if piece else []
    since = min(dream_check.date_of(line_a), dream_check.date_of(line_b))
    commits = _commit_pieces(root, ref, names, since) if names else []   # no path at all would list every commit
    other, own = _record_pieces(root, line_a, line_b, lines, records, home)
    pack = {"pair": pair["id"], "a": line_a, "b": line_b, "branch": branch, "pieces": files + commits + gone + other + own}
    _number(pack["pieces"])
    while len(_render(pack).encode("utf-8")) > PACK_BYTES and _drop_one(pack["pieces"], scores):
        _number(pack["pieces"])
    seen = [p for p in pack["pieces"] if not (both_archived and p["kind"] == "record")]
    said = json.dumps([seen, dream_check.base(line_a), dream_check.base(line_b)], sort_keys=True, ensure_ascii=False)
    pack["sig"] = hashlib.sha1(said.encode("utf-8", "replace")).hexdigest()
    pack["size"] = len(_render(pack).encode("utf-8"))
    return pack


def gather_all(root, todo, lines, records, home=None, failed=None):
    """The packs of `todo`, a list of (pair, line_a, line_b, both_archived), oldest pair first. It stops after
    GATHER_SECONDS and returns the packs it has: a run has 15 minutes. A pair that the time ran out in is left out,
    not judged on half its evidence, and so is a pair that raises: it must not stop the others. Each pair that raised
    is appended to the list `failed` as (pair id, error text)."""
    deadline, out, raised = time.monotonic() + GATHER_SECONDS, [], 0
    for pair, line_a, line_b, both_archived in todo:
        if time.monotonic() >= deadline:
            break
        try:
            pack = gather(root, pair, line_a, line_b, lines, records, both_archived, home=home, deadline=deadline)
        except Exception as e:  # noqa: BLE001
            why, raised = f"{type(e).__name__}: {e}", raised + 1
            print(f"dream: no evidence for pair {pair.get('id')}: {why}", file=sys.stderr)
            if failed is not None:
                failed.append((pair.get("id"), why))
            continue
        if time.monotonic() >= deadline:
            break
        out.append(pack)
    left = len(todo) - len(out) - raised
    if left:
        print(f"dream: no evidence for {left} pair(s): gathering passed {GATHER_SECONDS} s", file=sys.stderr)
    return out


def choose(packs, limit):
    """The packs of this run, in the order given (oldest pair first): at most `limit` and RUN_BYTES together, but
    never none while `limit` allows one."""
    out, total = [], 0
    for pack in packs[:max(limit, 0)]:
        total += pack["size"]
        if out and total > RUN_BYTES:
            break
        out.append(pack)
    return out


def write_inputs(run_dir, packs):
    folder = Path(run_dir) / "inputs" / "pairs"
    folder.mkdir(parents=True, exist_ok=True)
    for pack in packs:
        (folder / f"{pack['pair']}.md").write_text(_render(pack), encoding="utf-8", errors="replace")
