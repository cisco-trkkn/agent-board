#!/usr/bin/env python3
"""root_repair: stored repo roots that point at another project's repo, and the context entries a wrong-root dream
run archived (spec docs/superpowers/specs/2026-12-11-nightly-jobs-right-root-design.md, goals 2 and 4).

A root belongs to project P when the name of its main checkout is P (the ideas/context key rule, improve.project_name).

  root_repair.py roots                              every stored root: project, file, root, own|OTHER, suggested root
  root_repair.py fix-root <project> --root DIR      set `root` to DIR in <project>.dream.json and discover/<project>.json
  root_repair.py list [--project P] [--root DIR]    Markdown, one table per project: entries a wrong-root dream run
                                                    archived as stale, each cited path checked under the right root
  root_repair.py restore <project> --root DIR       move the listed entries whose cited files all exist under DIR
                                                    back into the core

Tests: board/tests/test_root_repair.py."""
import argparse
import json
import os
import re
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import context  # noqa: E402
import discover_post  # noqa: E402
import dream  # noqa: E402
import dream_check  # noqa: E402
import dream_paths as P  # noqa: E402
import sessions  # noqa: E402
import tc_env  # noqa: E402

ARCHIVED_RE = re.compile(r" · archived (\d{4}-\d{2}-\d{2})")


def owns(project, root):
    """True when root is a folder whose main checkout is named `project`."""
    if not root or not Path(root).is_dir():
        return False
    return Path(sessions.main_checkout(str(Path(root).resolve()))).name == project


def discover_json(project):
    return tc_env.agent_base() / "discover" / f"{project}.json"


def stored_roots():
    """[{"project", "file", "root", "own"}] for every <p>.dream.json and discover/<p>.json, sorted by project then file."""
    out = []
    files = [(f.name[:-len(".dream.json")], f) for f in context.context_dir().glob("*.dream.json")]
    d = tc_env.agent_base() / "discover"
    files += [(f.stem, f) for f in d.glob("*.json")] if d.is_dir() else []
    for project, f in sorted(files, key=lambda x: (x[0], str(x[1]))):
        try:
            root = json.loads(f.read_text()).get("root")
        except (OSError, ValueError, AttributeError):
            root = None
        out.append({"project": project, "file": str(f), "root": root, "own": owns(project, root)})
    return out


def suggest(project):
    """The project's own root: a stored root that it owns, else the live session's, else ~/<project>; None if none owns."""
    cands = [r["root"] for r in stored_roots() if r["project"] == project]
    cands += [dream.live_session_root(project), str(Path.home() / project)]
    for c in cands:
        if owns(project, c):
            return str(Path(c).resolve())
    return None


def fix_root(project, root):
    """Set `root` in each existing state file of `project`; returns the files written. ValueError when root is not its own."""
    if not owns(project, root):
        raise ValueError(f"{root} is not {project}'s repo (its main checkout is not named {project})")
    root = str(Path(sessions.main_checkout(str(Path(root).resolve()))).resolve())   # a worktree path stores its repo
    done = []
    if P.dream_json(project).is_file():
        d = P.load(project)
        d["root"] = root
        P.save(project, d)
        done.append(P.dream_json(project))
    if discover_json(project).is_file():
        def put(st):
            st["root"] = root
        discover_post.update(project, put)
        done.append(discover_json(project))
    return done


def _run_time(rid):
    """'YYYY-MM-DD HH:MM' (local, as git --before reads it) from a run id YYYYMMDD-HHMM."""
    return f"{rid[:4]}-{rid[4:6]}-{rid[6:8]} {rid[9:11]}:{rid[11:13]}"


def wrong_root_runs(project, root):
    """{YYYY-MM-DD: run id} of the dream runs that read another repo: a path the run listed in inputs/missing-files.txt
    existed in `root`'s first-parent HEAD commit at the run's time. A run with no commit before it, or an empty list,
    is not counted."""
    out = {}
    base = P.project_dir(project)
    for f in sorted(base.glob("*/inputs/missing-files.txt")) if base.is_dir() else []:
        rid = f.parent.parent.name
        if not re.fullmatch(r"\d{8}-\d{4}", rid):
            continue
        try:
            missing = {l.strip() for l in f.read_text().splitlines() if l.strip()}
        except OSError:
            continue
        c = subprocess.run(["git", "-C", str(root), "rev-list", "--first-parent", "-1", f"--before={_run_time(rid)}", "HEAD"],
                           capture_output=True, text=True)
        sha = c.stdout.strip()
        if c.returncode != 0 or not sha or not missing:
            continue
        t = subprocess.run(["git", "-C", str(root), "ls-tree", "-r", "--name-only", sha], capture_output=True, text=True)
        if t.returncode == 0 and missing & set(t.stdout.splitlines()):
            out[rid[:4] + "-" + rid[4:6] + "-" + rid[6:8]] = rid
    return out


def candidates(project, root):
    """Archived entries marked stale by a wrong-root run (archived on that run's day):
    [{"section", "line", "archived", "run", "files": [sorted cited paths]}] in archive order."""
    a = context.archive_path(project)
    if not a.is_file():
        return []
    runs = wrong_root_runs(project, root)
    out = []
    for section, line in dream_check.parse(a.read_text())[0]:
        m = ARCHIVED_RE.search(line)
        if not m or m.group(1) not in runs or not dream_check.STALE_RE.search(line) or dream_check.superseded_by(line):
            continue
        out.append({"section": section, "line": line, "archived": m.group(1), "run": runs[m.group(1)],
                    "files": sorted(dream_check.files_of(line) - {"none"})})
    return out


def exists(root, f):
    p = Path(os.path.expanduser(f))
    return (p if p.is_absolute() else Path(root) / p).exists()


def restorable(row, root):
    return bool(row["files"]) and all(exists(root, f) for f in row["files"])


def _cell(text, n=90):
    t = text.replace("|", "\\|")
    return t if len(t) <= n else t[:n - 1] + "…"


def render(project, root, rows, runs):
    """One Markdown section: `## <project>`, the right root, the wrong-root runs (wrong_root_runs), then a table with
    one row per cited path."""
    out = [f"## {project}", ""]
    if root is None:
        return "\n".join(out + ["Right root unknown: pass --root.", ""])
    out += [f"Right root: `{root}`", "", f"Wrong-root dream runs: {', '.join(sorted(runs.values())) or 'none'}", ""]
    if not rows:
        return "\n".join(out + ["No entry was archived as stale by a wrong-root run.", ""])
    out += ["| entry | archived | run | cited path | exists now |", "|---|---|---|---|---|"]
    n = 0
    for r in rows:
        entry = _cell(dream_check.base(r["line"])[2:])
        for f in r["files"] or ["(none)"]:
            ok = f != "(none)" and exists(root, f)
            out.append(f"| {entry} | {r['archived']} | {r['run']} | `{f}` | {'yes' if ok else 'no'} |")
        n += restorable(r, root)
    out += ["", f"Restorable (every cited file exists): {n} of {len(rows)}", ""]
    return "\n".join(out)


def restore(project, root):
    """Move every restorable candidate from the archive back to the end of its section in the core, without its
    archive suffixes. Returns the restored core lines. ValueError when root is not the project's own."""
    if not owns(project, root):
        raise ValueError(f"{root} is not {project}'s repo (its main checkout is not named {project})")
    rows = [r for r in candidates(project, root) if restorable(r, root)]
    if not rows:
        return []
    with context.locked(project) as core_p:
        arch_p = context.archive_path(project)
        core = core_p.read_text() if core_p.is_file() else ""
        if not core.strip():
            core = context.skeleton(project)
        arch = arch_p.read_text()
        back = [(r["section"], dream_check.base(r["line"])) for r in rows]
        core = context.append_missing(core, back)
        drop = {r["line"] for r in rows}
        arch = "".join(l for l in arch.splitlines(keepends=True) if l.rstrip("\n") not in drop)
        for p, text in ((core_p, core), (arch_p, arch)):
            tmp = p.with_name(f".{p.name}.tmp")
            tmp.write_text(text)
            os.replace(tmp, p)
    return [line for _, line in back]


def main(argv=None):
    ap = argparse.ArgumentParser(prog="root_repair")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("roots")
    f = sub.add_parser("fix-root")
    f.add_argument("project")
    f.add_argument("--root", required=True)
    li = sub.add_parser("list")
    li.add_argument("--project")
    li.add_argument("--root")
    r = sub.add_parser("restore")
    r.add_argument("project")
    r.add_argument("--root", required=True)
    a = ap.parse_args(argv)
    try:
        if a.cmd == "roots":
            for x in stored_roots():
                print(f"{x['project']}\t{x['file']}\t{x['root']}\t{'own' if x['own'] else 'OTHER'}\t{suggest(x['project'])}")
        elif a.cmd == "fix-root":
            for p in fix_root(a.project, a.root):
                print(f"root_repair: {p}: root = {json.loads(p.read_text())['root']}")
        elif a.cmd == "list":
            if a.root and not a.project:
                ap.error("--root needs --project")
            names = [a.project] if a.project else sorted(p.name[:-len(".archive.md")]
                                                         for p in context.context_dir().glob("*.archive.md"))
            for n in names:
                root = str(Path(a.root).resolve()) if a.root else suggest(n)
                print(render(n, root, candidates(n, root), wrong_root_runs(n, root)) if root else render(n, None, [], {}))
        else:
            lines = restore(a.project, a.root)
            for line in lines:
                print(f"restored: {line}")
            print(f"root_repair: {a.project}: {len(lines)} restored")
            if lines and context.context_path(a.project).stat().st_size > context.CAP:
                print(f"root_repair: core over {context.CAP} bytes, the nightly run will condense it")
        return 0
    except ValueError as e:
        print(f"root_repair: {e}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
