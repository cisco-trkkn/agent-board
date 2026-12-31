"""The checks that decide whether a consolidated core and archive may replace the old ones.

Pure functions over file texts (G2-G5 of the memory-consolidation plan), plus a `verify` CLI.
Imports nothing from the board."""
import argparse
import base64
import difflib
import hashlib
import json
import re
import sys
from pathlib import Path

CAP = 3500   # context.CAP; test_cap_matches_context keeps them equal
SECTIONS = ("Map", "How to run", "Gotchas", "Decisions")
MARK_ID = r"~?[a-z2-7]{6}"
MARK = r" · superseded by " + MARK_ID   # the last suffix of an archive line; context.py builds its ENTRY_RE with it
# context.ENTRY_RE's grammar: only the src: group and the archive suffixes may follow the entry's date
ENTRY_RE = re.compile(r"^- .+ · (\d{4}-\d{2}-\d{2})( · src:[a-z2-7]{6}(?:,[a-z2-7]{6})*)?"
                      r"( · archived \d{4}-\d{2}-\d{2})?( · stale: .+ gone)?(" + MARK + r")?$")
SRC_RE = re.compile(r" · src:([a-z2-7]{6}(?:,[a-z2-7]{6})*)")
REF_RE = re.compile(r"inputs/(?:ledgers/[^/]+/progress\.md|reports/[^/]+\.md|sessions/[A-Za-z0-9_-]+\.md):[1-9]\d*")
QUOTED_RE = re.compile(r'"([^"]*)"|“([^”]*)”')
REF_FORMS = ("inputs/ledgers/<n>/progress.md:<line>, inputs/reports/<f>.md:<line> "
             "or inputs/sessions/<id>.md:<line>")
SUFFIX_RE = re.compile(r"( · archived \d{4}-\d{2}-\d{2})?( · stale: .+ gone)?(" + MARK + r")?$")
SUPERSEDED_RE = re.compile(r" · superseded by (" + MARK_ID + r")$")
FILES_RE = re.compile(r"\(files: ([^)]*)\)")
_DATE_TAIL = re.compile(r" · \d{4}-\d{2}-\d{2}( · src:[a-z2-7]{6}(?:,[a-z2-7]{6})*)?$")
STALE_RE = re.compile(r" · stale: .+ gone(?=" + MARK + r"$|$)")
VERDICTS = ("a_wrong", "b_wrong", "unproven", "no_conflict")
SKELETON = "".join(f"## {s}\n\n" for s in SECTIONS)


def base(line):
    """The entry without its archive suffixes: what must survive a run byte for byte."""
    return SUFFIX_RE.sub("", line)


def superseded_by(line):
    """The id in the line's superseded mark, or None."""
    m = SUPERSEDED_RE.search(line)
    return m.group(1) if m else None


def fact(line):
    """The entry's text alone: without its `(files: …)`, date, src: and suffixes, whitespace collapsed."""
    return " ".join(FILES_RE.sub("", _DATE_TAIL.sub("", base(line))).split())


def plain(line):
    """The line without the superseded mark, other suffixes kept."""
    return SUPERSEDED_RE.sub("", line)


def text_id(text):
    """Six characters of a hash of `text`, for an entry no src id names."""
    return base64.b32encode(hashlib.sha1(text.encode("utf-8")).digest()).decode().lower()[:6]


def entry_id(line, lines):
    """What a mark names `line` by: its first src id that no other entry of `lines` cites, else "~" + text_id."""
    others = set().union(*(ids_of(l) for l in lines if base(l) != base(line)))
    for group in SRC_RE.findall(line):
        for i in group.split(","):
            if i not in others:
                return i
    return "~" + text_id(base(line))


def find_entry(ref, lines):
    """The line of `lines` a mark's id `ref` names, unmarked ones first, else first in order; None when none does."""
    if ref.startswith("~"):
        found = [l for l in lines if text_id(base(l)) == ref[1:]]
    else:
        found = [l for l in lines if ref in ids_of(l)]
    return min(found, key=lambda l: superseded_by(l) is not None, default=None)


def ids_of(line):
    """The source ids a line cites."""
    return {i for group in SRC_RE.findall(line) for i in group.split(",")}


def files_of(line):
    m = FILES_RE.search(line)
    return {f.strip() for f in m.group(1).split(",") if f.strip()} if m else set()


def date_of(line):
    """The entry's own date (the first date group), never the `archived` date."""
    return ENTRY_RE.match(line).group(1)


def parse(text):
    """(entries, problems): entries is [(section, line)] in file order; problems is empty when the file is well formed."""
    entries, problems, seen, section = [], [], [], None
    for n, line in enumerate(text.split("\n"), 1):
        if line.startswith("## "):
            section = line[3:]
            seen.append(section)
        elif line.startswith("- "):
            if section is None:
                problems.append(f"line {n}: entry before any heading")
            elif not ENTRY_RE.match(line):
                problems.append(f"line {n}: not a valid entry")
            else:
                entries.append((section, line))
        elif line.strip() and not (section is None and (line.startswith("# ") or line.startswith("Last curated: "))):
            problems.append(f"line {n}: not an entry, heading or blank")
    if tuple(seen) != SECTIONS:
        problems.append(f"headings are {seen}, want {list(SECTIONS)}")
    return entries, problems


def lost(old_lines, new_lines, merged):
    """Old entries that survive neither verbatim nor through a declared merge. merged = report['changed']['merged']."""
    new_bases = {base(l) for l in new_lines}
    out = []
    for o in old_lines:
        if base(o) in new_bases:
            continue
        ok = False
        for m in merged:
            if o[:60] not in m.get("from", []):
                continue
            for t in new_lines:
                if t[:60] == m.get("into") and files_of(t) >= files_of(o) and date_of(t) >= date_of(o) \
                        and ids_of(t) >= ids_of(o):
                    ok = True
        if not ok:
            out.append(o)
    return out


def added(old_lines, new_lines, merged):
    """The new lines that are neither an old entry nor the target of a merge of at least one old entry."""
    old_bases = {base(l) for l in old_lines}
    old_starts = {l[:60] for l in old_lines}
    intos = {m.get("into") for m in merged if old_starts.intersection(m.get("from", []))}
    return [l for l in new_lines if base(l) not in old_bases and l[:60] not in intos]


def _is_str_list(v):
    return isinstance(v, list) and all(isinstance(s, str) for s in v)


def _is_count(v):
    return isinstance(v, int) and not isinstance(v, bool)


def report_problem(report):
    """None when the report has G4's shape, else the reason. `pairs` is not looked at: one sloppy answer about a pair
    must not lose the night (dream_judge.answers skips it)."""
    if not isinstance(report, dict):
        return "report is not an object"
    ch = report.get("changed")
    if not isinstance(ch, dict):
        return "changed is not an object"
    merged = ch.get("merged")
    if not isinstance(merged, list):
        return "changed.merged is not a list"
    for m in merged:
        if not (isinstance(m, dict) and isinstance(m.get("into"), str) and _is_str_list(m.get("from"))):
            return "changed.merged item needs into (string) and from (list of strings)"
    for k in ("archived", "stale", "added"):
        if not _is_count(ch.get(k)):
            return f"changed.{k} is not an integer"
    con = report.get("contradictions")
    if not isinstance(con, list):
        return "contradictions is not a list"
    for c in con:
        if not (isinstance(c, dict) and all(isinstance(c.get(k), str) for k in ("a", "b", "note"))):
            return "contradictions item needs a, b and note (strings)"
    props = report.get("proposals")
    if not isinstance(props, list):
        return "proposals is not a list"
    for p in props:
        if not isinstance(p, dict):
            return "proposals item is not an object"
        if p.get("kind") not in ("idea", "observer"):
            return "proposals kind must be idea or observer"
        if not (isinstance(p.get("text"), str) and p["text"].strip()):
            return "proposals text is empty"
        if not _is_str_list(p.get("evidence")):
            return "proposals evidence is not a list of strings"
    if not isinstance(report.get("summary"), str):
        return "summary is not a string"
    sources = report.get("sources", [])
    if not isinstance(sources, list):
        return "sources is not a list"
    for s in sources:
        if not (isinstance(s, dict) and isinstance(s.get("entry"), str) and isinstance(s.get("ref"), str)
                and REF_RE.fullmatch(s["ref"])):
            return f"sources item needs entry and ref ({REF_FORMS})"
    return None


def _fold(text):
    """Whitespace runs and the ` ⏎ ` line marks collapse to one space."""
    return " ".join(text.replace("⏎", " ").split())


def unquoted(line, excerpt):
    """The first quoted span (8+ characters) of `line` that `excerpt` does not hold, else None.

    Quotes pair left to right, so `"a" and then the other "b"` yields the spans `a` and `b`,
    never the text between them."""
    held = _fold(excerpt)
    for m in QUOTED_RE.finditer(line):
        span = m.group(1) if m.group(1) is not None else m.group(2)
        if len(span) >= 8 and _fold(span) not in held:
            return span
    return None


def _archive(text):
    return text if text.strip() else SKELETON


def _lines(text):
    return [l for _, l in parse(_archive(text))[0]]


def _marks(lines):
    return {(base(l), superseded_by(l)): l for l in lines if superseded_by(l)}


def check(old_core, old_archive, new_core, new_archive, report, root=None, held=()):
    """None when G5's file checks pass, else the check text (first failure, in G5's order). `held` are the superseded
    lines the caller left out of `old_archive`."""
    why = report_problem(report)
    if why:
        return f"report invalid: {why}"
    entries, problems = parse(new_core)
    if problems:
        return f"core invalid: {problems[0]}"
    if any(l != base(l) for _, l in entries):
        return "core invalid: archived entry in the core"
    size = len(new_core.encode("utf-8"))
    if size > CAP:
        return f"core over {CAP} bytes ({size})"
    a_entries, a_problems = parse(_archive(new_archive))
    if a_problems:
        return f"archive invalid: {a_problems[0]}"
    old = _lines(old_core) + _lines(old_archive)
    new = [l for _, l in entries] + [l for _, l in a_entries]
    gone = lost(old, new, report["changed"]["merged"])
    if gone:
        return f"entry lost: {gone[0][:60]}"
    old_entries, new_entries = parse(_archive(old_core))[0] + parse(_archive(old_archive))[0], entries + a_entries
    stays = {base(l) for s, l in new_entries if s == "Decisions"}
    left = [l for s, l in old_entries if s == "Decisions" and base(l) not in stays]
    for l in new:   # out of Decisions an entry loses its protection against being superseded
        if base(l) in {base(o) for o in left}:
            return f"entry left Decisions: {base(l)[:60]}"
    kept = {l[:60] for s, l in new_entries if s == "Decisions"}
    for m in report["changed"]["merged"]:   # nor through a merge or a rewording; whole lines, as `lost` matches them
        if m["into"] not in kept and {l[:60] for l in left} & set(m["from"]):
            return f"decision merged out of Decisions: {m['into']}"
    old_marks, new_marks = _marks(old), _marks(new)   # only the script writes and removes a mark; base() hides it above
    for key, l in new_marks.items():
        if key not in old_marks:
            return f"superseded mark not allowed: {l[:60]}"
    for key, l in old_marks.items():
        if key not in new_marks:
            return f"superseded mark lost: {l[:60]}"
    superseded = {fact(l) for l in [*old, *held] if superseded_by(l)}   # a copy with a new date or src: is still one
    superseded -= {fact(l) for l in old if not superseded_by(l)}   # a text still live before the night adds nothing false
    for l in new:
        if not superseded_by(l) and fact(l) in superseded:
            return f"superseded entry added again: {l[:60]}"
    old_ids = set().union(*map(ids_of, old))
    new_ids = set().union(*map(ids_of, new))
    if old_ids - new_ids:
        return f"src id lost: {min(old_ids - new_ids)}"
    if new_ids - old_ids:
        return f"src id unknown: {min(new_ids - old_ids)}"
    sourced = {s["entry"] for s in report.get("sources", [])}
    for l in added(old, new, report["changed"]["merged"]):
        if l[:60] not in sourced:
            return f"added entry has no source: {l[:60]}"
    if root is not None:
        was_stale = {base(l) for l in old if STALE_RE.search(l)}
        for _, l in a_entries:
            if STALE_RE.search(l) and base(l) not in was_stale:
                files = sorted(files_of(l))
                if not files:
                    return "stale claim: no files cited"
                for f in files:
                    if (Path(root) / f).exists():
                        return f"stale claim: {f} exists"
    return None


def counts(old_core, old_archive, new_core, new_archive, report):
    """{"merged", "archived", "stale", "added"} recomputed from the files (G4), whatever the report claims."""
    old_core_l, old_arch_l = _lines(old_core), _lines(old_archive)
    old = old_core_l + old_arch_l
    new_core_l, new_arch_l = _lines(new_core), _lines(new_archive)
    new = new_core_l + new_arch_l
    merged = report.get("changed", {}).get("merged", [])
    new_bases = {base(l) for l in new}
    unaccounted = set(lost(old, new, merged))
    n_merged = sum(1 for o in old if base(o) not in new_bases and o not in unaccounted)
    arch_bases = {base(l) for l in new_arch_l}
    archived = sum(1 for o in old_core_l if base(o) in arch_bases)
    was_stale = {base(l) for l in old if STALE_RE.search(l)}
    stale = sum(1 for l in new_arch_l if STALE_RE.search(l) and base(l) not in was_stale)
    return {"merged": n_merged, "archived": archived, "stale": stale, "added": len(added(old, new, merged))}


def _bad_src(line):
    """context._bad_src: a ` · src:` that is not the one well-formed group right after the entry's date."""
    n = line.count(" · src:")
    if not n:
        return False
    m = ENTRY_RE.match(line)
    return n > 1 or not (m and m.group(2))


def lint_ids(texts, record_ids):
    """{"orphans": records no line cites, "dangling": [(id, line start)] cited with no record,
    "bad": entry lines with a malformed or misplaced src:} over the file texts."""
    lines = [l for t in texts for l in t.split("\n") if l.startswith("- ")]
    cited = [(rid, l) for l in lines for rid in sorted(ids_of(l))]
    return {"orphans": sorted(set(record_ids) - {rid for rid, _ in cited}),
            "dangling": [(rid, l[:60]) for rid, l in cited if rid not in record_ids],
            "bad": [l for l in lines if _bad_src(l)]}


def diff(old_core, old_archive, new_core, new_archive, project):
    """One unified diff over both files; empty when nothing changed."""
    out = []
    for name, a, b in ((f"{project}.md", old_core, new_core),
                       (f"{project}.archive.md", _archive(old_archive), _archive(new_archive))):
        out.extend(difflib.unified_diff(a.splitlines(keepends=True), b.splitlines(keepends=True),
                                        fromfile=name, tofile=name))
    return "".join(out)


def _read(path, missing_ok=False):
    p = Path(path)
    if missing_ok and not p.exists():
        return ""
    return p.read_text(encoding="utf-8")


def main(argv=None):
    ap = argparse.ArgumentParser(prog="dream_check")
    sub = ap.add_subparsers(dest="cmd", required=True)
    v = sub.add_parser("verify")
    for f in ("old-core", "old-archive", "new-core", "new-archive", "report"):
        v.add_argument(f"--{f}", required=True)
    v.add_argument("--root")
    a = ap.parse_args(argv)
    try:
        report = json.loads(_read(a.report))
    except (OSError, ValueError) as ex:
        report = f"unreadable: {ex}"
    res = check(_read(a.old_core), _read(a.old_archive, True), _read(a.new_core),
                _read(a.new_archive, True), report, a.root)
    print("ok" if res is None else res)
    return 0 if res is None else 1


if __name__ == "__main__":
    sys.exit(main())
