#!/usr/bin/env python3
"""dream: the nightly memory consolidation run (spec 2026-11-12-memory-consolidation-design.md, plan G1-G12).

For a project key P it copies the shared context core and archive into a run dir, lets `claude -p` condense them there,
checks the result (dream_check) and commits it under the context lock, with backups. A failed run changes no context file.
With the settling switch (file <context dir>/dream.settle, or TC_DREAM_SETTLE=1|0) it also settles the contradictions
that dated evidence proves (class Pairs; spec 2026-12-31-memory-self-resolve-design.md).

  dream.py run <project>|--all [--dry-run] [--force] [--root DIR]
  dream.py report <project>          the last run's out/run.json and report

Tests: board/tests/test_dream.py (fake model: board/tests/fixtures/dream/claude)."""
import argparse
import contextlib
import fcntl
import hashlib
import json
import os
import shutil
import signal
import subprocess
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import context  # noqa: E402
import context_sources  # noqa: E402
import dream_actions  # noqa: E402
import dream_check  # noqa: E402
import dream_discord  # noqa: E402
import dream_evidence  # noqa: E402
import dream_judge  # noqa: E402
import dream_pairs  # noqa: E402
import dream_paths as P  # noqa: E402
import dream_sessions  # noqa: E402
import dream_settle  # noqa: E402
import ideas  # noqa: E402
import metrics  # noqa: E402
import metrics_lead  # noqa: E402
import paneclass  # noqa: E402
import sessions  # noqa: E402
import planview  # noqa: E402
import questions  # noqa: E402
import redact  # noqa: E402
import tc_env  # noqa: E402,F401
import usage  # noqa: E402

REPO = Path(__file__).resolve().parents[1]   # the agent-board checkout that holds this file (F5)
TIMEOUT = 900
GRACE = 3    # seconds between TERM and KILL of the model's process group
REAP = 5     # seconds to collect the killed child's pipes
WEEKLY_MAX = 85
KEEP_DAYS = 14
FIRST_RUN_DAYS = 30
TITLE_MAX = 200           # characters of an open idea's title in inputs/open-ideas.txt
TITLES_BYTES = 20_000     # and of the whole file
SCRUB = ("CLAUDECODE", "CLAUDE_CODE_SESSION_ID", "CLAUDE_CODE_SSE_PORT", "CLAUDE_CODE_MESSAGING_SOCKET",
         "CLAUDE_CODE_MESSAGING_TOKEN", "CLAUDE_CODE_CHILD_SESSION", "TMUX", "TMUX_PANE")
FILES_RE = dream_check.FILES_RE


def projects():
    d = context.context_dir()
    out = []
    for f in sorted(d.glob("*.md")):
        stem = f.name[:-3]
        if stem.endswith(".archive") or not context.PROJECT_RE.fullmatch(stem):
            continue
        out.append(stem)
    return out


def live_session_root(project):
    """The repo of the live tmux session whose group or name is `project` (not a background one), else None."""
    try:
        # paneclass.tmux_cmd(): under launchd $TMUX is unset, so this resolves to agent-board's own server (-L agent-board)
        out = subprocess.run(paneclass.tmux_cmd() + ["list-sessions", "-F", "#{session_name}\t#{session_group}\t#{session_path}\t#{@tc_bg}"],
                             capture_output=True, text=True, timeout=10)
    except (OSError, subprocess.SubprocessError):
        return None
    if out.returncode != 0:
        return None
    for ln in out.stdout.splitlines():
        f = ln.split("\t") + [""] * 4
        name, group, path, bg = f[:4]
        if bg or name.startswith("_web-") or (group or name) != project or not path:
            continue
        r = sessions.root_for(path)
        if r and (Path(r) / ".git").exists():
            return str(Path(r).resolve())
    return None


def resolve_root(project, state, root_arg):
    """S6, in order: the live session, the root remembered in dream.json, --root; else None."""
    r = live_session_root(project)
    if r:
        return r
    for cand in (state.get("root"), root_arg):
        if cand and Path(cand).is_dir():
            return str(Path(cand).resolve())
    return None


def weekly_pct(now):
    """Weekly plan usage in percent from the statusLine tap, or None when unknown (no tap, or its window already reset)."""
    try:
        pl = usage.plan_limits(usage.tap_entries(now, 10 ** 9))
        sd = (pl or {}).get("seven_day")
        pct = sd.get("used_percentage")
        resets = sd.get("resets_at")
        if not isinstance(pct, (int, float)) or isinstance(pct, bool):
            return None
        if isinstance(resets, (int, float)) and resets < now:
            return None
        return pct
    except Exception:
        return None


def _head(root):
    r = subprocess.run(["git", "-C", str(root), "rev-parse", "HEAD"], capture_output=True, text=True)
    return r.stdout.strip() if r.returncode == 0 else ""


def observer_dir():
    return Path(os.environ.get("TASK_OBSERVER_WORKSPACE") or Path.home() / ".task-observer") / "skill-observations" / "observation-log"


def _rd(p):
    return p.read_bytes() if p.is_file() else b""


def _sources(root):
    r = Path(root) / "docs" / "superpowers"
    return sorted(r.glob("ledgers/*/progress.md")) + sorted(r.glob("reports/*.md"))


def transcript_dir(root):
    """Where Claude Code keeps the transcripts of sessions started in `root` (the main checkout, not its worktrees)."""
    return usage.root() / metrics.slug_of(root)


def lead_ids(project, root, since, now):
    """Session ids the lineage file names for [since, now], plus the live lead's (tmux session `project`)."""
    ids = set(metrics_lead.lead_session_ids(transcript_dir(root), tc_env.lineage_dir() / f"{Path(root).name}.jsonl",
                                            since, now))

    def tmux(*args):
        r = subprocess.run(paneclass.tmux_cmd() + list(args), capture_output=True, text=True, timeout=10)
        if r.returncode:
            raise OSError(r.stderr.strip())
        return r.stdout
    sid = planview.lead_entry(project, usage.root().parent, tmux)[0]
    return ids | ({sid} if sid else set())


def digest(project, root, since=None):
    """sha1 over the core, the archive, each ledger progress.md and top-level report (path and bytes, sorted), the byte
    total of the observer log dir and the repo's HEAD sha; with `since`, also the name, size and mtime of each lead
    transcript changed after it (dream_sessions.signature)."""
    h = hashlib.sha1()
    h.update(_rd(context.context_path(project)) + b"\0" + _rd(context.archive_path(project)) + b"\0")
    for f in _sources(root):
        h.update(str(f.relative_to(root)).encode() + b"\0" + f.read_bytes() + b"\0")
    od = observer_dir()
    total = sum(f.stat().st_size for f in od.glob("*.md") if f.is_file()) if od.is_dir() else 0
    h.update(f"observer:{total}\0head:{_head(root)}".encode())
    if since is not None:
        for name, size, mtime in dream_sessions.signature(transcript_dir(root), since):
            h.update(f"\0session:{name}:{size}:{mtime}".encode())
    return h.hexdigest()


def _cited_paths(*texts):
    out = set()
    for t in texts:
        for _, line in dream_check.parse(t)[0]:
            out |= dream_check.files_of(line)
    return out


def _open_ideas(project):
    """The titles of the project's open ideas, newest first, one a line: what the model must not propose again."""
    try:
        rows = [i for i in ideas.load(project) if i["status"] == "open"]
    except (OSError, ValueError) as e:   # a hand-edited file must not fail every night
        print(f"dream: {project}: cannot read the open ideas: {e}", file=sys.stderr)
        return ""
    out, size = [], 0
    for i in sorted(reversed(rows), key=lambda i: i["ts"], reverse=True):
        line = redact.redact_text(redact.mask_pem_lines(i["text"]))[:TITLE_MAX] + "\n"
        size += len(line.encode())
        if size > TITLES_BYTES:
            break
        out.append(line)
    return "".join(out)


def prepare(run_dir, project, root, state, core, archive, now):
    """Build the run dir the prompt reads (the `inputs/ contract` of Task 3's report). core and archive are the texts.
    -> {session id: last JSONL line read} for the lead sessions written under inputs/sessions/."""
    run_dir = Path(run_dir)
    (run_dir / "out").mkdir(parents=True, exist_ok=True)
    (run_dir / "core.md").write_text(core)
    (run_dir / "archive.md").write_text(archive)
    last = P.parse_iso(state.get("last_run"))
    since = last if last is not None else None
    inp = run_dir / "inputs"
    inp.mkdir(exist_ok=True)
    docs = Path(root) / "docs" / "superpowers"
    for f in sorted(docs.glob("ledgers/*/progress.md")):
        if since is None or f.stat().st_mtime > since:
            dst = inp / "ledgers" / f.parent.name / "progress.md"
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(f, dst)
    for f in sorted(docs.glob("reports/*.md")):
        if since is None or f.stat().st_mtime > since:
            (inp / "reports").mkdir(exist_ok=True)
            shutil.copyfile(f, inp / "reports" / f.name)
    od = observer_dir()
    cutoff = since if since is not None else now - FIRST_RUN_DAYS * 86400
    if od.is_dir():
        for f in sorted(od.glob("*.md")):
            try:
                if f.stat().st_mtime > cutoff and project in f.read_text(errors="replace"):
                    (inp / "observer").mkdir(exist_ok=True)
                    shutil.copyfile(f, inp / "observer" / f.name)
            except OSError:
                pass
    after = P.iso_utc(since) if since is not None else f"{FIRST_RUN_DAYS}.days.ago"
    g = subprocess.run(["git", "-C", str(root), "log", "--name-status", f"--since={after}"], capture_output=True, text=True)
    (inp / "gitlog.txt").write_text(g.stdout if g.returncode == 0 else "")
    missing = sorted(p for p in _cited_paths(core, archive)
                     if p != "none" and not p.startswith(("~/", "/")) and not (Path(root) / p).exists())
    (inp / "missing-files.txt").write_text("".join(m + "\n" for m in missing))
    (inp / "open-ideas.txt").write_text(_open_ideas(project))
    msgs, marks = dream_sessions.gather(transcript_dir(root), state, now,
                                        lead_ids(project, root, dream_sessions.since_of(state, now), now))
    dream_sessions.write_inputs(inp / "sessions", msgs)
    return marks


def _kill_group(proc):
    """TERM the child's process group, give the leader a short grace, then KILL the group whether or not the leader
    is still alive (a grandchild may ignore TERM and hold the pipes), and reap with a bound: never hangs the night.
    Returns (stdout, stderr) the child wrote, or ("", "") when the pipes could not be drained."""
    try:
        os.killpg(proc.pid, signal.SIGTERM)
    except (ProcessLookupError, PermissionError):
        pass
    try:
        proc.wait(GRACE)
    except subprocess.TimeoutExpired:
        pass
    try:
        os.killpg(proc.pid, signal.SIGKILL)
    except (ProcessLookupError, PermissionError):
        pass
    try:
        out, err = proc.communicate(timeout=REAP)
    except subprocess.TimeoutExpired:
        out = err = None
        proc.kill()
        for f in (proc.stdout, proc.stderr, proc.stdin):
            try:
                f and f.close()
            except OSError:
                pass
    return out or "", err or ""


def _save_model_output(run_dir, out, err):
    """The model's stdout and stderr, kept in out/ so a night that failed (`model error`, `model exit N`) can be diagnosed."""
    try:
        o = Path(run_dir) / "out"
        o.mkdir(parents=True, exist_ok=True)
        (o / "model.stdout").write_text(out or "")
        (o / "model.stderr").write_text(err or "")
    except OSError:
        pass


def run_model(run_dir, project, now, timeout=None):
    """(failure text or None, info). G6: argv, cwd, scrubbed environment, the prompt on stdin."""
    argv = [os.environ.get("TC_DREAM_CLAUDE") or "claude", "-p", "--model", "sonnet", "--effort", "medium", "--restricted",
            "--tools", "Read,Grep,Glob,Write,Edit", "--permission-mode", "dontAsk",
            "--settings", str(REPO / "claude" / "dream-settings.json"), "--strict-mcp-config", "--disable-slash-commands",
            "--no-session-persistence", "--output-format", "json"]
    prompt = (REPO / "claude" / "dream.md").read_text() \
        + f"\n\nProject: {project}\nToday: {time.strftime('%Y-%m-%d', time.localtime(now))}\nCore cap: {context.CAP} bytes\n"
    env = {k: v for k, v in os.environ.items() if k not in SCRUB}
    try:
        proc = subprocess.Popen(argv, cwd=str(run_dir), env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                stderr=subprocess.PIPE, text=True, start_new_session=True)
    except OSError:
        return "model error", {}
    try:
        out, err = proc.communicate(prompt, timeout=TIMEOUT if timeout is None else timeout)
    except subprocess.TimeoutExpired:
        _kill_group(proc)
        return "model timeout", {}
    _save_model_output(run_dir, out, err)
    if proc.returncode != 0:
        return f"model exit {proc.returncode}", {}
    res = None
    for cand in (out, *reversed(out.strip().splitlines())):
        try:
            res = json.loads(cand)
            break
        except ValueError:
            continue
    if not isinstance(res, dict) or res.get("is_error") is not False:
        return "model error", {}
    u = res.get("usage") if isinstance(res.get("usage"), dict) else {}
    info = {"cost_usd": res.get("total_cost_usd"),
            "tokens": {k: u.get(k) for k in ("input_tokens", "output_tokens", "cache_read_input_tokens", "cache_creation_input_tokens")},
            "model_s": (res.get("duration_ms") or 0) / 1000}
    return None, info


def _restore(project, run, core_before, had_archive):
    """Put both live files back from the backups; plain writes, never os.replace (that is what may have failed)."""
    context.context_path(project).write_bytes(P.backup_core(project, run).read_bytes())
    ap = context.archive_path(project)
    b = P.backup_archive(project, run).read_bytes()
    if b:
        ap.write_bytes(b)
    else:
        ap.unlink(missing_ok=True)


def _excerpt(path, line):
    """The redacted evidence at `line` of an input file; OSError or ValueError when there is none."""
    text = path.read_text(encoding="utf-8", errors="replace")
    text = redact.mask_pem_lines(text)   # the whole file first: a line from inside a key is not recognised on its own
    text = redact.redact_text(context_sources.excerpt_at(text, line))
    return "\n".join(text.split("\n")[:context_sources.MAX_LINES]).rstrip()


def _session_source(run_dir, rel, line):
    """(normalised session ref, excerpt) for an inputs/sessions/<id>.md line: the JSONL line it stands for, read again
    from the transcript by context_sources.capture. OSError or ValueError when there is none."""
    jl = dream_sessions.jsonl_line(Path(run_dir) / rel, line)
    _, ref, excerpt = context_sources.capture(f"session:{Path(rel).name[:-3]}:{jl}", home=str(usage.root().parent))
    return ref, excerpt


def stamp_sources(run_dir, root, report, old_core, old_arch, new_core, new_arch, records, now, from_sessions=None):
    """Give each added entry the id of the input line its `sources` item names (dream_check.check saw there is one).
    An entry cited from inputs/sessions/ gets a `session:` record, and each quote in it must be in that excerpt; it is
    listed in `from_sessions` as {"entry", "id"}. -> (failure text or None, core, archive, records to append).
    Writes nothing."""
    old = [l for t in (old_core, old_arch) for _, l in dream_check.parse(t)[0]]
    refs = {s["entry"]: s["ref"] for s in report.get("sources", [])}
    new_records, texts = [], []
    for text in (new_core, new_arch):
        lines = [l for _, l in dream_check.parse(text)[0]]
        stamped = {}
        for l in dream_check.added(old, lines, report["changed"]["merged"]):
            ref = refs[l[:60]]
            rel, line = ref.rsplit(":", 1)
            if rel.startswith("inputs/sessions/"):
                try:
                    sref, excerpt = _session_source(run_dir, rel, int(line))
                except (OSError, ValueError):
                    return f"source unreadable: {ref}", new_core, new_arch, []
                q = dream_check.unquoted(l, excerpt)
                if q:
                    return f"quote not in source: {q[:60]}", new_core, new_arch, []
                rid, rec = context_sources.make_record(records + new_records, "session", sref, excerpt, now)
                if from_sessions is not None:
                    from_sessions.append({"entry": l[2:82], "id": rid})
            else:
                try:
                    excerpt = _excerpt(Path(run_dir) / rel, int(line))
                except (OSError, ValueError):
                    return f"source unreadable: {ref}", new_core, new_arch, []
                # inputs/ledgers/… and inputs/reports/… are copies of the same paths under the repo's docs/superpowers
                original = Path(root) / "docs" / "superpowers" / Path(rel).relative_to("inputs")
                rid, rec = context_sources.make_record(records + new_records, "report", f"report:{original}:{line}",
                                                       excerpt, now)
            if rec:
                new_records.append(rec)
            stamped[l] = context.with_id(l, rid)
        texts.append("\n".join(stamped.get(l, l) for l in text.split("\n")))
    return None, texts[0], texts[1], new_records


def commit(project, snapshot, new_core, new_archive, run, run_dir, records=()):
    """G8. snapshot = (core text, archive text or None) taken at the start. -> (failure text or None, final core, notice).
    `records` are the sources of the added entries, stored before the files that cite them."""
    snap_core, snap_arch = snapshot
    cp, ap = context.context_path(project), context.archive_path(project)
    try:
        lock = context.locked(project, wait=30)
        lock.__enter__()
    except ValueError as e:
        return f"write failed: {e}", None, None
    try:
        live_core = cp.read_text() if cp.is_file() else ""
        live_arch = ap.read_text() if ap.is_file() else None
        if live_arch != snap_arch:
            return "files changed during the run", None, None
        if live_core != snap_core:
            snap_lines = {l for _, l in context.entries(snap_core)}
            rows = context.entries(live_core)
            if not snap_lines <= {l for _, l in rows}:
                return "files changed during the run", None, None
            extra = [(s, l) for s, l in rows if l not in snap_lines]
            if not extra:
                return "files changed during the run", None, None
            new_core = context.append_missing(new_core, extra)
        P.backups_dir().mkdir(parents=True, exist_ok=True)
        P.backup_core(project, run).write_text(live_core)
        P.backup_archive(project, run).write_text(live_arch or "")
        try:
            context_sources.append(project, records)   # under this lock; no id is ever in a file without its record
            for path, text in ((ap, new_archive), (cp, new_core)):
                tmp = path.with_name(f".{path.name}.tmp")
                tmp.write_text(text)
                os.replace(tmp, path)
        except Exception as e:
            for path in (ap, cp):
                path.with_name(f".{path.name}.tmp").unlink(missing_ok=True)
            _restore(project, run, live_core, live_arch is not None)
            return f"write failed: {e}", None, None
        out = Path(run_dir) / "out"
        out.mkdir(parents=True, exist_ok=True)
        (out / "core.after.md").write_text(new_core)
        (out / "archive.after.md").write_text(new_archive)
        size = len(new_core.encode())
        notice = f"context: core over 3500 bytes ({size}), the nightly run will condense it" if size > context.CAP else None
        return None, new_core, notice
    finally:
        lock.__exit__(None, None, None)


def prune(project, now):
    cutoff = now - KEEP_DAYS * 86400
    for f in P.backups_dir().glob(f"{project}.*") if P.backups_dir().is_dir() else []:
        rid = f.name.rsplit(".", 1)[-1]
        if f.name in (f"{project}.md.{rid}", f"{project}.archive.md.{rid}"):
            t = P.id_time(rid)
            if t is not None and t < cutoff:
                f.unlink(missing_ok=True)
    pd = P.project_dir(project)
    for d in pd.iterdir() if pd.is_dir() else []:
        t = P.id_time(d.name)
        if d.is_dir() and t is not None and t < cutoff:
            shutil.rmtree(d, ignore_errors=True)


def record_metrics(root, rec):
    p = metrics.mdir(root) / "runs.jsonl"
    if p.is_file():
        metrics.append(root, rec)


def notify(result):
    """Post the night to the project's Discord channel (G11); `posted` is set on result for run.json."""
    dream_discord.notify(result)


def _json_safe_write(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, indent=1, sort_keys=True, default=str))


HISTORY_RUN_SECONDS = 60   # the history checks of one run, together: they come after the model, on top of its time
PAIRS_ERROR_CHARS = 1000     # of the run record's pairs_error


def settle_on():
    """Whether this run settles contradiction pairs: TC_DREAM_SETTLE 1 or 0, else whether dream.settle exists."""
    v = os.environ.get("TC_DREAM_SETTLE")
    if v in ("0", "1"):
        return v == "1"
    return (context.context_dir() / "dream.settle").exists()


def _entry_lines(*texts):
    return [l for t in texts for _, l in context.entries(t)]


def _shown(line):
    return redact.redact_text(redact.mask_pem_lines(dream_check.base(line)))


class Pairs:
    """The contradiction pairs during one run, which holds run.lock. No step raises: an error goes to
    res["pairs_error"] and the rest of the night goes on. load, choose and settle change no file; skipped and finish
    save. `data` is None when pairs.json cannot be used."""

    def __init__(self, res, project, root, now):
        self.res, self.project, self.root, self.now = res, project, root, now
        self.home = str(usage.root().parent)
        self.data, self.dirty, self.report = None, False, {}
        self.packs, self.records, self.sections = [], [], {}
        self.updates, self.pending, self.stale = {}, {}, []
        self.before = False   # the bytes of pairs.json before note_pending; False: it wrote nothing

    def fail(self, e, where=""):
        self.note(f"{where}{type(e).__name__}: {e}")

    def note(self, why):
        """Every error of the night's pair steps goes to the run record."""
        self.res["pairs_error"] = "; ".join(filter(None, [self.res["pairs_error"], why]))[:PAIRS_ERROR_CHARS]
        print(f"dream: {self.project}: pairs: {why}", file=sys.stderr)

    def _live(self):
        """(lines, {base: section}) of the two live files."""
        rows = [r for p in (context.context_path(self.project), context.archive_path(self.project))
                if p.is_file() for r in context.entries(p.read_text())]
        return [l for _, l in rows], {dream_check.base(l): s for s, l in rows}

    def _sync(self, lines, sections):
        asked = {p["id"] for p in dream_pairs.open_pairs(self.data) if p["asked"]}
        result = dream_pairs.sync(self.data, lines, self.now, sections)
        self.stale += [(pid, "the entries changed") for pid in result["closed"] + result["changed"] if pid in asked]

    def load(self):
        try:
            lines, self.sections = self._live()
            seeded = not dream_pairs.pairs_path(self.project).is_file()
            self.data = dream_pairs.load(self.project, lines, self.now, self.sections)
            was = json.dumps(self.data, sort_keys=True)
            self._sync(lines, self.sections)
            self.dirty = seeded or json.dumps(self.data, sort_keys=True) != was
        except Exception as e:  # noqa: BLE001
            self.data = None
            self.fail(e, "pairs.json: ")

    def _answered(self):
        """The ids of the open pairs whose question the user has answered, with the answer not applied yet."""
        if not any(p["asked"] for p in dream_pairs.open_pairs(self.data)):
            return set()
        rows = questions.answered(questions.default_run, self.project)
        return {str(r.get("key")).partition(":")[2] for r in rows if r.get("source") == "memory"}

    def _confirmed(self, waiting):
        """The texts the user's word stands behind, which the job may not supersede: the sides of an `answered` pair
        that did not lose, and both sides of a pair in `waiting`, whose answer is not applied yet."""
        lines, out = self._live()[0], set()
        for pid, pair in self.data["pairs"].items():
            answered = pair["state"] == "answered"
            if answered or pid in waiting:
                lost = pair["closed"]["loser"] if answered else None
                out |= {dream_check.fact(t) for k in "ab" if k != lost
                        for t in (dream_pairs.find(lines, pair[k]) or pair[k]["text"], pair[k]["text"],
                                  *pair[k].get("reworded", []))}
        return out

    def _follow_confirmed(self, lines):
        """A merge of tonight may reword an entry the user confirmed: the new wording is confirmed too. The old ones
        stay (a Revert brings them back)."""
        for pair in self.data["pairs"].values():
            if pair["state"] != "answered":
                continue
            for k in "ab":
                if k == pair["closed"]["loser"]:
                    continue
                for m in self.report.get("changed", {}).get("merged", []):
                    # startswith: the 60 characters of a short entry in the archive run into its suffixes
                    if any(f.startswith(t[:60]) for f in m["from"]
                           for t in (pair[k]["text"], *pair[k].get("reworded", []))):
                        pair[k].setdefault("reworded", []).extend(
                            dream_check.base(l) for l in lines
                            if l[:60] == m["into"] and not dream_check.superseded_by(l))

    def choose(self, failures):
        """Gather the evidence of the pairs to judge; `packs` are those with evidence that was not judged yet."""
        limit = 8 >> max(failures, 0)   # a model that times out on the evidence must recover by itself
        if self.data is None or not limit or not settle_on():
            return
        try:
            lines, _ = self._live()
            core = context.context_path(self.project)
            in_core = {dream_check.base(l) for l in _entry_lines(core.read_text() if core.is_file() else "")}
            skip, todo = self._answered(), []
            for pair in dream_pairs.open_pairs(self.data):
                if pair["ask_only"] or pair["id"] in skip:
                    continue
                a, b = (dream_pairs.find(lines, pair[k]) for k in ("a", "b"))
                if not a or not b or dream_check.superseded_by(a) or dream_check.superseded_by(b):
                    continue
                both_archived = not {dream_check.base(a), dream_check.base(b)} & in_core
                todo.append((pair, a, b, both_archived))
            if not todo:
                return
            # gathering has a time limit: never gathered first, then the longest ago, so every pair gets its turn
            todo.sort(key=lambda t: t[0].get("gathered", ""))   # stable: then oldest first
            self.records = context_sources.load(self.project)
            failed = []
            packs = dream_evidence.gather_all(self.root, todo, lines, self.records, home=self.home, failed=failed)
            for pid, why in failed:
                self.note(f"{pid}: {why}")
            # a pair that raised goes to the back too, and so does one too slow to gather even as the first
            tried = [p["pair"] for p in packs] + [pid for pid, _ in failed]
            for pid in tried or [todo[0][0]["id"]]:
                self.data["pairs"][pid]["gathered"] = P.iso_utc(self.now)
            self.dirty = True
            due = [p for p in packs if p["sig"] != self.data["pairs"][p["pair"]]["judged"]]
            self.packs = dream_evidence.choose(due, limit)
        except Exception as e:  # noqa: BLE001
            self.packs = []
            self.fail(e)

    def write(self, run_dir):
        if not self.packs:
            return
        try:
            dream_evidence.write_inputs(run_dir, self.packs)
        except Exception as e:  # noqa: BLE001
            self.packs = []
            shutil.rmtree(Path(run_dir) / "inputs" / "pairs", ignore_errors=True)
            self.fail(e)

    def settle(self, report, old_core, old_arch, new_core, new_arch):
        """Judge the model's answers and apply the proven ones to the new texts -> (failed check or None, core, arch)."""
        self.report = report
        if not self.packs:
            return None, new_core, new_arch
        core, arch = new_core, new_arch
        updates, pending, settled = {}, {}, []
        history_s = 0.0
        try:
            answered, given = self._answered(), dream_judge.answers(report, self.packs)
            confirmed = self._confirmed(answered)
            old_core_bases = {dream_check.base(l) for l in _entry_lines(old_core)}
            old = {dream_check.base(l): l for l in _entry_lines(old_arch, old_core) if not dream_check.superseded_by(l)}
            for pack in self.packs:
                pid, answer = pack["pair"], given.get(pack["pair"])
                if pid in answered:
                    continue
                try:   # one pair that raises stays open and due; the others go on
                    if answer is None:
                        missed = self.data["pairs"][pid]["missed"] + 1
                        updates[pid] = {"missed": missed} if missed < 2 else \
                            {"missed": 0, "judged": pack["sig"], "why": "the model gave no answer"}
                        continue
                    sections = {k: self.sections.get(dream_check.base(pack[k])) for k in ("a", "b")}
                    result = dream_judge.judge(pack, answer, self.records, sections, home=self.home)
                    if result["verdict"] == "unproven":
                        updates[pid] = {"missed": 0, "judged": pack["sig"], "why": result["why"]}
                    elif result["verdict"] == "no_conflict":
                        updates[pid] = {"state": "no_conflict", "fields": {}}
                    else:
                        loser = result["loser"]
                        gone, stays = (dream_check.base(pack[k]) for k in (loser, "b" if loser == "a" else "a"))
                        if dream_check.fact(gone) in confirmed:
                            updates[pid] = {"missed": 0, "judged": pack["sig"], "why": "the user confirmed this entry"}
                            continue
                        # by base: the night may have moved an entry to the archive, which adds a suffix
                        there = {dream_check.base(l): l for l in _entry_lines(core, arch) if not dream_check.superseded_by(l)}
                        if gone not in there or stays not in there:
                            continue   # merged away tonight: the pair stays open and due
                        if result["evidence"]["kind"] == "file":
                            if history_s >= HISTORY_RUN_SECONDS:
                                continue   # not checked: the pair stays open and due
                            t0 = time.monotonic()
                            why = dream_evidence.history_refusal(self.root, pack, loser, result["evidence"])
                            history_s += time.monotonic() - t0
                            if why:
                                updates[pid] = {"missed": 0, "judged": pack["sig"], "why": why}
                                continue
                        try:
                            texts = dream_settle.settle_texts(core, arch, there[gone], there[stays], context._today(self.now))
                        except ValueError as e:
                            print(f"dream: {self.project}: {pid} not settled: {e}", file=sys.stderr)
                            continue
                        was = {"loser": loser, "from": "core" if gone in old_core_bases else "archive",
                               "line": dream_check.plain(old[gone])}
                        proof = dict(result["evidence"])
                        proof["quote"] = redact.redact_text(proof["quote"])
                        row = {"pair": pid, "kept": _shown(stays), "superseded": _shown(gone), "evidence": proof}
                        core, arch = texts
                        pending[pid] = was
                        updates[pid] = {"state": "settled", "fields": dict(was, evidence=result["evidence"])}
                        settled.append(row)
                except Exception as e:  # noqa: BLE001
                    self.fail(e, f"{pid}: ")
        except Exception as e:  # noqa: BLE001
            self.fail(e)
            return None, new_core, new_arch
        if settled:
            problems = dream_check.parse(core)[1] + dream_check.parse(arch)[1]
            # entries, not copies of them: one that stood in both files after a stop is finished here into one
            kept = lambda *t: set(map(dream_check.base, _entry_lines(*t)))   # noqa: E731
            if problems or kept(core, arch) != kept(new_core, new_arch):
                return f"settle check failed: {problems[0] if problems else 'the entries differ'}", new_core, new_arch
        self.updates, self.pending = updates, pending
        self.res["settled"] = settled
        return None, core, arch

    def note_pending(self):
        """Before the commit: after a stop, the marked line alone no longer says where the loser was."""
        if not self.pending:
            return
        try:
            p = dream_pairs.pairs_path(self.project)
            self.before = p.read_bytes() if p.is_file() else None
            for pid, was in self.pending.items():
                self.data["pairs"][pid]["pending"] = was
            dream_pairs.save(self.project, self.data)
        except Exception as e:  # noqa: BLE001
            self.fail(e)

    def restore(self):
        """The commit failed: pairs.json as it was."""
        if self.before is False:
            return
        try:
            p = dream_pairs.pairs_path(self.project)
            if self.before is None:
                p.unlink(missing_ok=True)
            else:
                p.write_bytes(self.before)
        except OSError as e:
            self.fail(e)

    def _ask(self):
        """Withdraw the questions of pairs that closed or changed, then ask what is due."""
        for pid, reason in self.stale:
            dream_settle.withdraw_question(self.project, pid, reason)
        try:
            asked = dream_settle.ask_due(self.project, self.data, self.now, ask_only_only=not settle_on())
            if asked:
                self.res["asked"] = asked
                dream_pairs.save(self.project, self.data)
        except Exception as e:  # noqa: BLE001
            self.fail(e)

    def skipped(self):
        """A night without the model."""
        if self.data is None:
            return
        try:
            if self.dirty:
                dream_pairs.save(self.project, self.data)
        except Exception as e:  # noqa: BLE001
            self.fail(e)
        self._ask()

    def finish(self, run):
        """After a good run's commit (or none needed): the verdicts, the new contradictions, the questions."""
        if self.data is None:
            return
        try:
            self._follow_confirmed(self._live()[0])
            for pid, u in self.updates.items():
                pair = self.data["pairs"][pid]
                if "state" not in u:
                    pair.update(u)
                    continue
                if pair["asked"]:
                    self.stale.append((pid, "settled by the nightly run"))
                pair.pop("pending", None)
                dream_pairs.close(pair, u["state"], "run", self.now, run=run, **u["fields"])
            dream_pairs.save(self.project, self.data)
        except Exception as e:  # noqa: BLE001
            self.fail(e)
        try:
            lines, sections = self._live()
            dream_pairs.record(self.data, lines, self.report.get("contradictions") or [], self.now, sections)
            self._sync(lines, sections)
            dream_pairs.save(self.project, self.data)
        except Exception as e:  # noqa: BLE001
            self.fail(e)
        self._ask()


def run_project(project, now, dry_run=False, force=False, root=None):
    """Run one project. -> result dict; outcome is ok | unchanged | failed | skipped."""
    t0 = time.monotonic()
    run = P.run_id(now)
    res = {"project": project, "run": run, "outcome": "skipped", "dry_run": dry_run, "failures": 0, "at": P.iso_utc(now),
           "check": None, "counts": None, "cost_usd": None, "tokens": None, "duration_s": 0, "proposals": [],
           "contradictions": [], "posted": False, "message": None, "diff": "", "notice": None, "summary": "", "lint": None,
           "from_sessions": [], "session_lines": None, "filed": [], "filed_note": "", "settled": [], "asked": [],
           "pairs_error": None}
    state = P.load(project)
    res["failures"] = state.get("failures", 0) if isinstance(state.get("failures"), int) else 0
    root = resolve_root(project, state, root)
    if root is None:
        res["message"] = f"dream: {project} skipped, no repo root"
        return res
    lock_fd = None
    if not dry_run:
        pd = P.project_dir(project)
        pd.mkdir(parents=True, exist_ok=True)
        lock_fd = open(pd / "run.lock", "w")
        try:
            fcntl.flock(lock_fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            lock_fd.close()
            res["message"] = f"dream: {project} already running"
            return res
    run_dir = None
    try:
        before = digest(project, root, dream_sessions.since_of(state, now))
        pairs = Pairs(res, project, root, now)
        pairs.load()
        gather_t0 = time.monotonic()
        pairs.choose(res["failures"])
        gather_s = time.monotonic() - gather_t0
        if not force and state.get("sources_digest") == before and not pairs.packs:
            res["message"] = f"dream: {project} skipped, unchanged sources"
            if not dry_run:
                pairs.skipped()
            return res
        if dry_run:
            run_dir = Path(tempfile.mkdtemp(prefix="dream-dry."))
        else:
            run_dir = P.run_dir(project, run)
            if run_dir.exists():
                res["message"] = f"dream: {project} already ran this minute"
                return res
            run_dir.mkdir(parents=True)
        res["run_dir"] = str(run_dir)
        check = _attempt(res, project, now, root, state, run_dir, run, dry_run, pairs, max(1, TIMEOUT - gather_s))
        res["check"] = check
        if check:
            res["outcome"], res["settled"] = "failed", []
        elif not dry_run:
            pairs.finish(run)
        res["duration_s"] = round(time.monotonic() - t0, 3)
        if not dry_run:
            _finish(res, project, state, root, now, run_dir, run)
        return res
    except Exception as e:   # one project's surprise (git missing, an OSError copying an input) is a failed night, not a crash
        res["check"] = f"error: {type(e).__name__}: {e}"
        res["outcome"], res["settled"] = "failed", []
        res["duration_s"] = round(time.monotonic() - t0, 3)
        if not dry_run:
            try:
                _finish(res, project, state, root, now, run_dir, run)
            except Exception as e2:
                print(f"dream: bookkeeping failed: {e2}", file=sys.stderr)
        return res
    finally:
        if dry_run and run_dir:
            shutil.rmtree(run_dir, ignore_errors=True)
        if lock_fd:
            lock_fd.close()


def _attempt(res, project, now, root, state, run_dir, run, dry_run, pairs, timeout):
    """Everything between the skips and the bookkeeping; -> failure text or None. Fills res."""
    cp, ap = context.context_path(project), context.archive_path(project)
    old_core = cp.read_text() if cp.is_file() else ""
    old_arch = ap.read_text() if ap.is_file() else None
    arch_work = old_arch if old_arch is not None else f"# {project}: archived agent context\n\n{dream_check.SKELETON}"
    for name, text in (("core", old_core), ("archive", arch_work)):
        problems = dream_check.parse(text)[1]
        if problems:
            return f"{name} invalid: {problems[0]}"
    # superseded entries are held back from the model and put back after it
    held = [(s, l) for s, l in context.entries(arch_work) if dream_check.superseded_by(l)]
    seen = dream_settle._without(arch_work, dream_check.superseded_by) if held else arch_work
    res["session_lines"] = prepare(run_dir, project, root, state, old_core, seen, now)
    if held:
        (Path(run_dir) / "inputs" / "superseded.md").write_text("".join(f"| {dream_check.base(l)}\n" for _, l in held))
    pairs.write(run_dir)
    fail, info = run_model(run_dir, project, now, timeout=timeout)
    res.update({k: v for k, v in info.items() if k in ("cost_usd", "tokens")})
    if fail:
        return fail
    rp = Path(run_dir) / "out" / "report.json"
    if not rp.is_file():
        return "report missing"
    try:
        report = json.loads(rp.read_text())
    except ValueError:
        return "report invalid: not valid JSON"
    try:
        new_core = (Path(run_dir) / "core.md").read_text()
        new_arch = (Path(run_dir) / "archive.md").read_text()
    except OSError:
        return "core invalid: core.md or archive.md is missing"
    bad = dream_check.check(old_core, seen, new_core, new_arch, report, root, held=[l for _, l in held])
    if bad:
        return bad
    res["counts"] = dream_check.counts(old_core, seen if old_arch is not None else "", new_core, new_arch, report)
    res["proposals"] = report["proposals"]
    res["contradictions"] = report["contradictions"]
    res["summary"] = report["summary"]
    from_sessions, new_records = [], []
    if new_core != old_core or new_arch != seen:
        bad, new_core, new_arch, new_records = stamp_sources(run_dir, root, report, old_core, seen, new_core, new_arch,
                                                             context_sources.load(project), now, from_sessions)
        if bad:
            return bad
    # an archive the model left alone stays as it is, the held-back lines where they were
    new_arch = arch_work if new_arch == seen else context.append_missing(new_arch, held)
    bad, new_core, new_arch = pairs.settle(report, old_core, arch_work, new_core, new_arch)
    if bad:
        return bad
    if new_core == old_core and new_arch == arch_work:
        res["outcome"] = "unchanged"
        return None
    res["from_sessions"] = from_sessions
    res["outcome"] = "ok"
    res["diff"] = dream_check.diff(old_core, arch_work, new_core, new_arch, project)
    if dry_run:
        return None
    pairs.note_pending()
    err = "not committed"
    try:
        err, final_core, notice = commit(project, (old_core, old_arch), new_core, new_arch, run, run_dir, records=new_records)
    finally:
        if err:
            pairs.restore()
    if err:
        return err
    res["notice"] = notice
    final_arch = ap.read_text()
    res["diff"] = dream_check.diff(old_core, arch_work, final_core, final_arch, project)
    res["lint"] = dream_check.lint_ids([final_core, final_arch], {r["id"] for r in context_sources.load(project)})
    return None


def _write_run_json(out, res):
    keys = ("project", "run", "outcome", "check", "counts", "cost_usd", "tokens", "duration_s", "proposals", "contradictions", "posted",
            "lint", "from_sessions", "filed", "filed_note", "settled", "asked", "pairs_error")
    _json_safe_write(out / "run.json", {k: res[k] for k in keys})


def _file_proposals(res, project, run):
    """After a good night: file what it proposed. This process holds run.lock, so file_proposals would answer busy."""
    why = None
    try:
        r = dream_actions.file_items(project, run, filed=res["filed"])
        res["filed_note"] = r["note"]
        if r["text"] in ("busy", "unknown"):
            why = r["text"]
    except Exception as e:
        why = f"{type(e).__name__}: {e}"
    if why is None:
        return
    n = dream_actions.unfiled(project, res["proposals"])
    if n:   # nothing retries them: say so, with the way to file them by hand
        res["filed_note"] = f"{n} proposals not filed: tmux-ctl context dream-file {project} {run}"
    print(f"dream: filing proposals failed ({why}); {res['filed_note']}", file=sys.stderr)


def _finish(res, project, state, root, now, run_dir, run):
    """Bookkeeping of a real run: dream.json, out/ files, metrics, prune, notify. Errors here never fail the run."""
    out = Path(run_dir) / "out" if run_dir else None
    if out:
        out.mkdir(parents=True, exist_ok=True)
    ok = res["outcome"] in ("ok", "unchanged")
    sd = digest(project, root, P.parse_iso(res["at"])) if ok else None
    try:
        lock = context.locked(project, wait=30)
        lock.__enter__()
    except ValueError:
        lock = None   # bookkeeping still runs; the merge below re-reads dream.json either way
    try:
        d = dict(P.load(project))   # fresh: only this run's own fields are merged, so a concurrent Revert is never overwritten
        d["root"] = root
        if ok:
            d.update({"last_run": res["at"], "sources_digest": sd, "failures": 0})
            marks = d.get("session_lines") if isinstance(d.get("session_lines"), dict) else {}
            d["session_lines"] = dict(marks, **(res.get("session_lines") or {}))   # read up to here; never again
            if res["outcome"] == "ok":   # `run`, `reverted` and `last_report` follow the last run that committed: an unchanged night keeps Revert possible
                d.update({"last_report": str(out / "report.json"), "run": run, "reverted": None})
        else:
            n = d.get("failures")
            d["failures"] = res["failures"] = (n if isinstance(n, int) else 0) + 1
            d.setdefault("reverted", None)
        if ok:
            res["failures"] = 0
        P.save(project, d)
    finally:
        if lock:
            lock.__exit__(None, None, None)
    if ok and res.get("proposals"):   # outside the context lock above: file_items takes it itself
        _file_proposals(res, project, run)
    try:
        if out and res["diff"] is not None:
            (out / "diff.txt").write_text(res["diff"])
        if out:
            _write_run_json(out, res)
    except OSError as e:
        print(f"dream: could not write run files: {e}", file=sys.stderr)
    try:
        record_metrics(root, {"kind": "dream", "at": res["at"], "project": project, "run": run, "outcome": res["outcome"],
                              "cost_usd": res["cost_usd"], "tokens": res["tokens"], "duration_s": res["duration_s"], "model": "sonnet"})
    except Exception as e:
        print(f"dream: metrics line failed: {e}", file=sys.stderr)
    if ok:
        try:
            prune(project, now)
        except Exception as e:
            print(f"dream: prune failed: {e}", file=sys.stderr)
    try:
        notify(res)
        if res["posted"] and out:
            _write_run_json(out, res)
    except Exception as e:
        print(f"dream: notify failed: {e}", file=sys.stderr)


def render(res):
    if res["outcome"] == "skipped":
        return res["message"] + "\n"
    p = res["project"]
    if res["outcome"] == "failed":
        return f"dream: {p} failed — {res['check']}\n"
    word = "dry run" if res["dry_run"] else "ok"
    if res["outcome"] == "unchanged":
        s = f"dream: {p} {word} — no changes\n"
    else:
        c = res["counts"]
        s = (f"dream: {p} {word} — merged {c['merged']}, archived {c['archived']}, stale {c['stale']}, added {c['added']}; "
             f"{len(res['proposals'])} proposals; {len(res['contradictions'])} contradictions"
             + (f"; {len(res['settled'])} settled" if res.get("settled") else "") + "\n")
    if res["dry_run"] and res["diff"]:
        s += res["diff"] if res["diff"].endswith("\n") else res["diff"] + "\n"
    if res.get("notice"):
        s += res["notice"] + "\n"
    for item in res.get("from_sessions") or []:
        s += f"  + {item['entry']} · src:{item['id']}\n"
    lint = res.get("lint") or {}
    if lint.get("orphans") or lint.get("dangling"):
        s += f"lint: {len(lint['orphans'])} orphan record(s), {len(lint['dangling'])} dangling id(s)\n"
    return s


CLOSED_SHOWN = 10   # closed pairs in the report, those closed last


def report(project):
    """The last run's record, then the pairs."""
    rc = _report_run(project)
    return _report_pairs(project) or rc


def _pair_lines(pair, head):
    """`pair`'s block of the report. The stored texts are unredacted."""
    return [f"  {pair['id']} · {head}"] + [f"    {k.upper()}: {_shown(pair[k]['text'])}" for k in ("a", "b")]


def _report_pairs(project):
    if not dream_pairs.pairs_path(project).is_file():
        return 0
    try:
        texts = [p.read_text() for p in (context.context_path(project), context.archive_path(project)) if p.is_file()]
        data = dream_pairs.load(project, _entry_lines(*texts), time.time())
        out = []
        waiting = dream_pairs.open_pairs(data)
        if waiting:
            out.append("open pairs:")
        for p in waiting:
            why = redact.redact_text(redact.mask_pem_lines(p["why"] or "not judged yet"))
            out += _pair_lines(p, f"asked {p['asked'][:10]}" if p["asked"] else why)
        closed = sorted((p for p in data["pairs"].values() if p["closed"]), key=lambda p: p["closed"]["at"], reverse=True)
        if closed:
            out.append("closed last:")
        for p in closed[:CLOSED_SHOWN]:
            lost = f", {p['closed']['loser'].upper()} superseded" if p["closed"]["loser"] else ""
            out += _pair_lines(p, f"{p['state']} {p['closed']['at'][:10]} by {p['closed']['by']}{lost}")
        unproven = [p for p in closed if p["state"] == "no_conflict"]   # every one: the user checks them
        if unproven:
            out.append("no conflict, closed without proof:")
        for p in unproven:
            out += _pair_lines(p, f"tmux-ctl context dream-reopen {project} {p['id']}")
    except (OSError, ValueError, KeyError, TypeError) as e:
        print(f"dream: {project}: unreadable pairs.json ({e})", file=sys.stderr)
        return 1
    for line in out:
        print(line)
    return 0


def _report_run(project):
    pd = P.project_dir(project)
    runs = sorted(d for d in (pd.iterdir() if pd.is_dir() else []) if d.is_dir() and (d / "out" / "run.json").is_file())
    if not runs:
        print(f"dream: {project} has no run yet")
        return 0
    out = runs[-1] / "out"
    try:
        for k, v in json.loads((out / "run.json").read_text()).items():
            if k not in ("proposals", "contradictions"):
                print(f"{k}: {v}")
        rep = json.loads((out / "report.json").read_text()) if (out / "report.json").is_file() else {}
        if rep.get("summary"):
            print(f"summary: {rep['summary']}")
        for k in ("proposals", "contradictions"):
            print(f"{k}:")
            for item in rep.get(k, []):
                print("  - " + json.dumps(item, ensure_ascii=False))
    except (OSError, ValueError) as e:
        print(f"dream: {project}: unreadable run record ({e})", file=sys.stderr)
        return 1
    return 0


def _empty_core(project):
    """True when the project's core has no '- ' entry lines (only title, Last curated and headings)."""
    try:
        return not context.entries(context.context_path(project).read_text())
    except (OSError, ValueError):
        return False


def main(argv=None, now=None):
    ap = argparse.ArgumentParser(prog="dream")
    sub = ap.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("run")
    r.add_argument("project", nargs="?")
    r.add_argument("--all", action="store_true")
    r.add_argument("--dry-run", action="store_true")
    r.add_argument("--force", action="store_true")
    r.add_argument("--root")
    rp = sub.add_parser("report")
    rp.add_argument("project")
    fp = sub.add_parser("file")
    fp.add_argument("project")
    fp.add_argument("run", nargs="?")
    rv = sub.add_parser("revert")
    rv.add_argument("project")
    rv.add_argument("run")
    ro = sub.add_parser("reopen")
    ro.add_argument("project")
    ro.add_argument("pair")
    an = sub.add_parser("answer")
    an.add_argument("project")
    an.add_argument("pair")
    an.add_argument("choice", choices=tuple(dream_settle.LABELS))
    a = ap.parse_args(argv)
    if a.cmd in ("file", "revert"):
        try:
            context.context_path(a.project)
        except ValueError as e:
            print(f"dream: {e}", file=sys.stderr)
            return 2
        result = dream_actions.file_proposals(a.project, a.run) if a.cmd == "file" else dream_actions.revert(a.project, a.run)
        print(result)
        return 1 if result == "busy" or result == "unknown" or result.startswith("stale") else 0
    if a.cmd in ("reopen", "answer"):
        now = time.time() if now is None else now
        try:
            context.context_path(a.project)
            if a.cmd == "reopen":
                text = dream_settle.reopen(a.project, a.pair, now)
                ok = text.startswith("reopened ")
            else:
                verdict, text = dream_settle.answer(a.project, a.pair, a.choice, now, "the command line")
                ok = verdict == "applied"
        except (OSError, ValueError) as e:
            print(f"dream: {e}", file=sys.stderr)
            return 2 if str(e).startswith("bad project name") else 1
        print(text)
        return 0 if ok else 1
    if a.cmd == "report":
        try:
            context.context_path(a.project)
        except ValueError as e:
            print(f"dream: {e}", file=sys.stderr)
            return 2
        return report(a.project)
    if bool(a.project) == bool(a.all):
        ap.error("give a project or --all")
    now = time.time() if now is None else now
    if os.environ.get("TC_DREAM") == "0" or (context.context_dir() / "dream.off").exists():
        print("dream: off")
        return 0
    if not a.force:
        pct = weekly_pct(now)
        if pct is not None and pct >= WEEKLY_MAX:
            print(f"dream: skipped, weekly {pct:g}%")
            return 0
    try:
        names = projects() if a.all else [a.project]
        for n in names:
            context.context_path(n)
    except ValueError as e:
        print(f"dream: {e}", file=sys.stderr)
        return 2
    rc = 0
    for n in names:
        if a.all and _empty_core(n):
            continue
        try:
            res = run_project(n, now, a.dry_run, a.force, a.root)
        except Exception as e:   # before the project's own guard (root lookup, lock file): still a failed night, and --all goes on
            res = {"outcome": "failed", "project": n, "check": f"error: {type(e).__name__}: {e}"}
        sys.stdout.write(render(res))
        sys.stdout.flush()
        if res["outcome"] == "failed":
            rc = 1
    return rc


if __name__ == "__main__":
    sys.exit(main())
