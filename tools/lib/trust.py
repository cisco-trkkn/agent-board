"""tmux-ctl trust [--remove] <dir>: Claude Code's folder trust for <dir>'s repo root, in ~/.claude.json.

Spec 2026-11-25-engine-worker-trust D2: only projects[<root>] changes, the write is temp file + rename (0600),
and the file is read back, because a running Claude Code session rewrites it. --remove deletes the entry.
Seams: HOME (where .claude.json lives) and TC_CLAUDE_JSON (a full path override, which wins).
TC_TRUST_TRACE=1 prints `readback ok` once a read-back of the file has confirmed the change.
TC_TRUST_LOG names a file that gets a line `trust` per call (tests: the order of trust and claude).
"""
import json
import os
import subprocess
import sys
import tempfile
import time

USAGE = "usage: tmux-ctl trust [--remove] <dir>"
KEY = "hasTrustDialogAccepted"
TRIES = 4   # one write + 3 retries
PAUSE = 0.2


def home_dir():
    return os.path.realpath(os.environ.get("HOME") or os.path.expanduser("~"))


def is_home(root):
    home = home_dir()
    try:   # samefile: a case-insensitive volume names one folder in several ways
        return root == home or os.path.samefile(root, home)
    except OSError:
        return False


def resolve_root(d):
    """The folder Claude Code keys trust on: the main checkout of <d>'s repo, else <d> itself.

    RuntimeError when git cannot tell: trusting <d> then could name the wrong folder.
    """
    # an inherited GIT_DIR (a git hook) would answer for that repo instead of <d>'s
    env = {k: v for k, v in os.environ.items() if k not in ("GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR")}
    env["LC_ALL"] = "C"   # "not a git repository" is matched in git's English

    def rev_parse(*args):
        """git's answer, or "" outside a repository."""
        try:
            r = subprocess.run(["git", "-C", d, "rev-parse", "--path-format=absolute", *args],
                               env=env, capture_output=True)
        except OSError as e:
            raise RuntimeError(f"cannot run git: {e}")
        if r.returncode == 0:
            return os.fsdecode(r.stdout.rstrip(b"\n"))
        lines = os.fsdecode(r.stderr).strip().splitlines()
        if any("not a git repository" in line for line in lines):
            return ""
        fatal = [line for line in lines if line.startswith("fatal:")]
        raise RuntimeError((fatal or lines or [f"git rev-parse exited {r.returncode}"])[0])

    common = rev_parse("--git-common-dir")
    if os.path.basename(common) == ".git":
        return os.path.realpath(os.path.dirname(common))
    # a submodule or a bare repo's worktree keeps its git dir elsewhere: its own top level
    return os.path.realpath((common and rev_parse("--show-toplevel")) or d)


def claude_json_path():
    # realpath: renaming over a symlink would replace the link, not the file behind it
    return os.path.realpath(os.environ.get("TC_CLAUDE_JSON") or os.path.join(home_dir(), ".claude.json"))


def load(path, root):
    """The file's data ({} when there is none). ValueError: not JSON; TypeError: not the shape we may edit."""
    try:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
    except FileNotFoundError:
        return {}
    projects = data.get("projects", {}) if isinstance(data, dict) else None
    if not isinstance(projects, dict) or not isinstance(projects.get(root, {}), dict):
        raise TypeError(f"{path} has an unexpected shape (projects[<root>] must be an object): not touched")
    return data


def write_atomic(path, data):
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path), prefix=".claude.json.", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            os.fchmod(f.fileno(), 0o600)
            json.dump(data, f, indent=2)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    except BaseException:
        if os.path.exists(tmp):
            os.unlink(tmp)
        raise


def readback(path, root, want):
    """True when the file on disk now holds the key (want) or no entry for <root> (not want)."""
    try:
        with open(path, encoding="utf-8") as f:
            projects = json.load(f).get("projects", {})
        ok = projects[root][KEY] is True if want else root not in projects
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return False
    if ok and os.environ.get("TC_TRUST_TRACE") == "1":
        print("readback ok", file=sys.stderr)
    return ok


def declared_hooks(root):
    found = []
    for name in ("settings.json", "settings.local.json"):
        p = os.path.join(root, ".claude", name)
        try:
            with open(p, encoding="utf-8") as f:
                settings = json.load(f)
        except (OSError, ValueError):
            continue
        if isinstance(settings, dict) and "hooks" in settings:
            found.append(p)
    return found


def report(line, root, remove):
    print(f"{line} {root}")
    hooks = [] if remove else declared_hooks(root)
    if hooks:
        print(f"hooks declared in: {', '.join(hooks)}")
    return 0


def main(argv):
    remove = argv[:1] == ["--remove"]
    args = argv[1:] if remove else argv
    if len(args) != 1 or not os.path.isdir(args[0]):
        print(USAGE, file=sys.stderr)
        return 2
    if log := os.environ.get("TC_TRUST_LOG"):
        with open(log, "a") as f:
            f.write("trust\n")
    try:
        root = resolve_root(args[0])
    except RuntimeError as e:
        print(f"could not trust {args[0]}: {e}", file=sys.stderr)
        return 1
    if is_home(root):
        print(f"refusing to trust {root}", file=sys.stderr)
        return 2
    path = claude_json_path()
    wrote, why, parses = False, "", True
    for attempt in range(TRIES):
        if attempt:
            time.sleep(PAUSE)
        try:
            data = load(path, root)
            parses = True
            entry = data.get("projects", {}).get(root)
            if not wrote:   # nothing to change: no write at all
                if remove and entry is None:
                    return report("not trusted", root, remove)
                if not remove and entry is not None and entry.get(KEY) is True:
                    return report("already trusted", root, remove)
            projects = data.setdefault("projects", {})
            if remove:
                projects.pop(root, None)
            else:
                projects.setdefault(root, {})[KEY] = True
            write_atomic(path, data)
            wrote = True
        except ValueError as e:
            parses, why = False, f"{path} does not parse: {e}"
            continue
        except (OSError, TypeError) as e:
            why = str(e)
            continue
        if readback(path, root, not remove):
            return report("removed" if remove else "trusted", root, remove)
        why = f"{path} was rewritten while we wrote it ({TRIES} tries)"
    if not parses and not wrote:
        print("~/.claude.json does not parse: not touched", file=sys.stderr)
    else:
        print(f"could not trust {root}: {why}", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
