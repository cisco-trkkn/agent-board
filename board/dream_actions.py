#!/usr/bin/env python3
"""dream_actions: Revert, and the filing of proposals, of the nightly memory run (Task 5, G8-G9, S10).

Both take the context lock for at most 3 s (`busy` when it stays held: the board's overview tick must not wait longer) and
return the result text the Discord click audits and the CLI prints. Path helpers come from dream_paths, never dream.py.
Nothing inside `context.locked` calls `context.add` (lockf is per process: a nested add would drop the lock)."""
import contextlib
import fcntl
import glob
import hashlib
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import context  # noqa: E402
import dream_check  # noqa: E402
import dream_paths as P  # noqa: E402
import redact  # noqa: E402

WAIT = 3
MAX_FILE = 100
OBSERVER_TIMEOUT = 10


def _atomic(path, text):
    tmp = path.with_name(f".{path.name}.tmp")
    tmp.write_text(text)
    os.replace(tmp, path)


@contextlib.contextmanager
def _idle(project):
    """Yields True when no nightly run holds D/dream/<p>/run.lock, else False. The lock is held only for the check's duration."""
    path = P.project_dir(project) / "run.lock"
    if not path.is_file():
        yield True
        return
    try:
        fd = open(path, "a")
    except OSError:
        yield True
        return
    try:
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            yield False
            return
        yield True
    finally:
        fd.close()


def _keyed(texts):
    """{(base, n): (file, section, line)} for the entries of (core, archive); n counts a repeated base."""
    out, seen = {}, {}
    for file, text in enumerate(texts):
        for section, line in context.entries(text):
            b = dream_check.base(line)
            seen[b] = seen.get(b, -1) + 1
            out[(b, seen[b])] = (file, section, line)
    return out


def _edited(text, title, gone, new):
    """`text` without the lines of the `gone` entries (their positions among its bullets) and with the `new` rows."""
    if new and not text.strip():   # the file did not exist before the run
        text = f"{title}\n\n{dream_check.SKELETON}"
    lines, n = [], -1
    for l in text.splitlines(keepends=True):
        if l.startswith("- "):
            n += 1
            if n in gone:
                continue
        lines.append(l)
    return context.append_missing("".join(lines), new)


def _title(live, file):
    first = live.split("\n", 1)[0]
    return first if first.startswith("# ") else f"# {'archived' if file else 'shared'} agent context"


def _since(pre, before, live):
    """The (core, archive) of a Revert that stopped between its two writes: what they were before the first attempt
    (`pre`), plus the entries written since, which are in neither `pre` nor the run's `before`."""
    known = {l for t in (*pre, *before) for _, l in context.entries(t)}
    new = [[(s, l) for s, l in context.entries(t) if l not in known] for t in live]
    replaced = {dream_check.base(l) for rows in new for _, l in rows}
    out = []
    for file, text in enumerate(pre):
        gone = {n for n, (_, l) in enumerate(context.entries(text)) if dream_check.base(l) in replaced}
        out.append(_edited(text, _title(live[file], file), gone, new[file]) if gone or new[file] else text)
    return tuple(out)


def three_way(before, after, live, merged):
    """(core, archive) after undoing one run: `before` it, plus every change made since `after` it, taken from `live`.
    Each of the three is (core text, archive text), "" for a file that did not exist; `merged` is the run report's
    changed.merged. The texts of `before` come back untouched when nothing changed since the run."""
    old, then, now = _keyed(before), _keyed(after), _keyed(live)
    changed = {k for k in set(then) | set(now) if then.get(k) != now.get(k)}
    if not changed:
        return before
    result = dict(old)
    for k in changed:
        if k in now:
            result[k] = now[k]
        else:
            result.pop(k, None)
    for m in merged:   # a merged line touched since the run stands for its originals, so they stay gone
        into = {k for k, v in then.items() if v[2][:60] == m.get("into")}
        if into & changed:
            for k in [k for k, v in old.items() if v[2][:60] in m.get("from", [])]:
                if k not in then and k not in now:   # an original the run itself removed, not one that starts like it
                    result.pop(k)
    todo = list(result.values())
    while todo:   # the winner a mark names must exist; it may carry a mark of its own
        ref = dream_check.superseded_by(todo.pop()[2])
        if not ref or dream_check.find_entry(ref, [v[2] for v in result.values()]):
            continue
        winner = dream_check.find_entry(ref, [v[2] for v in now.values()])
        for k, v in now.items():
            if v[2] == winner:
                result[k] = v
                todo.append(v)
                break
    out = []
    for file, text in enumerate(before):
        mine = [k for k, v in old.items() if v[0] == file]   # in the order of the file's bullets
        gone = {n for n, k in enumerate(mine) if result.get(k) != old[k]}
        new = [(v[1], v[2]) for k, v in result.items() if v[0] == file and old.get(k) != v]
        out.append(_edited(text, _title(live[file], file), gone, new) if gone or new else text)
    return tuple(out)


def revert(project, run):
    with _idle(project) as idle:
        if not idle:
            return "busy"
        result = _revert(project, run)
        if result == "reverted":
            _reopen_pairs(project, run)
        return result


def _reopen_pairs(project, run):
    """The pairs the reverted run closed are open again. A failure is printed; the Revert stands."""
    try:
        import dream_settle   # here: dream_settle imports this module
        dream_settle.on_reverted(project, run, time.time())
    except Exception as e:  # noqa: BLE001
        print(f"dream: {project}: could not reopen the pairs of run {run}: {e}", file=sys.stderr)


def _revert(project, run):
    try:
        lock = context.locked(project, wait=WAIT)
        lock.__enter__()
    except ValueError as e:
        return "busy" if "locked by another writer" in str(e) else "unknown"
    try:
        state = P.load(project)
        if state.get("reverted") == run:
            return "already reverted"
        bc, ba = P.backup_core(project, run), P.backup_archive(project, run)
        after = P.run_dir(project, run) / "out" / "core.after.md"
        if not P.RUN_ID_RE.match(run or "") or not (bc.is_file() and ba.is_file() and after.is_file()):
            return "unknown"
        newer = state.get("run")
        if not newer:
            return "unknown"
        if newer != run:
            return f"stale: newer run {newer}"
        cp, ap = context.context_path(project), context.archive_path(project)
        before = (bc.read_text(), ba.read_text())
        live = (cp.read_text() if cp.is_file() else "", ap.read_text() if ap.is_file() else "")
        pre = (P.backups_dir() / f"{project}.md.{run}.pre-revert", P.backups_dir() / f"{project}.archive.md.{run}.pre-revert")
        if all(p.is_file() for p in pre):   # an earlier attempt stopped: the live files may be half reverted
            live = _since(tuple(p.read_text() for p in pre), before, live)
        else:
            for path, text in zip(pre, live):
                _atomic(path, text)
        kept_arch = after.with_name("archive.after.md")
        if kept_arch.is_file():
            then_arch = kept_arch.read_text()
        else:   # a run from before it was kept: the live archive stands in, without marks, which no such run wrote
            then_arch = "".join(l for l in live[1].splitlines(keepends=True)
                                if not (l.startswith("- ") and dream_check.superseded_by(l.rstrip("\n"))))
        try:
            report = json.loads(after.with_name("report.json").read_text())
            merged = [m for m in report["changed"]["merged"] if isinstance(m, dict)]
        except (OSError, ValueError, KeyError, TypeError):
            merged = []
        new_core, new_arch = three_way(before, (after.read_text(), then_arch), live, merged)
        if new_arch:
            _atomic(ap, new_arch)
        else:
            ap.unlink(missing_ok=True)
        _atomic(cp, new_core)
        state["reverted"] = run
        state.pop("sources_digest", None)
        P.save(project, state)
        return "reverted"
    finally:
        lock.__exit__(None, None, None)


def pid(kind, text):
    return hashlib.sha1((kind + "\0" + text).encode()).hexdigest()[:12]


def _glob_observer():
    found = glob.glob(str(Path.home() / ".claude" / "plugins" / "**" / "task-observer" / "scripts" / "new-observation.sh"), recursive=True)
    return max(found, key=os.path.getmtime) if found else None


def _observer_script():
    s = os.environ.get("TC_OBSERVER_SCRIPT")
    if s:
        return s if os.path.isfile(s) else None
    return _glob_observer()


def _slug(text, ident):
    words = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:40].strip("-")
    return f"dream-{words}-{ident[:6]}" if words else f"dream-{ident}"


def _note(path, p, run):
    """The note the task-observer log requires (SKILL.md "File format"): frontmatter, then Issue / Suggested improvement /
    Principle. The script created the empty file; `id` is copied from its NNNN- prefix. Prose values are double-quoted (JSON
    strings are valid YAML)."""
    q = json.dumps
    m = re.match(r"(\d+)-", os.path.basename(path))
    ev = "; ".join(str(e) for e in p.get("evidence", [])) or "none cited"
    text = " ".join(str(p["text"]).split())
    return "\n".join([
        "---",
        f"id: {int(m.group(1)) if m else 0}",
        f"title: {q('Nightly memory run: ' + text[:100])}",
        "status: open",
        "type: internal",
        "skill: []",
        "proposes_skill: []",
        "target_file: []",
        'siblings_checked: "none — a proposal from the nightly memory run; no skill family was checked"',
        'area: "agent workflow (nightly memory consolidation)"',
        f"date: {time.strftime('%Y-%m-%d')}",
        f"session_context: {q('nightly memory consolidation run ' + run)}",
        "parked_until:", "resolved:", "resolution:",
        "reference:",
        "commands_verified: none",
        "---", "",
        f"**Issue:** The nightly memory run saw this recur across specs: {ev}.", "",
        f"**Suggested improvement:** {text}", "",
        "**Principle:** Evidence that recurs across specs is a candidate for a rule in the workflow, not only a line in the shared context.", ""])


def _file_observer(script, p, run):
    """-> None when written, else the reason the proposal stays unfiled."""
    ws = os.environ.get("TASK_OBSERVER_WORKSPACE") or str(Path.home() / ".task-observer")
    try:
        r = subprocess.run(["bash", script, _slug(p["text"], pid("observer", p["text"])), ws],
                           capture_output=True, text=True, timeout=OBSERVER_TIMEOUT)
    except (subprocess.TimeoutExpired, OSError):
        return "script failed"
    out = (r.stdout.strip().splitlines() or [""])[-1]
    if r.returncode != 0 or not out.startswith("/"):
        return "script failed"
    with open(out, "a") as f:
        f.write(_note(out, p, run))
    return None


def _filed_path(project):
    return P.project_dir(project) / "filed.json"


def _filed(project):
    try:
        v = json.loads(_filed_path(project).read_text())
        return [x for x in v if isinstance(x, str)] if isinstance(v, list) else []
    except (OSError, ValueError):
        return []


def unfiled(project, proposals):
    """How many of these proposals filed.json does not name."""
    return len({pid(p["kind"], p["text"]) for p in proposals} - set(_filed(project)))


def file_proposals(project, run=None):
    """The `File proposals` click of an old post and the CLI: -> the result text."""
    with _idle(project) as idle:
        if not idle:
            return "busy"
        return file_items(project, run)["text"]


def _clean(text):
    return redact.redact_text(redact.mask_pem_lines(str(text)))


def file_items(project, run=None, filed=None):
    """File the run's proposals that filed.json does not name yet. -> {"text": str, "filed": [{"kind", "text"}], "note": str}.
    `filed` receives each item as it is filed, so a caller still knows them when a later one raises. It does not check
    run.lock: file_proposals does, and the nightly run (which holds it) calls this directly."""
    import ideas
    filed = [] if filed is None else filed

    def out(text, note=""):
        return {"text": text, "filed": filed, "note": note}

    try:
        lock = context.locked(project, wait=WAIT)
        lock.__enter__()
    except ValueError as e:
        return out("busy" if "locked by another writer" in str(e) else "unknown")
    try:
        run = run or P.load(project).get("run")
        if not P.RUN_ID_RE.match(run or ""):
            return out("unknown")
        rp = P.run_dir(project, run) / "out" / "report.json"
        try:
            props = json.loads(rp.read_text()).get("proposals")
        except (OSError, ValueError, AttributeError):
            return out("unknown")
        props = [p for p in props or [] if isinstance(p, dict) and p.get("kind") in ("idea", "observer") and p.get("text")]
        if not props:
            return out("no proposals")
        done = _filed(project)
        todo = [p for p in props if pid(p["kind"], p["text"]) not in done]
        if not todo:
            return out("already filed")
        n = skipped = 0
        script = None
        for p in todo[:MAX_FILE]:
            ident = pid(p["kind"], p["text"])
            if ident in done:   # the same text twice in one report
                continue
            clean = dict(p, text=_clean(p["text"]), evidence=[_clean(e) for e in p.get("evidence", [])])
            if p["kind"] == "idea":
                ideas.add(project, clean["text"], detail="evidence: " + "; ".join(clean["evidence"]))
            else:
                script = script or _observer_script()
                if not script:
                    skipped += 1
                    reason = "no task-observer script"
                    continue
                why = _file_observer(script, clean, run)
                if why:
                    skipped += 1
                    reason = why
                    continue
            filed.append({"kind": p["kind"], "text": clean["text"]})
            done.append(ident)
            P.project_dir(project).mkdir(parents=True, exist_ok=True)
            _atomic(_filed_path(project), json.dumps(done))
            n += 1
        notes = [f"skipped {skipped} observer ({reason})"] if skipped else []
        if len(todo) > MAX_FILE:
            notes.append(f"{len(todo) - MAX_FILE} left over the limit of {MAX_FILE} a run: "
                         f"tmux-ctl context dream-file {project} {run}")
        return out(f"filed {n}" + (f", skipped {skipped} observer ({reason})" if skipped else ""), "; ".join(notes))
    finally:
        lock.__exit__(None, None, None)
