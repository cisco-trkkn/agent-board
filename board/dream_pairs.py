#!/usr/bin/env python3
"""dream_pairs: the contradictions a project has seen, in dream/<project>/pairs.json
(spec docs/superpowers/specs/2026-12-31-memory-self-resolve-design.md).

A pair is two entries of the core and the archive. It is followed by the entries' text, else by their src ids, so
it is recorded once however often it is reported. A side's `others` names the other entries that cited its ids
(text_id), which the id fallback skips: a deleted entry's pair must not move to one of them. States: open, settled, answered, no_conflict, gone.
`lines` are always the entry lines of the core and the archive; `sections` is {entry without suffixes: section}.

The caller holds the project's run.lock around load, the changes and save: nothing here locks."""
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import dream_check  # noqa: E402
import dream_paths as P  # noqa: E402
import redact  # noqa: E402


def pairs_path(project):
    return P.project_dir(project) / "pairs.json"


def new():
    return {"v": 1, "pairs": {}}


def load(project, lines, now, sections=None):
    """The stored pairs. Without a file: the pairs of the reports still on disk, oldest run first (save() keeps
    them, so that happens once). ValueError when the file cannot be read; it is left as it is."""
    try:
        data = json.loads(pairs_path(project).read_text(encoding="utf-8"))
    except FileNotFoundError:
        return _seed(project, lines, now, sections)
    except OSError as e:
        raise ValueError(f"pairs.json unreadable: {e}")
    if not (isinstance(data, dict) and isinstance(data.get("pairs"), dict)):
        raise ValueError("pairs.json unreadable: not a pairs file")
    return data


def _seed(project, lines, now, sections):
    data, base = new(), P.project_dir(project)
    for run in sorted(base.iterdir()) if base.is_dir() else []:
        if not P.RUN_ID_RE.match(run.name):
            continue
        try:
            if json.loads((run / "out" / "run.json").read_text())["outcome"] not in ("ok", "unchanged"):
                continue
            found = json.loads((run / "out" / "report.json").read_text())["contradictions"]
        except (OSError, ValueError, KeyError, TypeError):
            continue
        if isinstance(found, list):
            record(data, lines, found, P.id_time(run.name), sections)
    return data


def save(project, data):
    p = pairs_path(project)
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_name(f".{p.name}.tmp")
    tmp.write_text(json.dumps(data, indent=1, sort_keys=True), encoding="utf-8")
    os.replace(tmp, p)


def _ids(line):
    return [i for group in dream_check.SRC_RE.findall(line) for i in group.split(",")]


def _others(lines, ids, text):
    """text_id of every entry but `text` that cites one of `ids`."""
    return sorted({dream_check.text_id(dream_check.base(l)) for l in lines
                   if dream_check.base(l) != text and dream_check.ids_of(l) & set(ids)})


def find(lines, side):
    """The line a pair's side stands for now: the one with its text, else the only one that cites all its ids and
    is not one of its `others`; None."""
    for line in lines:
        if dream_check.base(line) == side["text"]:
            return line
    ids = set(side["ids"])
    found = {}
    for line in lines:
        if ids and ids <= dream_check.ids_of(line) \
                and dream_check.text_id(dream_check.base(line)) not in side.get("others", ()):
            found.setdefault(dream_check.base(line), line)
    return next(iter(found.values())) if len(found) == 1 else None


def _reported(lines, text):
    """The line a report names: the same entry, else the only one that starts with its first 60 characters."""
    want = dream_check.base(text)
    for line in lines:
        if dream_check.base(line) == want:
            return line
    if len(text) < 60:
        return None
    found = {dream_check.base(l): l for l in lines if l.startswith(text[:60])}
    return next(iter(found.values())) if len(found) == 1 else None


def _side(line, lines, sections):
    text = dream_check.base(line)
    ids = _ids(text)
    return {"ids": ids, "text": text, "section": (sections or {}).get(text), "others": _others(lines, ids, text)}


def _resolves_to(pair, lines, bases):
    found = [find(lines, pair[k]) for k in ("a", "b")]
    return all(found) and {dream_check.base(l) for l in found} == bases


def record(data, lines, contradictions, now, sections=None):
    """Store the reported contradictions that are new -> their ids. A known pair is left as it is; one that is only
    known as `gone` opens again, an ask-only one first. A report naming a missing, superseded or single entry is ignored."""
    added = []
    for c in contradictions:
        if not (isinstance(c, dict) and isinstance(c.get("a"), str) and isinstance(c.get("b"), str)):
            continue
        a, b = _reported(lines, c["a"]), _reported(lines, c["b"])
        if not a or not b or dream_check.superseded_by(a) or dream_check.superseded_by(b):
            continue
        bases = {dream_check.base(a), dream_check.base(b)}
        if len(bases) != 2:
            continue
        sides = [_side(a, lines, sections), _side(b, lines, sections)]
        pid = dream_check.text_id(json.dumps(sorted([s["ids"], s["text"]] for s in sides), ensure_ascii=False))
        known = [p for i, p in data["pairs"].items() if i == pid or _resolves_to(p, lines, bases)]
        if known:
            if all(p["state"] == "gone" for p in known):
                min(known, key=lambda p: not p["ask_only"]).update(state="open", closed=None, judged=None, asked=None, missed=0)
            continue
        note = redact.redact_text(redact.mask_pem_lines(str(c.get("note") or "")))
        data["pairs"][pid] = {"id": pid, "note": note, "first_seen": P.iso_utc(now), "a": sides[0], "b": sides[1],
                              "state": "open", "judged": None, "why": None, "missed": 0, "asked": None,
                              "ask_only": False, "closed": None}
        added.append(pid)
    return added


def _loser(lines, a, b):
    """The side ("a" or "b") whose mark names the other side; None."""
    for key, line, other in (("a", a, b), ("b", b, a)):
        ref = dream_check.superseded_by(line)
        winner = ref and dream_check.find_entry(ref, lines)
        if winner and dream_check.base(winner) == dream_check.base(other):
            return key
    return None


def _drop(pair, now, res):
    """Close a second pair on the same two lines; sync reports it closed, not changed."""
    close(pair, "gone", "run", now)
    res["closed"].append(pair["id"])
    if pair["id"] in res["changed"]:
        res["changed"].remove(pair["id"])


def sync(data, lines, now, sections=None):
    """Bring the open pairs up to the files -> {"closed": [ids], "changed": [ids]}. A pair is `settled` when a side
    already carries the mark naming the other one (a run that stopped after writing the files). It is `gone` when a
    side is missing, both are one line, a side is marked for another entry, or another pair on the same two lines is
    open, answered or `no_conflict`. A changed pair loses its judgment and its question."""
    res = {"closed": [], "changed": []}
    held = {p["id"]: bool(p["asked"] or p["ask_only"]) for p in open_pairs(data)}
    for pair in open_pairs(data):
        a, b = find(lines, pair["a"]), find(lines, pair["b"])
        marked = a and b and (dream_check.superseded_by(a) or dream_check.superseded_by(b))
        loser = _loser(lines, a, b) if marked else None
        if not a or not b or dream_check.base(a) == dream_check.base(b) or (marked and not loser):
            close(pair, "gone", "run", now)
            res["closed"].append(pair["id"])
            continue
        if loser:
            line = dream_check.plain(a if loser == "a" else b)
            was = {"from": "archive", "line": line}
            note = pair.get("pending")   # of the run or answer that stopped here: the mark does not say where it was
            if note and note["loser"] == loser and dream_check.base(note["line"]) == dream_check.base(line):
                was = {"from": note["from"], "line": note["line"]}
            close(pair, "settled", "run", now, loser=loser, **was)
            res["closed"].append(pair["id"])
            continue
        changed = False
        for key, line in (("a", a), ("b", b)):
            text = dream_check.base(line)
            if text != pair[key]["text"]:
                changed = True
                pair[key].update(ids=_ids(text), text=text)
            pair[key]["section"] = (sections or {}).get(text, pair[key]["section"])
        if changed:
            pair.update(judged=None, asked=None, missed=0)
            res["changed"].append(pair["id"])
    bases = {dream_check.base(l) for l in lines}
    for pair in data["pairs"].values():   # remember who cites the ids now, for the sides that are where they were
        for side in (pair["a"], pair["b"]):
            if side["text"] in bases:
                side["others"] = _others(lines, side["ids"], side["text"])
    done = [p for p in data["pairs"].values() if p["state"] in ("answered", "no_conflict")]
    for pair in open_pairs(data):
        on = {pair["a"]["text"], pair["b"]["text"]}
        if any(_resolves_to(p, lines, on) for p in done):
            _drop(pair, now, res)
    kept = {}
    for pair in sorted(open_pairs(data), key=lambda p: not held[p["id"]]):   # stable: then oldest first
        first = kept.setdefault(frozenset((pair["a"]["text"], pair["b"]["text"])), pair)
        if first is pair:
            continue
        first["ask_only"] = first["ask_only"] or pair["ask_only"]
        _drop(pair, now, res)
    return res


def open_pairs(data):
    return sorted((p for p in data["pairs"].values() if p["state"] == "open"),
                  key=lambda p: (p["first_seen"], p["id"]))


def close(pair, state, by, now, **fields):
    """`by` is "run" or "user"; `fields` fill closed.run, loser, from, line and evidence."""
    pair.pop("pending", None)
    pair["state"] = state
    pair["closed"] = {"at": P.iso_utc(now), "by": by, "run": None, "loser": None, "from": None, "line": None,
                      "evidence": None, **fields}


def reopen(pair, now):
    """Open a closed pair again, to be asked: the next run must not settle it the same way."""
    pair.pop("pending", None)
    pair.update(state="open", ask_only=True, asked=None, judged=None, closed=None)
