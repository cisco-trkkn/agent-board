"""tc_env: the board's view of tools/lib/tc-env.zsh, the single definition of the state dir,
the shell-command list, the waiting-prompt regex and the worker model/effort choices.
Parsed, not copied: edit the .zsh file only. Test: tests/test_tc_env.py."""
import json
import os
import re
import sys
from pathlib import Path

LIB = Path(__file__).resolve().parent.parent / "tools" / "lib" / "tc-env.zsh"
_TEXT = LIB.read_text(encoding="utf-8")


def _quoted(name):
    return re.search(rf"^{name}='(.*)'\s*$", _TEXT, re.M).group(1)


def _array(name):
    return tuple(re.search(rf"^{name}=\((.*)\)\s*$", _TEXT, re.M).group(1).split())


SHELLS = frozenset(_quoted("TC_SHELLS").strip("()").split("|"))
PROMPT_PATTERN = _quoted("TC_PROMPT_RE")
MODELS = _array("TC_MODELS")
EFFORTS = _array("TC_EFFORTS")
DEFAULT_MODEL = re.search(r"^TC_DEFAULT_MODEL=(\S+)", _TEXT, re.M).group(1)
DEFAULT_EFFORT = re.search(r"^TC_DEFAULT_EFFORT=(\S+)", _TEXT, re.M).group(1)


# The variables a Claude session leaks into its children: a tmux server or pane the board starts must not inherit them.
# The one python copy of the list; the same names as bin/_tc_bins.zsh tc_clean_env and engine/lib/engine/env.js cleanEnv.
LEAKED = frozenset({"CLAUDECODE", "CLAUDE_PID", "CLAUDE_EFFORT", "AI_AGENT", "AGENT_BOARD_LEAD"})
LEAKED_PREFIX = "CLAUDE_CODE_"


def clean_env(env=None):
    """A copy of env (default: os.environ) without them. A launcher sets what its child needs after this."""
    env = os.environ if env is None else env
    return {k: v for k, v in env.items() if k not in LEAKED and not k.startswith(LEAKED_PREFIX)}


# The PATH of the scheduled jobs (the five board/*_schedule.py plists); launchd gives them no login shell. /usr/local/bin
# comes before /usr/bin: the user's python3 is there, and a tmux server the restore job starts hands this PATH to every pane.
LAUNCHD_PATH = "{home}/.local/bin:/opt/homebrew/bin:{home}/.bun/bin:/usr/local/bin:/usr/bin:/bin"


def launchd_path(home):
    return LAUNCHD_PATH.format(home=home)


def lineage_dir():
    """Same rule as TC_LINEAGE_DIR in tc-env.zsh: $TC_LINEAGE, else ${XDG_STATE_HOME:-$HOME/.local/state}/agent-board/lineage."""
    env = os.environ
    if env.get("TC_LINEAGE"):
        return Path(env["TC_LINEAGE"])
    return Path(env.get("XDG_STATE_HOME") or f"{env.get('HOME', '')}/.local/state") / "agent-board" / "lineage"


def state_dir():
    """Same rule as tc_state_dir in tc-env.zsh: $TC_STATE, else ${TMPDIR:-/tmp}/tmux-ctl-<uid>."""
    return Path(os.environ.get("TC_STATE") or f"{(os.environ.get('TMPDIR') or '/tmp').rstrip('/')}/tmux-ctl-{os.getuid()}")


def agent_base():
    """Same base as _dc_root in tools/lib/discord.zsh: $TC_STATE, else $HOME/.local/state/agent-board.
    Deliberately not state_dir(): the discord spool and the feed file must survive a reboot."""
    env = os.environ
    return Path(env.get("TC_STATE") or f"{env.get('HOME', '')}/.local/state/agent-board")


def discord_dir(project):
    return agent_base() / "discord" / project


HOST_PROJECT = "agent-board"   # its bot runs /new-project and gets the usage report; SOURCE_PROJECT in tools/discord-bridge/lib/commands.js


def shared_dir():
    """What the project bots share: views.json, ideas, sign-ins, merge evidence. `_shared` is never a valid project name."""
    return agent_base() / "discord" / "_shared"


def ensure_shared_dir():
    """shared_dir(), created with mode 700 (and closed to 700 when it was open). Every writer into it calls this first."""
    d = shared_dir()
    d.mkdir(mode=0o700, parents=True, exist_ok=True)
    d.chmod(0o700)
    return d


def feed_path(project):
    return agent_base() / "feed" / f"{project}.jsonl"


def desk_on(project, env=None, base=None):
    """The engine desk is on for <project>: TC_DESK is not 0 and its Discord bridge.json names a home channel. The one
    rule: engine/lib/engine/paths.js deskOn is the same, and the shell callers run `tc_env.py desk-on <project>`.
    base: the state dir that holds discord/ (default: agent_base()'s rule over env)."""
    env = os.environ if env is None else env
    if env.get("TC_DESK") == "0" or not project:
        return False
    base = base or env.get("TC_STATE") or f"{env.get('HOME', '')}/.local/state/agent-board"
    try:
        return bool(json.loads((Path(base) / "discord" / project / "bridge.json").read_text(encoding="utf-8")).get("channel"))
    except (OSError, ValueError, AttributeError):
        return False


if __name__ == "__main__":
    if len(sys.argv) != 3 or sys.argv[1] != "desk-on":
        print("usage: tc_env.py desk-on <project>", file=sys.stderr)
        sys.exit(2)
    sys.exit(0 if desk_on(sys.argv[2]) else 1)
