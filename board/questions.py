"""questions: the board's side of the one question table (S4 b spec). open_q/withdraw/answered/applied run
`tmux-ctl engine question …` for the board's writers (discord_dialogs, discord_merge, scout_post). tick() runs the
question loop once when no engine runs (`engine question tick` decides) and applies the answers the board owns: each
owner module's apply_answer(project, row, run, add_line, now) -> ("applied", text) | ("withdrawn", reason) |
("later", why), which leaves the row for a later tick.
`run(argv) -> stdout` raises on a non-zero exit (server.run_script). Test: tests/test_questions.py."""
import json
import subprocess
import sys
from pathlib import Path

from engine_lines import engine_dir

BIN = Path(__file__).resolve().parent.parent / "bin"
OWNERS = {"permission": "discord_dialogs", "merge": "discord_merge", "scout": "scout_post",
          "memory": "dream_settle"}


def default_run(argv):
    r = subprocess.run(argv, capture_output=True, text=True, timeout=30)
    if r.returncode != 0:
        raise RuntimeError((r.stderr or r.stdout or f"exit {r.returncode}").strip())
    return r.stdout


def _q(run, project, *args):
    return run([str(BIN / "tmux-ctl"), "engine", "question", *args, "--project", project])


def open_q(run, project, source, subject, key, question, options, spec="", evidence="", ref=None, thread=""):
    args = ["open", question, "--source", source, "--subject", subject, "--key", key]
    for o in options:
        args += ["--option", o]
    if spec:
        args += ["--spec", spec]
    if evidence:
        args += ["--evidence", evidence]
    if ref is not None:
        args += ["--ref", json.dumps(ref)]
    if thread:
        args += ["--thread", thread]
    return _q(run, project, *args).split()[0]


def withdraw(run, project, reason, qid=None, key=None):
    return _q(run, project, "withdraw", *([qid] if qid else ["--key", key]), "--reason", reason).strip()


def answered(run, project):
    # one JSON object a line; any other line is stderr that server.run_script appended
    return [json.loads(line) for line in _q(run, project, "answered").splitlines() if line.startswith("{")]


def applied(run, project, qid, result):
    return _q(run, project, "applied", qid, "--result", result).strip()


def _applier(source):
    mod = OWNERS.get(source)
    if not mod:
        return None
    return getattr(__import__(mod), "apply_answer", None)


def tick(project, run, add_line, now):
    """One pass: the question loop (when no engine runs) and the board's answers. Returns how many answers it settled."""
    if not (engine_dir() / f"{project}.sqlite").exists():
        return 0   # no question was ever asked here: a writer creates the database
    try:
        _q(run, project, "tick")
    except Exception as e:  # noqa: BLE001 -- the answers below are still applied
        print(f"questions: tick failed ({project}): {type(e).__name__}: {e}", file=sys.stderr, flush=True)
    n = 0
    for row in answered(run, project):
        fn = _applier(row.get("source"))
        if fn is None:
            continue
        try:
            verdict, text = fn(project, row, run, add_line, now)
        except Exception as e:  # noqa: BLE001 -- one failed answer is withdrawn with its reason, never retried
            verdict, text = "withdrawn", f"failed: {type(e).__name__}"
        if verdict == "later":
            continue
        if verdict == "applied":
            applied(run, project, row["id"], text)
        else:
            withdraw(run, project, text, qid=row["id"])
        n += 1
    return n
