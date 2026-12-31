#!/usr/bin/env python3
"""context: the per-project shared agent context, ${TC_CONTEXT_DIR:-~/.local/state/agent-board/context}/<project>.md
(spec: docs/superpowers/specs/2026-10-28-shared-project-context-design.md).

One curated Markdown file per project, read by every agent at session start (the plugin's context-inject.sh hook).
Layout, fixed section order:

  # <project>: shared agent context
  Last curated: YYYY-MM-DD

  ## Map
  - <fact> (files: path/a, path/b) · YYYY-MM-DD
  ## How to run
  ## Gotchas
  ## Decisions

One bullet per entry; the trailing date is when the entry was last checked. After the date comes ` · src:<id>[,<id>…]`,
the evidence the entry came from, kept in <project>.sources.jsonl (context_sources.py). Only the lead writes (teammates propose
"Context learned" items in their reports). Every writer takes an exclusive lock on <file>.lock, like ideas.py; the lead's
pruning and rewording are ordinary edits of the file.

  context.py show --project P [--unsourced]  with --unsourced, the entries (core and archive) that have no src: id
  context.py path --project P
  context.py add  --project P --section "<Map|How to run|Gotchas|Decisions>" --source REF [--words TEXT] -- TEXT
                  REF is commit:<sha>, report:<path>[:<line>], session:<id>:<line> or user:<date> (with --words)
  context.py search --project P -- WORD…    entries of the core and the archive containing every word
  context.py recall --project P ID          the evidence stored under src:ID
  context.py lint --project P               malformed src: lines and ids with no record (exit 1); also lists the
                                            records no entry cites (a deleted entry leaves one), which do not fail

The nightly run condenses the core to CAP bytes and moves the rest to <project>.archive.md beside it (same format).
Writers wait up to 5 s for the lock, then give up with exit 2.
"""
import argparse
import contextlib
import fcntl
import os
import re
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))  # python3 -I does not add the script dir
import context_sources  # noqa: E402
import dream_check  # noqa: E402

CAP = 3500   # bytes; the core above this is condensed by the nightly run
SECTIONS = ("Map", "How to run", "Gotchas", "Decisions")
DATE_PAT = r" · \d{4}-\d{2}-\d{2}"
SRC_GROUP = r" · src:[a-z2-7]{6}(?:,[a-z2-7]{6})*"
DATED_RE = re.compile(DATE_PAT + r"(?:" + SRC_GROUP + r")?$")
SRC_RE = re.compile(r" · src:([a-z2-7]{6}(?:,[a-z2-7]{6})*)")
# a whole entry line: `head` ends at the entry's own date, which only the src: group and the archive suffixes may follow
ENTRY_RE = re.compile(r"^(?P<head>- .+" + DATE_PAT + r")(?P<src>" + SRC_GROUP + r")?"
                      r"(?: · archived \d{4}-\d{2}-\d{2})?(?: · stale: .+ gone)?(?:" + dream_check.MARK + r")?$")
PROJECT_RE = re.compile(r"[A-Za-z0-9_-][A-Za-z0-9._-]*")   # the same key rule as ideas.ideas_path


def context_dir():
    return Path(os.environ.get("TC_CONTEXT_DIR") or Path.home() / ".local" / "state" / "agent-board" / "context")


def context_path(project):
    if not PROJECT_RE.fullmatch(project or "") or project in (".", ".."):
        raise ValueError(f"bad project name {project!r}")
    return context_dir() / f"{project}.md"


def archive_path(project):
    return context_path(project).with_name(f"{project}.archive.md")


@contextlib.contextmanager
def locked(project, wait=5.0):
    """Exclusive fcntl.lockf on <file>.lock, polled every 0.1 s for up to `wait` seconds; ValueError when it stays held."""
    p = context_path(project)
    p.parent.mkdir(parents=True, exist_ok=True)
    with open(f"{p}.lock", "w") as lk:
        end = time.monotonic() + wait
        while True:
            try:
                fcntl.lockf(lk, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except OSError:
                if time.monotonic() >= end:
                    raise ValueError("locked by another writer (the nightly run?); retry in a moment")
                time.sleep(0.1)
        yield p


def entries(text):
    """[(section, line)] for each '- ' bullet in file order; section is the last '## ' heading ('' before any)."""
    out, sec = [], ""
    for l in text.splitlines():
        if l.startswith("## "):
            sec = l[3:].strip()
        elif l.startswith("- "):
            out.append((sec, l))
    return out


def ids_of(line):
    """The source ids a line cites, in order."""
    return [i for group in SRC_RE.findall(line) for i in group.split(",")]


def with_id(line, rid):
    """`line`, a dated entry, citing `rid`: added to its src: group, else a new group right after the entry's date
    (not after a date inside the fact)."""
    if rid in ids_of(line):
        return line
    m = ENTRY_RE.match(line)
    at, add = (m.end("src"), f",{rid}") if m["src"] else (m.end("head"), f" · src:{rid}")
    return line[:at] + add + line[at:]


def _bad_src(line):
    """True when `line` has a ` · src:` that is not the one well-formed group right after the entry's date."""
    n = line.count(" · src:")
    if not n:
        return False
    m = ENTRY_RE.match(line)
    return n > 1 or not (m and m["src"])


def _all_entries(project):
    """[(source, section, line)] of every entry, core before archive."""
    ap = archive_path(project)
    texts = (("core", show(project)), ("archive", ap.read_text() if ap.is_file() else ""))
    return [(source, sec, line) for source, text in texts for sec, line in entries(text)]


def search(project, words):
    """[(source, section, line)] for entries containing every word (case-insensitive): core before archive,
    superseded entries after all others."""
    ws = [w.lower() for w in words]
    rows = [row for row in _all_entries(project) if all(w in row[2].lower() for w in ws)]
    return sorted(rows, key=lambda row: dream_check.superseded_by(row[2]) is not None)


def superseded_notes(project, rid):
    """One line for each superseded entry citing `rid`, naming the entry that replaced it. When several entries cite
    `rid`, each line starts with the start of the replaced entry."""
    lines = [line for _, _, line in _all_entries(project)]
    citing = [l for l in lines if rid in ids_of(l)]
    shared = len({dream_check.base(l) for l in citing}) > 1
    out = []
    for loser in citing:
        ref = dream_check.superseded_by(loser)
        if not ref:
            continue
        winner = dream_check.find_entry(ref, lines)
        who = f"{dream_check.base(loser)[:60]} · " if shared else ""
        out.append(f"{who}superseded by {ref}: {dream_check.base(winner)}" if winner
                   else f"{who}superseded by {ref} (that entry is gone)")
    return list(dict.fromkeys(out))


def unsourced(project):
    """[(source, section, line)] for the entries that cite no source."""
    return [row for row in _all_entries(project) if not ids_of(row[2])]


def lint(project):
    """(orphans, dangling): records no entry cites, and (id, line) for each cited id with no record."""
    records = context_sources.load(project)
    known = {r["id"] for r in records}
    cited = [(rid, line) for _, _, line in _all_entries(project) for rid in ids_of(line)]
    used = {rid for rid, _ in cited}
    return [r for r in records if r["id"] not in used], [(rid, l) for rid, l in cited if rid not in known]


def malformed(project):
    """Entry lines, core and archive, that try to cite a source but do not parse (see _bad_src)."""
    return [line for _, _, line in _all_entries(project) if _bad_src(line)]


def _today(now=None):
    return time.strftime("%Y-%m-%d", time.localtime(now))


def skeleton(project, now=None):
    return (f"# {project}: shared agent context\nLast curated: {_today(now)}\n\n"
            + "\n".join(f"## {s}\n" for s in SECTIONS))


def show(project):
    p = context_path(project)
    return p.read_text() if p.is_file() else ""


def _insert(text, section, line, now=None):
    """Append `line` at the end of `## section` (before the next heading), and set Last curated to today."""
    if not text.endswith("\n"):   # a hand-edited file may lack the final newline; don't fuse lines
        text += "\n"
    lines = text.splitlines(keepends=True)
    heads = [i for i, l in enumerate(lines) if l.rstrip("\n") == f"## {section}"]
    if len(heads) != 1:
        raise ValueError(f"no single '## {section}' heading in the file; restore the four headings")
    i = heads[0] + 1
    end = i
    while end < len(lines) and not lines[end].startswith("## "):
        end += 1
    body = lines[i:end]
    while body and not body[-1].strip():   # trailing blank lines of the section
        body.pop()
    tail = [line + "\n"] + (["\n"] if end < len(lines) else [])
    lines[i:end] = body + tail
    out = "".join(lines)
    out, n = re.subn(r"^Last curated: .*$", f"Last curated: {_today(now)}", out, count=1, flags=re.M)
    return out


def append_missing(text, rows):
    """`text` with each (section, line) of `rows` that it lacks appended at the end of its section.
    The re-append of the nightly commit (G8) and of Revert. Call this, never `add`, inside `locked`: lockf is per process
    and a nested `add` would drop the lock when it exits."""
    have = {l for _, l in entries(text)}
    for section, line in rows:
        if line not in have:
            text = _insert(text, section, line)
            have.add(line)
    return text


def add(project, section, entry, now=None, source=None, words=None, cwd=None, home=None):
    """The line added under `section`. With `source` (a context_sources ref), its evidence is stored and the line
    cites it; ValueError, with nothing written, when that evidence cannot be read or `entry` has a bad src: group."""
    if section not in SECTIONS:
        raise ValueError(f"unknown section {section!r}; one of: {', '.join(SECTIONS)}")
    entry = " ".join(str(entry).split())
    if not entry:
        raise ValueError("empty entry")
    line = f"- {entry}" if DATED_RE.search(entry) else f"- {entry} · {_today(now)}"
    if _bad_src(line):
        raise ValueError("malformed src group in entry")
    evidence = context_sources.capture(source, words, cwd, home) if source is not None else None   # before the lock
    with locked(project) as p:
        text = p.read_text() if p.is_file() else ""
        if not text.strip():
            text = skeleton(project, now)
        rec = None
        if evidence:
            rid, rec = context_sources.make_record(context_sources.load(project), *evidence, now=now)
            line = with_id(line, rid)
        new = _insert(text, section, line, now)
        if rec:   # after _insert, which may refuse the file; before the entry, so no id is ever without its record
            context_sources.append(project, [rec])
        tmp = p.with_name(f".{p.name}.tmp")
        tmp.write_text(new)
        os.replace(tmp, p)
    return line


def main(argv=None):
    ap = argparse.ArgumentParser(description="per-project shared agent context")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sh = sub.add_parser("show")
    sh.add_argument("--project", required=True)
    sh.add_argument("--unsourced", action="store_true")
    for name in ("path", "lint"):
        sub.add_parser(name).add_argument("--project", required=True)
    rc = sub.add_parser("recall")
    rc.add_argument("--project", required=True)
    rc.add_argument("id")
    a = sub.add_parser("add")
    a.add_argument("--project", required=True)
    a.add_argument("--section", required=True)
    a.add_argument("--source")
    a.add_argument("--words")
    a.add_argument("--internal", action="store_true", help=argparse.SUPPRESS)   # an add with no source, for scripts
    a.add_argument("text", nargs="+")
    se = sub.add_parser("search")
    se.add_argument("--project", required=True)
    se.add_argument("words", nargs="+")
    args = ap.parse_args(argv)
    try:
        if args.cmd == "show" and args.unsourced:
            rows = unsourced(args.project)
            print(f"{len(rows)} unsourced entries")
            for source, sec, line in rows:
                print(f"[{source}] {sec}: {line}")
        elif args.cmd == "show":
            sys.stdout.write(show(args.project))
        elif args.cmd == "recall":
            text, status = context_sources.recall_text(args.project, args.id)
            if status:
                print(f"context: no source {args.id}", file=sys.stderr)
            else:
                print(text)
                for note in superseded_notes(args.project, args.id):
                    print(note)
            return status
        elif args.cmd == "lint":
            orphans, dangling = lint(args.project)
            bad = malformed(args.project)
            for line in bad:
                print(f"malformed src: {line[:60]}")
            for r in orphans:
                print(f"orphan record {r['id']} ({r.get('kind')} {r.get('ref')})")
            for rid, line in dangling:
                print(f"no record for src:{rid}: {line[:60]}")
            if bad or dangling:   # not orphans: sources are append-only, so a deleted entry's record stays for good
                return 1
            cited = {i for _, _, line in _all_entries(args.project) for i in ids_of(line)}
            orphaned = f", {len(orphans)} orphaned" if orphans else ""
            print(f"context lint: ok ({len(cited)} ids cited, {len(context_sources.load(args.project))} records{orphaned})")
        elif args.cmd == "path":
            print(context_path(args.project))
        elif args.cmd == "search":
            rows = search(args.project, args.words)
            for source, sec, line in rows:
                print(f"[{source}] {sec}: {line}")
            if not rows:
                print("context: no entries match", file=sys.stderr)
        else:
            if args.source is None and not args.internal:
                print(f"context: --source is required; one of: {context_sources.REF_FORMS}", file=sys.stderr)
                return 2
            line = add(args.project, args.section, " ".join(args.text), source=args.source, words=args.words)
            print(f"added under ## {args.section}: {line}")
            size = context_path(args.project).stat().st_size
            if size > CAP:
                print(f"context: core over 3500 bytes ({size}), the nightly run will condense it")
        return 0
    except ValueError as e:
        print(f"context: {e}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
