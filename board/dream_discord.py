#!/usr/bin/env python3
"""dream_discord: the nightly memory run's Discord side (Task 5, G11): the changes post with Revert, the settled
pairs and the filed proposals, the critical line after three failed nights, and the click handler.

Structure follows discord_ideas. Differences that change behaviour: the outbox is always the project's own
(tc_env.discord_dir), results are new `post` ops (the bridge's `edit` would drop the other button), there is no request
file or separate lock (state lives in <p>.dream.json and filed.json, guarded by the context lock in dream_actions), and
click() refuses an id for another project. Test: tests/test_dream_discord.py."""
import os
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import discord_feed  # noqa: E402
import dream_actions  # noqa: E402
import dream_check  # noqa: E402
import redact  # noqa: E402
import tc_env  # noqa: E402

CID_RE = re.compile(r"^ab:dream:(revert|file):([A-Za-z0-9][A-Za-z0-9._-]*):(\d{8}-\d{4})$")
TEXT_MAX = 1900
CID_MAX = 100
FILED_MAX = 150   # characters of a filed proposal in the post
FILED_LINES = 8   # filed proposals named in the post
LINE_MAX, LINES_MAX = 330, 1300   # characters of one settled line, and of all of them
PART_MIN = 12   # characters each entry and the quote keep in a settled line
SUMMARY_MIN = 150   # characters of the summary that the lists leave free


def _write(project, op):
    discord_feed.outbox_write(tc_env.discord_dir(project), op)


def _has_channel(project):
    return bool(discord_feed.channel_of(project))


def _post(text, tier, key, mention=False, **extra):
    return dict({"op": "post", "text": text[:TEXT_MAX], "tier": tier, "mention_user": mention, "key": key}, **extra)


def _filed_note(res):
    """Why some proposals were not filed: first in the post, so the cut at TEXT_MAX never takes it."""
    return res["filed_note"] + "\n" if res.get("filed_note") else ""


def _filed_lines(res, shown=FILED_LINES):
    filed = res.get("filed") or []
    lines = [f'filed: {i["kind"]} "{" ".join(i["text"].split())[:FILED_MAX]}"' for i in filed[:shown]]
    if len(filed) > shown:
        lines.append(f"… and {len(filed) - shown} more filed")
    return "".join(l + "\n" for l in lines)


def _clean(text):
    """The entries in pairs.json are unredacted: all text of a settled pair goes through here."""
    return redact.redact_text(redact.mask_pem_lines(str(text)))


def _shares(texts, room):
    """`texts` cut to `room` characters together; what a short one leaves goes to the longer ones."""
    out = list(texts)
    for left, i in zip(range(len(out), 0, -1), sorted(range(len(out)), key=lambda i: len(out[i]))):
        if len(out[i]) > room // left:
            out[i] = out[i][:room // left - 1] + "…"
        room -= len(out[i])
    return out


def _settled_line(row, limit):
    """One pair in at most `limit` characters: the evidence head stays, the entries and the quote share the rest. A
    ref too long for that keeps its end."""
    ev = row["evidence"]
    ref = " ".join(_clean(ev["ref"]).split())
    if ev["kind"] == "commit":
        ref = ref[:12]
    line = '⚖️ {}: kept "{}" over "{}" · {} {}, {}: "{}"'
    empty = len(line.format(row["pair"], "", "", ev["kind"], "", ev["day"], ""))
    longest = limit - empty - 3 * PART_MIN
    if len(ref) > longest:
        ref = "…" + ref[1 - longest:]
    kept, gone = (dream_check.fact(_clean(row[k]))[2:] for k in ("kept", "superseded"))
    kept, gone, quote = _shares([kept, gone, " ".join(_clean(ev["quote"]).split())], limit - empty - len(ref))
    return line.format(row["pair"], kept, gone, ev["kind"], ref, ev["day"], quote)


def _settled_block(res):
    settled = res.get("settled") or []
    if not settled:
        return ""
    limit = min(LINE_MAX, LINES_MAX // len(settled))
    head = f"settled with proof (undo one: tmux-ctl context dream-reopen {res['project']} <pair>):\n"
    return head + "".join(_settled_line(r, limit) + "\n" for r in settled)


def _settled_file(res):
    """out/settled.txt, the full texts of the settled pairs; None when there is nothing to write or it cannot be."""
    if not (res.get("settled") and res.get("run_dir")):
        return None
    out = Path(res["run_dir"]) / "out" / "settled.txt"
    text = "".join(f"pair {r['pair']}\nkept: {_clean(r['kept'])}\nsuperseded: {_clean(r['superseded'])}\n"
                   f"evidence: {e['kind']} {_clean(e['ref'])}, {e['day']}: \"{_clean(e['quote'])}\"\n\n"
                   for r in res["settled"] for e in [r["evidence"]])
    try:
        out.write_text(text, encoding="utf-8", errors="replace")
    except OSError as e:
        print(f"dream: could not write {out}: {e}", file=sys.stderr)
        return None
    return out


def _fit(res, learned, room):
    """The transcript list, the filed lines and the summary in `room` characters, for a post with settled lines: the
    filed list shrinks first, then the summary; a transcript line that would crowd out the summary goes whole, so no
    `drop <id>` id is cut."""
    summary = res.get("summary") or ""
    keep = min(len(summary), SUMMARY_MIN)
    most = max(room - keep - len(_filed_lines(res, 0)), 0)
    if len(learned) > most:
        learned = learned[:learned[:most].rfind("\n") + 1]
    shown = FILED_LINES
    filed = _filed_lines(res, shown)
    while shown and len(learned) + len(filed) + len(summary) > room:
        shown -= 1
        filed = _filed_lines(res, shown)
    return learned + filed + summary[:max(room - len(learned) - len(filed), 0)]


def post_run(res):
    """The changes post, with one line per settled pair. An unchanged night that filed something, or could not, posts
    one post without buttons. True when the post was written."""
    p, run = res["project"], res["run"]
    if res.get("outcome") not in ("ok", "unchanged") or res.get("dry_run") or not _has_channel(p):
        return False
    if res["outcome"] == "unchanged":
        if not (res.get("filed") or res.get("filed_note")):
            return False
        op = _post(("🌙 memory: no changes\n" + _filed_note(res) + _filed_lines(res)).rstrip("\n"), "progress", f"dream-{p}-{run}")
        discord_feed._check(op)
        _write(p, op)
        return True
    c = res.get("counts") or {}
    k, n = len(res.get("proposals") or []), len(res.get("contradictions") or [])
    if not (any(c.get(x, 0) for x in ("merged", "archived", "stale", "added")) or k or res.get("settled")):
        return False
    learned = "".join(f"+ {i['entry']} · src:{i['id']}\n" for i in res.get("from_sessions") or [])
    if learned:   # before the summary, so a cut at TEXT_MAX takes the summary, not the list
        learned = "from lead transcripts (reply `drop <id>` to remove one):\n" + learned
    head = (f"🌙 memory: merged {c.get('merged', 0)}, archived {c.get('archived', 0)}, stale {c.get('stale', 0)}, "
            f"added {c.get('added', 0)}; {k} proposals; {n} contradictions\n{_filed_note(res)}")
    cid = f"ab:dream:revert:{p}:{run}"
    tail = f"\nrevert: tmux-ctl context dream-revert {p} {run}" if len(cid) > CID_MAX else ""
    settled = _settled_block(res)
    if settled:
        head += settled
        text = head + _fit(res, learned, TEXT_MAX - len(tail) - len(head))
    else:
        text = head + learned + _filed_lines(res) + (res.get("summary") or "")
    extra = {}
    diff = Path(res["run_dir"]) / "out" / "diff.txt" if res.get("run_dir") else None
    files = [os.path.abspath(f) for f in (diff, _settled_file(res)) if f and f.is_file()]
    if files:
        extra["files"] = files
    if tail:
        text = text[:TEXT_MAX - len(tail)] + tail
    else:
        extra["buttons"] = [{"label": "Revert", "style": 4, "custom_id": cid}]
    changes = _post(text, "progress", f"dream-{p}-{run}", **extra)
    discord_feed._check(changes)
    _write(p, changes)
    return True


def post_failure(res):
    """The critical line, only on the night `failures` becomes exactly 3."""
    p = res["project"]
    if res.get("outcome") != "failed" or res.get("failures") != 3 or res.get("dry_run") or not _has_channel(p):
        return False
    _write(p, _post(f"🌙 memory: {p} failed 3 nights running — {res.get('check')}", "critical", f"dream-{p}-fail-{res['run']}", True))
    return True


def notify(res):
    if res.get("outcome") == "failed":
        post_failure(res)
    elif res.get("outcome") in ("ok", "unchanged"):
        res["posted"] = post_run(res)


def click(project, user, cid, now):
    """The audit result of one `ab:dream:` click. Acting clicks write their result as a new post; others change nothing."""
    m = CID_RE.match(cid or "")
    if not m:
        return "unknown"
    act, p, run = m.groups()
    if p != project:
        return "ignored"
    try:
        if act == "revert":
            result = dream_actions.revert(p, run)
            note = (f"↩️ memory run {run} reverted", f"dream-{p}-{run}-reverted") if result == "reverted" else None
        else:
            result = dream_actions.file_proposals(p, run)
            n = re.match(r"filed (\d+)", result)
            note = (f"📌 filed {n.group(1)} proposals", f"dream-{p}-{run}-filed") if n and int(n.group(1)) > 0 else None
        if note and _has_channel(p):
            _write(p, _post(note[0], "progress", note[1]))
        return result
    except Exception as e:  # noqa: BLE001 -- one bad click is audited, never raised into the controls loop
        return f"error: {type(e).__name__}"
