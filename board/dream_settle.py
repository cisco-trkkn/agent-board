#!/usr/bin/env python3
"""dream_settle: the state changes of a contradiction pair on the live files: settle, ask, answer and reopen
(spec docs/superpowers/specs/2026-12-31-memory-self-resolve-design.md).

answer() and reopen() hold the project's run.lock (which guards pairs.json) and the context lock. A file that gains an
entry is written before the one that loses it, each through a temp file and rename, so a stop between two writes leaves
the entry twice, never nowhere, and the same call finishes the job. Questions are opened and withdrawn outside the
context lock. Test: tests/test_dream_settle.py."""
import contextlib
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import context  # noqa: E402
import dream_actions  # noqa: E402
import dream_check  # noqa: E402
import dream_pairs  # noqa: E402
import dream_paths as P  # noqa: E402
import questions  # noqa: E402
import redact  # noqa: E402

LABELS = {"a": "A is right", "b": "B is right", "both": "Both are true"}
SHOWN = 700   # characters of an entry in a question


# ---------------------------------------------------------------- the two pure text changes

def _names(ref, line):
    """True when a superseded mark's id `ref` can stand for `line`."""
    if ref.startswith("~"):
        return ref[1:] == dream_check.text_id(dream_check.base(line))
    return ref in dream_check.ids_of(line)


def _without(text, drop):
    """`text` without the entry lines `drop` names."""
    return "".join(l for l in text.splitlines(keepends=True) if not (l.startswith("- ") and drop(l.rstrip("\n"))))


def _appended(text, section, line, core):
    """`line` added under `section`; an archive that does not exist starts with its title and the four headings."""
    if not text.strip():
        first = core.split("\n", 1)[0]
        name = first[2:].split(":", 1)[0] + ": " if first.startswith("# ") else ""
        text = f"# {name}archived agent context\n\n{dream_check.SKELETON}"
    return context.append_missing(text, [(section, line)])


def settle_texts(core, arch, loser, winner, today):
    """(core, arch) with `loser` superseded by `winner`: moved from the core into the same section of the archive, or
    marked where it is in the archive. A call on texts that already say so changes nothing; a second call after only
    the archive was written finishes it. ValueError when either line is missing."""
    entries = context.entries(core) + context.entries(arch)
    lines = [l for _, l in entries]
    gone, stays = dream_check.base(loser), dream_check.base(winner)
    in_core = [(s, l) for s, l in context.entries(core) if dream_check.base(l) == gone]
    in_arch = [l for _, l in context.entries(arch) if dream_check.base(l) == gone]
    if not (in_core or in_arch) or stays not in {dream_check.base(l) for l in lines}:
        raise ValueError("an entry of the pair is gone")
    marked = [l for l in in_arch if dream_check.superseded_by(l)]
    if marked and not any(_names(dream_check.superseded_by(l), winner) for l in marked):
        raise ValueError("superseded by another entry")
    mark = " · superseded by " + dream_check.entry_id(winner, lines)
    if in_core:
        section, line = in_core[0]
        core = _without(core, lambda l: dream_check.base(l) == gone)
        if not marked and not in_arch:
            return core, _appended(arch, section, f"{line} · archived {today}{mark}", core)
    if in_arch and not marked:
        arch = "".join(l.rstrip("\n") + mark + "\n" if l.rstrip("\n") == in_arch[0] else l
                       for l in arch.splitlines(keepends=True))
    return core, arch


def unsettle_texts(core, arch, closed):
    """(core, arch) with one closed record undone: the mark gone and, for a loser that was in the core, the line back
    there. Unchanged when that is already so; ValueError when the entry is in neither place."""
    gone = dream_check.base(closed["line"])
    marked = [(s, l) for s, l in context.entries(arch) if dream_check.base(l) == gone and dream_check.superseded_by(l)]
    if closed["from"] == "core":
        if marked:
            core = context.append_missing(core, [(marked[0][0], closed["line"])])
            arch = _without(arch, lambda l: dream_check.base(l) == gone and dream_check.superseded_by(l))
        elif gone not in {dream_check.base(l) for _, l in context.entries(core)}:
            raise ValueError("the entry is gone")
        return core, arch
    if marked:
        line = marked[0][1]
        return core, "".join(dream_check.plain(line) + "\n" if l.rstrip("\n") == line else l
                             for l in arch.splitlines(keepends=True))
    if gone not in {dream_check.base(l) for _, l in context.entries(arch)}:
        raise ValueError("the entry is gone")
    return core, arch


# ---------------------------------------------------------------- the files

def _read(project):
    cp, ap = context.context_path(project), context.archive_path(project)
    return tuple(p.read_text() if p.is_file() else "" for p in (cp, ap))


def _lines(texts):
    return [l for t in texts for _, l in context.entries(t)]


def _write(project, old, new, core_first):
    """Write the changed files, the one that gains an entry first. The archive is never removed."""
    paths = (context.context_path(project), context.archive_path(project))
    for i in ((0, 1) if core_first else (1, 0)):
        if new[i] != old[i]:
            dream_actions._atomic(paths[i], new[i])


def _core_side(pair, core, lines):
    """The two lines of an open pair that can be asked about, None when one is missing or superseded, or neither is in
    the core."""
    a, b = (dream_pairs.find(lines, pair[k]) for k in ("a", "b"))
    if not a or not b or dream_check.superseded_by(a) or dream_check.superseded_by(b):
        return None
    in_core = {dream_check.base(l) for l in _lines((core,))}
    return (a, b) if {dream_check.base(a), dream_check.base(b)} & in_core else None


def _shown(line):
    text = redact.redact_text(redact.mask_pem_lines(dream_check.base(line)))
    return text if len(text) <= SHOWN else text[:SHOWN - 1] + "…"


# ---------------------------------------------------------------- questions

def ask_due(project, data, now, ask_only_only=False):
    """Open the question of each pair that is due: open, not asked yet, a side in the core, and judged unproven or
    ask-only (only the latter with `ask_only_only`). Sets `asked` in `data`, which the caller saves. -> [pair ids]
    The caller holds run.lock."""
    texts = _read(project)
    lines, asked = _lines(texts), []
    for pair in dream_pairs.open_pairs(data):
        due = pair["ask_only"] or (not ask_only_only and pair["judged"] is not None)
        sides = due and not pair["asked"] and _core_side(pair, texts[0], lines)
        if not sides:
            continue
        a, b = sides
        try:
            questions.open_q(questions.default_run, project, "memory", f"memory {pair['id']}", f"memory:{pair['id']}",
                             "Which entry is right?", list(LABELS), evidence=f"A: {_shown(a)}\nB: {_shown(b)}",
                             ref={k: dream_check.text_id(dream_check.base(l)) for k, l in (("a", a), ("b", b))})
        except Exception as e:  # noqa: BLE001 -- `asked` stays empty: the next call tries again
            print(f"dream: {project}: could not ask about {pair['id']}: {e}", file=sys.stderr)
            continue
        pair["asked"] = P.iso_utc(now)
        asked.append(pair["id"])
    return asked


def withdraw_question(project, pid, reason):
    try:
        questions.withdraw(questions.default_run, project, reason, key=f"memory:{pid}")
    except Exception as e:  # noqa: BLE001 -- a stale question only gets a "withdrawn" reply when it is tapped
        print(f"dream: {project}: could not withdraw the question of {pid}: {e}", file=sys.stderr)


# ---------------------------------------------------------------- answer and reopen

@contextlib.contextmanager
def _locks(project):
    """Yields True with run.lock and the context lock held, else False."""
    with dream_actions._idle(project) as idle:
        if not idle:
            yield False
            return
        lock = context.locked(project, wait=dream_actions.WAIT)
        try:
            lock.__enter__()
        except ValueError:
            yield False
            return
        try:
            yield True
        finally:
            lock.__exit__(None, None, None)


def answer(project, pid, choice, now, by, seen=None, withdraw=True):
    """Apply the user's answer: "a" or "b" supersedes the other entry, "both" keeps the two. `seen` is the question's
    ref, the text ids of the entries it showed. -> ("applied" | "withdrawn" | "later", text)"""
    with _locks(project) as held:
        if not held:
            return "later", "the nightly run or another writer is working"
        result = _answer(project, pid, choice, now, seen)
    if result[0] == "applied" and withdraw:
        withdraw_question(project, pid, f"answered by {by}")
    return result


def _answer(project, pid, choice, now, seen):
    if choice not in LABELS:
        return "withdrawn", f"not an answer: {choice}"
    texts = _read(project)
    lines = _lines(texts)
    data = dream_pairs.load(project, lines, now)
    pair = data["pairs"].get(pid)
    if not pair:
        return "withdrawn", "unknown pair"
    done = ("applied", f"memory {pid}: {LABELS[choice]}")

    def refused(why):
        pair["asked"] = None   # the question goes with its withdrawn answer: ask again while the pair stands
        dream_pairs.save(project, data)
        return "withdrawn", why
    loser = {"a": "b", "b": "a", "both": None}[choice]
    if pair["state"] != "open":
        same = pair["state"] == "answered" and pair["closed"]["loser"] == loser
        return done if same else ("withdrawn", "the pair was closed meanwhile")
    found = {k: dream_pairs.find(lines, pair[k]) for k in ("a", "b")}
    was = pair.get("pending")
    if was and not any(dream_check.superseded_by(l) and dream_check.base(l) == dream_check.base(was["line"])
                       for l in lines):
        was = None   # nothing of it was written, or its text is gone: the note binds no answer
    if was and was["loser"] != loser:   # half settled: only the first answer finishes it
        return refused("the pair was closed meanwhile")
    want = seen or {k: dream_check.text_id(pair[k]["text"]) for k in ("a", "b")}
    if not all(found.values()) or any(dream_check.text_id(dream_check.base(found[k])) != want.get(k) for k in found):
        pair.update(judged=None, missed=0)   # judged again, on the text it has now
        return refused("an entry changed since the question")
    if any(dream_check.superseded_by(found[k]) for k in found if k != loser):
        return refused("an entry is already superseded")
    if not loser:
        dream_pairs.close(pair, "answered", "user", now)
        dream_pairs.save(project, data)
        return done
    line = found[loser]
    winner = found["a" if loser == "b" else "b"]
    note = pair.get("pending")
    if not (was and dream_check.superseded_by(line)):
        # noted before the files change: after a stop the marked line no longer says where the loser was
        in_core = dream_check.base(line) in {dream_check.base(l) for l in _lines(texts[:1])}
        was = pair["pending"] = {"loser": loser, "from": "core" if in_core else "archive", "line": dream_check.plain(line)}
    try:
        new = settle_texts(*texts, line, winner, context._today(now))
    except ValueError as e:
        pair["pending"] = note   # nothing was written: the note stays as it was
        if not note:
            del pair["pending"]
        return refused(str(e))
    dream_pairs.save(project, data)
    _write(project, texts, new, core_first=False)
    del pair["pending"]
    dream_pairs.close(pair, "answered", "user", now, **was)
    dream_pairs.save(project, data)
    return done


def apply_answer(project, row, run, add_line, now):
    """The answer of a `memory` question row (questions.tick calls this). A failed write is left for a later tick."""
    pid = str(row.get("key") or "").partition(":")[2]
    try:
        return answer(project, pid, row.get("answer"), now, row.get("answered_by") or "desk", seen=row.get("ref"),
                      withdraw=False)   # tick marks this row; withdrawing it here would make that fail
    except (OSError, ValueError) as e:
        print(f"dream: {project}: answer for {pid} not applied yet: {e}", file=sys.stderr)
        return "later", str(e)


def _closed_on_the_same_lines(data, pair, lines):
    """The id of the answered or `no_conflict` pair on the two lines of `pair`, else None."""
    def on(p):
        found = [dream_pairs.find(lines, p[k]) for k in ("a", "b")]
        return {dream_check.base(l) for l in found} if all(found) else None
    mine = on(pair)
    return next((i for i, p in data["pairs"].items()
                 if p["state"] in ("answered", "no_conflict") and mine and on(p) == mine), None)


def _open_again(pair, now):
    dream_pairs.reopen(pair, now)
    pair.pop("pending", None)   # a close that sync found leaves it, and it would refuse the next answer


def _ask_again(project, data, pids, now):
    """Ask about reopened pairs. Each old question goes first: an answered one that was never marked applied would
    come back for the new question, and its answer would close the pair again."""
    for pid in pids:
        withdraw_question(project, pid, "reopened")
    if ask_due(project, data, now):
        dream_pairs.save(project, data)


def reopen(project, pid, now):
    """Undo how a pair was closed and ask about it. -> "reopened <pid>" | "not closed" | "unknown pair" |
    "the entry is gone" | "busy" """
    with dream_actions._idle(project) as idle:
        if not idle:
            return "busy"
        lock = context.locked(project, wait=dream_actions.WAIT)
        try:
            lock.__enter__()
        except ValueError:
            return "busy"
        try:
            texts = _read(project)
            data = dream_pairs.load(project, _lines(texts), now)
            pair = data["pairs"].get(pid)
            if not pair:
                return "unknown pair"
            if pair["state"] == "open":
                return "not closed"
            first = pair["state"] == "gone" and _closed_on_the_same_lines(data, pair, _lines(texts))
            if first:   # the next sync would drop this one again
                return f"{pid} was dropped as a second pair of {first}: reopen {first} instead"
            closed = pair["closed"] or {}
            if closed.get("loser"):
                try:
                    new = unsettle_texts(*texts, closed)
                except ValueError:
                    return "the entry is gone"
                _write(project, texts, new, core_first=True)
            elif not all(dream_pairs.find(_lines(texts), pair[k]) for k in ("a", "b")):
                return "the entry is gone"
            _open_again(pair, now)
            dream_pairs.save(project, data)
        finally:
            lock.__exit__(None, None, None)
        _ask_again(project, data, [pid], now)
    return f"reopened {pid}"


def on_reverted(project, run, now=None):
    """After a Revert restored the files: open again, and ask about, each pair the run closed, and each settlement found
    without a run whose mark the Revert removed. The caller holds run.lock."""
    if not dream_pairs.pairs_path(project).is_file():
        return
    now = time.time() if now is None else now
    lines = _lines(_read(project))
    data = dream_pairs.load(project, lines, now)
    marked = {dream_check.base(l) for l in lines if dream_check.superseded_by(l)}
    again = []
    for pair in data["pairs"].values():
        closed = pair["closed"]
        if not closed:
            continue
        unmarked = pair["state"] == "settled" and closed["run"] is None and closed["line"] \
            and dream_check.base(closed["line"]) not in marked
        if (closed["by"] == "run" and closed["run"] == run) or unmarked:
            _open_again(pair, now)
            again.append(pair["id"])
    dream_pairs.save(project, data)
    _ask_again(project, data, again, now)
