#!/usr/bin/env python3
"""dream_judge: whether one model answer about a pair may replace a memory entry
(spec docs/superpowers/specs/2026-12-31-memory-self-resolve-design.md, "What the script accepts").

A settlement needs a quote found in one piece of the pack held in memory, newer than the losing entry's day, that
is not part of either entry's own record, against an entry that does not rest on the user's words. The script
checks that the evidence is real and newer, not that it proves the point. Whatever is unclear is refused."""
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import context_sources  # noqa: E402
import dream_check  # noqa: E402
import dream_sessions  # noqa: E402
import redact  # noqa: E402

MIN_QUOTE, MIN_LINE = 12, 4   # characters: a quote, or a shorter one that is a whole line
MIN_HELD = 8   # a shorter record line inside an evidence line does not make that line the record's
_USER = re.compile(r"\busers?\b", re.I)
# a double quote of any language, a backtick, or a span in single quotes (an apostrophe inside a word opens none)
_QUOTE_MARK = re.compile(r"""["“”„«»‘`]|(?<!\w)'[^']+'(?!\w)""")
# what a user did with a choice, or has of one; "picks", "browser" or "can" say nothing the user decided
_ATTRIBUTION = re.compile(r"\busers?(\s+\(|,\s*20\d\d|(?<!\bgit user)(?<!\bper user)(?<!\bservice user)\s*:"   # account names
                          r"|['’]s\s+(words?|rules?|choices?|decisions?|rulings?|request|answer|instructions?)\b"
                          r"|\s+(decisions?|rulings?|choices?)\b"
                          r"|(\s+(has|have))?(\s+explicitly)?\s+(said|says|wants?|wanted|asked|decided|prefers|picked|chose|chosen"
                          r"|approved|rejected|confirmed|requires|required|requested|instructed|ruled|told)\b)"
                          r"|\b(per|by)\s+the\s+users?\b", re.I)
_BULLET = re.compile(r"^\s*[-*+•]\s+")


def _fold(text):
    return " ".join(str(text).split())


def _clean(text):
    """The redacted form, in which all text from files and records is compared."""
    return redact.redact_text(redact.mask_pem_lines(str(text)))


def _quotes_user(text):
    """True when `text` names the user and quotes something, or says what the user said or wants."""
    return bool(_ATTRIBUTION.search(text) or (_USER.search(text) and _QUOTE_MARK.search(text)))


def _ref(rec):
    try:
        return context_sources.parse_ref(rec["ref"])
    except (ValueError, KeyError, TypeError):
        return None, {}


def _said_by_assistant(sid, line, home):
    """True only when the transcript row is readable and clearly the assistant's."""
    path = context_sources._transcript(sid, home)
    if not path:
        return False
    try:
        with open(path, encoding="utf-8", errors="replace", newline="\n") as f:
            for n, raw in enumerate(f, 1):
                if n == line:
                    kept = dream_sessions.kept(json.loads(raw))
                    return bool(kept) and kept[0] == "assistant"
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return False
    return False


def user_words(line, section, records, home=None):
    """Why `line` rests on the user's own words, or may; None when it may lose."""
    why = "rests on the user's words: "
    if section not in dream_check.SECTIONS:
        return why + "its section is unknown"
    if section == "Decisions":
        return why + "it stands in Decisions"
    if _quotes_user(_clean(dream_check.base(line))):
        return why + "its text quotes the user"
    for rid in sorted(dream_check.ids_of(line)):
        found = [r for r in records if r.get("id") == rid]
        if not found:
            return why + f"src:{rid} has no record"
        for rec in found:
            kind, parts = _ref(rec)
            if kind is None:
                return why + f"the source of src:{rid} cannot be read"
            if kind == "user":
                return why + f"src:{rid} is the user's"
            if kind == "session" and not _said_by_assistant(parts["sid"], parts["line"], home):
                return why + f"src:{rid} is not clearly the assistant's message"
            if _quotes_user(_clean(rec.get("excerpt"))):
                return why + f"the record of src:{rid} quotes the user"
    return None


def _lines(piece):
    """The lines of a piece as (text, day)."""
    if piece["kind"] == "file":
        return [(l["text"], l["day"]) for l in piece["lines"]]
    return [(t, piece["day"]) for t in piece["text"].splitlines()]


def _is_own(piece, held, quote, pack, records):
    """True when the quoted evidence is part of a record of either entry."""
    ids = dream_check.ids_of(pack["a"]) | dream_check.ids_of(pack["b"])
    if piece["kind"] == "own" or piece.get("src") in ids:
        return True
    own = [r for r in records if r.get("id") in ids]
    sha = piece.get("sha") or (piece["ref"] if piece["kind"] == "commit" else None)
    if sha and any(sha.startswith(p["sha"]) for k, p in map(_ref, own) if k == "commit"):
        return True
    said = [t for r in own for t in (_fold(_BULLET.sub("", x)) for x in _clean(r.get("excerpt")).splitlines()) if t]
    if piece["kind"] == "record":   # a neighbour's record that only repeats an entry proves nothing about it
        said += [t for t in (_fold(_BULLET.sub("", _clean(dream_check.fact(pack[k])))) for k in ("a", "b")) if t]
    for line in held:
        for other in said:
            if quote in other or line in other or (len(other) >= MIN_HELD and other in line):
                return True
    return False


def judge(pack, answer, records, sections, home=None):
    """One answer about `pack`'s pair. `sections` is {"a": section, "b": section} from the files before the run."""
    def unproven(why):
        return {"verdict": "unproven", "why": why}

    if answer.get("pair") != pack["pair"]:
        return unproven("the answer is for another pair")
    verdict = answer.get("verdict")
    if verdict == "no_conflict":
        return {"verdict": "no_conflict"}
    if verdict == "unproven":
        return unproven("the model could not prove it")
    if verdict not in ("a_wrong", "b_wrong"):
        return unproven("unknown verdict")
    loser = verdict[0]
    piece = next((p for p in pack["pieces"] if p["id"] == answer.get("evidence")), None)
    if piece is None:
        return unproven("unknown evidence piece")
    raw = answer.get("quote") if isinstance(answer.get("quote"), str) else ""
    quote = _fold(raw)
    found = [(_fold(t), day) for t, day in _lines(piece) if quote in _fold(t)]
    if len(raw.strip().splitlines()) > 1 or not found:
        return unproven("quote not in the evidence")
    held = [t for t, _ in found]
    if len(quote) < MIN_QUOTE and not (len(quote) >= MIN_LINE and quote in held):
        return unproven("quote too short")
    if _is_own(piece, held, quote, pack, records):
        return unproven("the entry's own record")
    since = dream_check.date_of(pack[loser])
    days = [day for _, day in found]
    if not all(day and day > since for day in days):
        return unproven(f"evidence is not newer than {since}")
    why = user_words(pack[loser], sections.get(loser), records, home)
    if why:
        return unproven(why)
    if piece["kind"] == "record" and not dream_check.ids_of(pack[loser]):
        return unproven("an entry without a source loses only to a file or a commit")
    return {"verdict": "settled", "loser": loser,
            "evidence": {"kind": piece["kind"], "ref": piece["ref"], "day": min(days), "quote": quote}}


def answers(report, packs):
    """{pair id: answer}: the answer of `report` for each pair of `packs`. An item without a text `pair` and
    `verdict` is skipped. A pair with two different verdicts is left out: a model that contradicts itself has proven
    nothing."""
    wanted, out, split = {p["pair"] for p in packs}, {}, set()
    found = report.get("pairs")
    for answer in found if isinstance(found, list) else []:
        if isinstance(answer, dict) and all(isinstance(answer.get(k), str) for k in ("pair", "verdict")) \
                and answer["pair"] in wanted:
            if out.setdefault(answer["pair"], answer)["verdict"] != answer["verdict"]:
                split.add(answer["pair"])
    return {pair: answer for pair, answer in out.items() if pair not in split}
