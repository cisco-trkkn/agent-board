#!/usr/bin/env python3
"""sessions: the helpers that find a dev session's project root and respawn its lead pane.
Moved out of the old relay module unchanged; server.py, discord_ops.py, dream.py and bin/tmux-ctl import them from here."""
import os
import shlex
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))  # python3 -I does not add the script dir
import paneclass  # noqa: E402

SEP = paneclass.SEP


def prompt_for(doc):
    return f"Read {doc} and continue from where the previous session left off."


def _git_root(d):
    """d's main checkout, d itself when git answers "not a repo", or None when git could not run (missing, hung)."""
    try:
        r = subprocess.run(["git", "-C", d, "rev-parse", "--path-format=absolute", "--git-common-dir", "--show-toplevel"],
                           capture_output=True, text=True, timeout=10)
    except (OSError, subprocess.SubprocessError):
        return None
    lines = r.stdout.splitlines()
    if r.returncode != 0 or len(lines) < 2 or not lines[0].strip():
        return d
    common, top = lines[0].strip(), lines[1].strip()
    home = os.environ.get("HOME", "")
    # ~ is itself a git repo: a plain folder under it must not resolve to ~ (bin/dev's rule). Compare the toplevel,
    # not the common dir's parent: a linked worktree of the ~ repo has its own toplevel and still maps to ~.
    if home and os.path.realpath(top) == os.path.realpath(home) and os.path.realpath(d) != os.path.realpath(home):
        return d
    return str(Path(common).parent)


def main_checkout(d):
    """d's project main checkout: a worktree maps to the repo that owns it; a non-git dir, a plain folder under ~,
    and a dir where git cannot run stay as is."""
    root = _git_root(d)
    return d if root is None else root


# start path -> (has its own .git, main checkout). A plain folder inside a parent repo changes when it is
# `git init`ed, so an entry is recomputed when the .git stat differs. A failure to run git is never cached.
_roots = {}


def _gone_root(start_path):
    """The main checkout for a start path that no longer exists (a removed worktree): the repo of its nearest existing
    parent, stopping before /. None when that parent is in no repo, git cannot run, or the repo's toplevel is $HOME."""
    p = os.path.dirname(os.path.normpath(start_path))
    while p != os.path.dirname(p) and not os.path.isdir(p):
        p = os.path.dirname(p)
    if p == os.path.dirname(p):   # reached /
        return None
    try:
        r = subprocess.run(["git", "-C", p, "rev-parse", "--path-format=absolute", "--git-common-dir", "--show-toplevel"],
                           capture_output=True, text=True, timeout=10)
    except (OSError, subprocess.SubprocessError):
        return None
    lines = r.stdout.splitlines()
    if r.returncode != 0 or len(lines) < 2 or not lines[0].strip():
        return None
    home = os.environ.get("HOME", "")
    if home and os.path.realpath(lines[1].strip()) == os.path.realpath(home):
        return None
    return str(Path(lines[0].strip()).parent)


def root_for(start_path):
    """The project's main checkout for a session started in start_path, or None when it cannot be known.

    An existing dir maps as before (cached per path). A path that is gone maps to the repo of its nearest existing
    parent (a removed <repo>/.claude/worktrees/x gives <repo>), unless that repo is ~ itself; its cache entry is
    dropped. An empty path, or a gone path in no repo, gives None: never a silent $HOME.
    """
    if not start_path:
        return None
    if not os.path.isdir(start_path):
        _roots.pop(start_path, None)
        return _gone_root(start_path)
    has_git = os.path.exists(os.path.join(start_path, ".git"))
    hit = _roots.get(start_path)
    if hit is not None and hit[0] == has_git:
        return hit[1]
    root = _git_root(start_path)
    if root is None:
        return start_path
    _roots[start_path] = (has_git, root)
    return root


class FolderGone(RuntimeError):
    """The session's start path is gone and maps to no main checkout."""


def session_start(tmux, sess):
    """The session's start path (#{session_path}) as tmux reports it, possibly empty or gone."""
    return tmux("display", "-p", "-t", f"={sess}:", "#{session_path}").strip()


def session_root(tmux, sess):
    """Where the new lead starts: the project's main checkout, never a worktree (auto-cleanup may remove it).
    The claude pane's current path is not used: Claude Code follows the lead's cd. Raises FolderGone when the start
    path is gone and maps to no checkout: the caller refuses to respawn."""
    start = session_start(tmux, sess)
    root = root_for(start)
    if root is None:
        raise FolderGone(f"project folder is gone: {start}")
    return root


def orchestrator():
    """The lead's launcher by absolute path: on a fresh install only ~/.local/bin/agent-board is linked, so <repo>/bin is not on PATH."""
    repo = os.environ.get("AGENT_BOARD_REPO") or str(Path(__file__).resolve().parent.parent)
    return str(Path(repo) / "bin" / "claude-orchestrator")


def launch_line(root, prompt=None):
    """The line typed into the fresh shell: cd to root first, then the launcher. The cd repairs a shell left in a
    gone directory (Claude Code refuses to start there) and fails loudly when root itself is gone."""
    cmd = shlex.quote(orchestrator()) + (f" {shlex.quote(prompt)}" if prompt else "")
    return f"cd -- {shlex.quote(root)} && {cmd}"


def login_shell(tmux):
    """What tmux itself runs for a new window: the global default-shell, else $SHELL, else /bin/sh."""
    out = tmux("show-options", "-gv", "default-shell").strip()
    return out if out.startswith("/") else (os.environ.get("SHELL") or "/bin/sh")


def respawn(tmux, pane, root, prompt=None):
    """Replace whatever runs in pane with a fresh login shell in root, then start claude-orchestrator [prompt].
    The shell is passed explicitly: respawn-pane without a command re-runs the pane's original start command."""
    tmux("respawn-pane", "-k", "-t", pane, "-c", root, login_shell(tmux), "-l", check=True)
    tmux("send-keys", "-t", pane, "-l", "--", launch_line(root, prompt), check=True)
    tmux("send-keys", "-t", pane, "Enter", check=True)


def lead_pane(tmux, project):
    """(session, pane id, window name) of the project's lead, or None. The session is a real, non-bg one: the project
    key may be a group name that list-windows cannot target. R3: window `claude`, else `claude-next`."""
    rows = [l.split(SEP) for l in tmux("list-sessions", "-F", f"#{{session_name}}{SEP}#{{session_group}}{SEP}#{{@tc_bg}}").splitlines()]
    live = [r for r in rows if len(r) == 3 and not r[2]]
    names = [r[0] for r in live if r[0] == project] + [r[0] for r in live if r[1] == project and r[0] != project]
    for sess in names:
        try:
            wins = [l.split(SEP) for l in tmux("list-windows", "-t", f"={sess}", "-F", f"#{{window_name}}{SEP}#{{window_id}}{SEP}#{{pane_id}}", check=True).splitlines()]
        except RuntimeError:
            continue
        for want in ("claude", "claude-next"):
            for w in wins:
                if len(w) == 3 and w[0] == want:
                    return sess, w[2], want
    return None


def newest_handoff(root, handoffs):
    """The newest handoffs/*.md (not drafts/) whose first line is `Project: <root>`, or None."""
    best = (-1.0, None)
    try:
        names = sorted(os.listdir(handoffs))
    except OSError:
        return None
    for n in names:
        p = os.path.join(handoffs, n)
        if not n.endswith(".md") or not os.path.isfile(p):
            continue
        try:
            with open(p, errors="replace") as f:
                first = f.readline().rstrip("\r\n")
            m = os.path.getmtime(p)
        except OSError:
            continue
        if first == f"Project: {root}" and m > best[0]:
            best = (m, p)
    return best[1]
