#!/usr/bin/env python3
"""paneclass: what a tmux pane is doing (claude working/waiting/ready, a shell, a program).

Shared by tmux-dash (server.py) and the session helpers (sessions.py), so both read panes the same way.
CLI: paneclass.py status <pane-id>   -> prints "<kind> <status>"
     paneclass.py tellable <pane-id> -> exit 0 when a line may be typed into the pane (tmux-ctl tell); else exit 1
                                        with the reason on stdout
"""
import json
import os
import re
import shutil
import shlex
import subprocess
import sys
import time
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parent))  # python3 -I does not add the script dir
import tc_env  # noqa: E402

SHELLS = tc_env.SHELLS
VERSION_RE = re.compile(r"^\d+\.\d+\.\d+")
WAITING_RE = re.compile(tc_env.PROMPT_PATTERN, re.I)
# a teammate's own pane while its permission request sits with the lead: a boxed `✽ Waiting for team lead approval` title
WAITING_ON_LEAD_RE = re.compile(r"^\s*[│|]\s*\S?\s*Waiting for team lead approval\s*[│|]?\s*$", re.M)
WAITING_ON_LEAD = "waiting-on-lead"
WORKING_RE = re.compile(r"esc to interrupt", re.I)   # Claude Code before 2.1.316
# 2.1.316+: `<glyph> <Word>… (<elapsed> · ↓ <n> tokens)`; the whole line, so prose quoting one does not match
SPINNER_RE = re.compile(r"^[·✢✳✶✻✽*]\s+\S.*…\s*\((?:[^()]*·\s*)?\d+\s*[hms]\b[^)]*\)?\s*$")   # the bracket may start with hook text: `(running Stop hooks… 0/4 · 2s`
WRAP_TAIL_STOP_RE = re.compile(r"^(?:[·✢✳✶✻✽*⏺⎿│╭╰─━]|\s)")   # a row starting with these (or blank/indented) is not the rest of a wrapped spinner row
SPINNER_GLYPHS = "·✢✳✶✻✽*"
SPINNER_FIRST_RE = re.compile(r"^[·✢✳✶✻✽*]\s+\S.*…\s*$")   # first frame of a turn, before the "(elapsed" part appears
TIP_RE = re.compile(r"^\s*⎿\s+Tip:")   # the tip row a turn starts with, under a first-frame spinner
TASKLIST_RE = re.compile(r"^\s+(?:⎿\s*\xa0?\s*[◼◻✔☐☒]|[◼◻✔☐☒]|…\s+\+\d)")   # task-list rows under a task-label spinner: `  ⎿  ◼ …`, `     ◻ …`, `      … +13 pending`
# The teammate status row, at column 0, above the input rule: a line of claude/plugin/mods/team-band.js bandLine, then
# `[-]` or nothing. It is `Needs you: <window names>` and then `busy N`, `ready N`, `? N` (each only when N > 0, in that
# order) joined by ` · `. A window name may hold any text, so all that follows `Needs you: ` is taken.
_BAND_COUNTS = r"(?:busy N(?: · ready N)?(?: · \? N)?|ready N(?: · \? N)?|\? N)".replace("N", r"[1-9]\d*")
TEAM_ROW_RE = re.compile(rf"^(?:Needs you: \S.*|{_BAND_COUNTS}(?: +\[-\])?\s*$)")
SEP = "~|~"   # printable: tmux 3.4 on Linux prints control characters as octal escapes (\037) in list output


INPUT_RE = re.compile(r"^\s*[│|]?\s*[>❯]\s?(.*?)\s*[│|]?\s*$")
RULE_RE = re.compile(r"^\s*[─━]{10,}")
MENU_RE = re.compile(r"^\d+\.\s")
STATUS_TTL = 45   # seconds: an agent-status file older than this is ignored (the mod's heartbeat is 15 s)
MOD_STATES = {"busy": "working", "needs-you": "waiting", "ready": "ready"}


def status_dir():
    """Where claude/plugin/mods/agent-status.js writes one <session_id>.json per session."""
    return tc_env.state_dir() / "agent-status"


def mod_records(now=None, d=None):
    """pane id -> the parsed agent-status file (a dict), fresh files only, the newest per pane: one directory listing per call."""
    now = time.time() if now is None else now
    d = status_dir() if d is None else Path(d)
    best = {}
    try:
        names = os.listdir(d)
    except OSError:
        return {}
    for name in names:
        if not name.endswith(".json"):
            continue
        try:
            rec = json.loads((d / name).read_text())
            pane, state, upd = rec["pane"], rec["state"], float(rec["updatedAt"])
        except (OSError, ValueError, KeyError, TypeError):
            continue
        if not isinstance(pane, str) or state not in MOD_STATES or not -5 < now - upd < STATUS_TTL:
            continue
        if pane not in best or upd > best[pane][1]:
            best[pane] = (rec, upd)
    return {p: r for p, (r, _) in best.items()}


def mod_states(now=None, d=None):
    """pane id -> board status from fresh agent-status files."""
    return {p: MOD_STATES[r["state"]] for p, r in mod_records(now, d).items()}


SGR_RE = re.compile(r"\x1b\[([0-9;:]*)m")
ANSI_RE = re.compile(r"\x1b\[[0-9;:?]*[ -/]*[@-~]")


def _plain_and_dim(row):
    """(row without escape sequences, per-character 'drawn dim' flags). Dim is SGR 2, cleared by 0 or 22."""
    plain, dim, on, pos = [], [], False, 0
    for m in ANSI_RE.finditer(row):
        for ch in row[pos:m.start()]:
            plain.append(ch)
            dim.append(on)
        pos = m.end()
        sgr = SGR_RE.fullmatch(m.group())
        if sgr:
            params, i = sgr.group(1).split(";"), 0
            while i < len(params):
                head = params[i].split(":")[0]
                i += 1
                code = int(head) if head.isdigit() else 0
                if code in (38, 48, 58):   # extended colour: its parameters are not SGR codes
                    if ":" not in params[i - 1] and i < len(params):   # `;` form: 5;n or 2;r;g;b follow
                        i += 2 if params[i] == "5" else 4
                elif code in (0, 22):
                    on = False
                elif code == 2:
                    on = True
    for ch in row[pos:]:
        plain.append(ch)
        dim.append(on)
    return "".join(plain), dim


def input_has_text(rows):
    """True when Claude's input line holds text the user typed.

    Claude Code 2.1.x draws `❯ <text>` on the line right after a full-width `─` rule (an agent list may sit
    below); older versions draw `│ > <text> │` in a box. Scans the last ~30 rows for the lowest such line.
    Rows may carry escape sequences (capture-pane -e): text drawn entirely dim is Claude's suggested prompt, not input.
    """
    tail = [_plain_and_dim(r) for r in rows[-30:]]
    dims = [d for _, d in tail]
    tail = [t for t, _ in tail]
    for n in range(len(tail) - 1, -1, -1):
        m = INPUT_RE.match(tail[n])
        if not m:
            continue
        boxed = tail[n].lstrip()[:1] in ("│", "|")
        if not boxed and not (n > 0 and RULE_RE.match(tail[n - 1])):
            continue
        txt = m.group(1)
        if MENU_RE.match(txt):   # a numbered permission menu, not typing
            continue
        if txt and all(dims[n][i] for i in range(m.start(1), m.end(1)) if not tail[n][i].isspace()):
            return False   # a dimmed suggested prompt (Claude Code 2.1.330)
        return bool(txt) and not txt.startswith('Try "')   # the greyed placeholder is not input
    return False


def input_box_open(rows):
    """True when the pane shows Claude's input box: the lowest `❯` row sits between two rules and is no numbered menu row.
    A dialog replaces the box, so prompt words on such a pane are prose or a tool's text."""
    for n in range(len(rows) - 1, 0, -1):
        cur = rows[n].lstrip()
        if not cur.startswith("❯"):
            continue
        if MENU_RE.match(cur[1:].lstrip()) or not RULE_RE.match(rows[n - 1]):
            return False
        for below in rows[n + 1:]:
            if RULE_RE.match(below):
                return True
            if below.strip() and not below[0].isspace():   # not a wrapped row of the typed text
                return False
        return False
    return False


def spinner_live(rows):
    """True when the lowest spinner line is in the live area above the input box's rule (see _live_spinner_row)."""
    return _live_spinner_row(rows) is not None


TOKENS_RE = re.compile(r"[↓↑]\s*([\d.,]+\s*[kKmM]?)\s*tokens\b")   # `↓ 21.0k tokens` inside the spinner's bracket


def spinner_sample(rows):
    """(live, tokens) for the stall watch (spec 2026-11-26-stall-watch-design.md D1): live is spinner_live(rows); tokens is
    the live spinner row's token count as drawn (`21.0k`, `512`), None when the spinner is not live or shows no count."""
    row = _live_spinner_row(rows)
    m = TOKENS_RE.search(row) if row is not None else None
    return row is not None, (m.group(1).replace(" ", "") if m else None)


# `  ⎿  You've hit your weekly limit · resets Nov 28 at 1pm`: at the start of its row, bare or after `⎿`, so a row that
# quotes the sentence (assistant text, an indented continuation row, a file a tool shows) is not a limit
LIMIT_RE = re.compile(r"^(?:\s*⎿\s+)?You['’]ve hit your (?:\S+ )*?limit\s*·\s*resets\s+(.+?)\s*$")
RESET_RE = re.compile(r"^(?:([A-Z][a-z]{2}) (\d{1,2})(?:,| at) )?(\d{1,2})(?::(\d\d))?([ap]m)(?: \(([^)]+)\))?$")
MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def reset_time(text, seen):
    """The reset of a limit line (`usage_limit`'s text) as epoch seconds, None when it cannot be read. `seen` is when the
    line was first on screen. A time without a date that is up to 12 h before that sighting has passed (the line stays on
    the screen after its reset); any other is the next one."""
    m = RESET_RE.match(text)
    if not m:
        return None
    month, day, hour, minute, half, zone = m.groups()
    if not 1 <= int(hour) <= 12:
        return None
    try:
        tz = ZoneInfo(zone) if zone else None   # no zone: the machine's own
        base = datetime.fromtimestamp(seen, tz)
        at = base.replace(hour=int(hour) % 12 + (12 if half == "pm" else 0), minute=int(minute or 0), second=0, microsecond=0)
        if month:
            years = [at.replace(year=base.year + n, month=MONTHS.index(month) + 1, day=int(day)).timestamp() for n in (-1, 0, 1)]
            return min(years, key=lambda t: abs(t - seen))
    except (ValueError, KeyError, OSError):
        return None
    for n in (-1, 0, 1):
        t = (at + timedelta(days=n)).timestamp()
        if -12 * 3600 <= t - seen < 12 * 3600:
            return t
    return None


def usage_limit(rows):
    """The reset time of the lowest usage-limit line (stall watch spec D9), e.g. `Nov 28 at 1pm (America/New_York)` (a
    wrapped `(<zone>)` row is joined), when no assistant output (a `⏺` row) follows it; else None."""
    for n in range(len(rows) - 1, -1, -1):
        m = LIMIT_RE.match(rows[n])
        if not m:
            continue
        if any(r.lstrip().startswith("⏺") for r in rows[n + 1:]):
            return None   # the lead worked after it: the limit has passed
        when, nxt = m.group(1), (rows[n + 1].strip() if n + 1 < len(rows) else "")
        return f"{when} {nxt}" if nxt.startswith("(") and nxt.endswith(")") and "(" not in when else when
    return None


def _live_spinner_row(rows):
    """The lowest spinner line (joined when the pane width wrapped it) when it is in the live area above the input box's
    rule, else None.

    Rows between the spinner and the rule may be blank or indented (a tip, its wrapped line, a task list); a row at
    column 0 (a finished line, `⏺` output, an open prompt) means the spinner is transcript. The first-frame form
    (`✢ Thinking…`, no parenthesis) is live only when the rows before the rule are blank, `⎿ Tip:` rows, a tip's
    indented continuation lines directly after it, or task-list rows; the teammate status row (TEAM_ROW_RE) is skipped for both forms; any other indented row means it is transcript."""
    for n in range(len(rows) - 1, -1, -1):
        row, skip = rows[n], 1
        if row[:1] in SPINNER_GLYPHS and (row.count("(") > row.count(")") or not (SPINNER_FIRST_RE.match(row) or SPINNER_RE.match(row))) \
                and n + 1 < len(rows) and rows[n + 1] and not WRAP_TAIL_STOP_RE.match(rows[n + 1]):
            for joined in (row + " " + rows[n + 1], row + rows[n + 1]):   # a spinner row wrapped by the pane width, at any break
                if SPINNER_FIRST_RE.match(joined) or SPINNER_RE.match(joined):
                    row, skip = joined, 2
                    break
        first = bool(SPINNER_FIRST_RE.match(row))
        if not (first or SPINNER_RE.match(row)):
            continue
        in_tip = False   # the previous non-blank row was a tip row or its wrapped continuation
        for below in rows[n + skip:]:
            if RULE_RE.match(below):
                return row
            if not below.strip():
                in_tip = False
                continue
            if TEAM_ROW_RE.match(below):
                continue
            if first:
                tip = bool(TIP_RE.match(below))
                if tip or TASKLIST_RE.match(below):
                    in_tip = tip
                    continue
                if in_tip and below[0].isspace():
                    continue
                return None
            if not below[0].isspace():
                return None
        return None if any(r.strip() for r in rows[n + skip:]) else row   # no rule in view (a short capture): spinner at the bottom
    return None


def is_claude_cmd(cmd):
    return bool(VERSION_RE.match(cmd)) or "claude" in cmd.lower()


TASKS_HEAD_RE = re.compile(r"^ +\d+/\d+ tasks done")
TASKS_ROW_RE = re.compile(r"^  +\S")
DIVIDER = "─" * 10   # isdiv() in tools/lib/dialog.zsh: a row that starts with ten rule characters
TEAM_DIVIDER_RE = re.compile(r" @[A-Za-z0-9_.-]+ ─$")   # the teammate status divider, the last row of a pane with teammates
CURSOR_RE = re.compile(r"^\s*❯")


def _task_row(row):
    return bool(TASKS_ROW_RE.match(row)) and not CURSOR_RE.match(row) and not row.lstrip().startswith(DIVIDER)


def _above_tasklist(rows):
    """rows without a task list drawn as the last rows: a `N/M tasks done` row followed only by rows indented by two or more,
    none of them a cursor row or a divider, after a teammate status divider as the very last row is set aside (the rules of
    tasklist() and its caller in tools/lib/dialog.zsh). A session with tasks draws the list under an open prompt's footer, so
    the prompt can sit any number of rows above the bottom; above an input box the list is not the last rows and stays."""
    body = rows
    if rows and rows[-1].startswith(DIVIDER) and TEAM_DIVIDER_RE.search(rows[-1]):
        body = rows[:-1]
    for n in range(len(body) - 1, -1, -1):
        if TASKS_HEAD_RE.match(body[n]):
            if not all(_task_row(r) for r in body[n + 1:]):
                return rows
            n -= 1
            while n >= 0 and not rows[n].strip():
                n -= 1
            return rows[:n + 1]
    return rows


_WRAP_BREAK_RE = re.compile(r"^\s*(?:[─━╌│╭╰┌└]|$)")   # a blank row or a rule/box row never joins its neighbour


def _wrap_joined(rows):
    """rows plus each pair of adjacent text rows joined with one space: a key-hint footer that wraps at a narrow pane splits
    a phrase (`Enter to` / `resume`) across two rows. Pairs only; a blank row, a rule or a box row never joins."""
    out = list(rows)
    for a, b in zip(rows, rows[1:]):
        if not _WRAP_BREAK_RE.match(a) and not _WRAP_BREAK_RE.match(b):
            out.append(a.rstrip() + " " + b.lstrip())
    return out


def _waiting(tail_rows):
    return bool(WAITING_RE.search("\n".join(tail_rows)) or WAITING_RE.search("\n".join(_wrap_joined(tail_rows))))


PERMISSION_RE = re.compile(r"Do you want|Would you like")   # the permission text tools/lib/dialog.zsh tests


def dialog_kind(rows):
    """`permission` when the open dialog is a `Do you want…`/`Would you like…` prompt, `question` for any other open dialog, None when none is open."""
    tail_rows = _above_tasklist(rows)[-12:]
    if not _waiting(tail_rows):
        return None
    return "permission" if PERMISSION_RE.search("\n".join(tail_rows)) else "question"


def box_has_text(raw_rows):
    """True when the open input box (input_box_open) holds anything not drawn dim, on its `❯` row or a row below it down
    to the closing rule. Stricter than input_has_text, which reads the `❯` row and takes `Try "` for the placeholder by
    its words: a line typed over a draft would submit it. Claude's own suggestion and placeholder are dim."""
    rows = [_plain_and_dim(r) for r in raw_rows]
    top = next((n for n in range(len(rows) - 1, -1, -1) if rows[n][0].lstrip().startswith("❯")), len(rows))
    for n in range(top, len(rows)):
        plain, dim = rows[n]
        if n > top and RULE_RE.match(plain):
            break
        start = plain.index("❯") + 1 if n == top else 0
        if any(not ch.isspace() and not d for ch, d in zip(plain[start:], dim[start:])):
            return True
    return False


def holds_draft(raw_rows):
    """True when the input box holds a draft on any row: input_has_text (the `❯` row, and the older `│ >` box), or
    box_has_text for the rows below it. raw_rows: `capture-pane -e` rows."""
    return input_has_text(raw_rows) or (input_box_open([_plain_and_dim(r)[0].rstrip() for r in raw_rows]) and box_has_text(raw_rows))


def tell_refusal(raw_rows, bell, mod=None):
    """Why no line may be typed into this Claude pane, or None. raw_rows: `capture-pane -e` rows. An open input box means
    no dialog is up (a dialog replaces it), so the bell a finished turn leaves says nothing; without one the bell and the
    prompt words decide."""
    rows = [_plain_and_dim(r)[0].rstrip() for r in raw_rows]
    while rows and not rows[-1]:
        rows.pop()
    box = input_box_open(rows)
    if mod == "waiting" or (not box and (bell or _waiting(_above_tasklist(rows)[-25:]))):
        return "is waiting on the user (permission prompt or question) — tell the user, don't answer it"
    if box and box_has_text(raw_rows[:len(rows)]):
        return "has text in its input box — not typing over it"
    return None


def classify(cmd, rows, bell, mod=None):
    """kind: claude | shell | program ; status: waiting | working | ready | idle | running.
    mod: the pane's fresh agent-status state (mod_states()), preferred over pane text for a claude pane."""
    is_claude = is_claude_cmd(cmd)
    # Claude draws its prompts and spinner at the bottom; older scrollback may quote prompt text.
    tail_rows = _above_tasklist(rows)[-12:]
    tail = "\n".join(tail_rows)
    if cmd in SHELLS:
        return "shell", "idle"
    if is_claude:
        # the box is ~14 rows tall with the input box under it; it answers nothing here, the lead's own pane carries the dialog
        if WAITING_ON_LEAD_RE.search("\n".join(_above_tasklist(rows)[-20:])):
            return "claude", WAITING_ON_LEAD
        prompted = not input_box_open(rows) and _waiting(tail_rows)
        if mod:
            # a dialog the mod cannot see (subagent, sandbox network prompt) only shows in the pane: raise to waiting
            if mod != "waiting" and prompted:
                return "claude", "waiting"
            return "claude", mod
        if WORKING_RE.search(tail) or spinner_live(rows[-30:]):  # no spinner while a prompt is open
            return "claude", "working"
        if prompted:
            return "claude", "waiting"
        # Claude also rings the bell when it finishes; a real prompt is caught by WAITING_RE above.
        return "claude", "ready"
    return "program", "waiting" if bell else "running"


RESOLVER = Path(__file__).resolve().parent.parent / "bin" / "_tc_bins.zsh"


def tmux_bin():
    """The tmux binary, in the order bin/_tc_bins.zsh uses: $TC_TMUX, ~/.local/bin/tmux if executable, tmux on PATH."""
    if os.environ.get("TC_TMUX"):
        return os.environ["TC_TMUX"]
    own = Path.home() / ".local" / "bin" / "tmux"
    if os.access(own, os.X_OK) and own.is_file():
        return str(own)
    return shutil.which("tmux") or str(own)


def tmux_cmd(extra=()):
    """The tmux command every agent-board caller runs, as bin/_tc_bins.zsh resolves it (the one place that decides:
    TC_TMUX for the binary; TMUX_DASH_TMUX_ARGS, else the server of $TMUX, else agent-board's own server).
    Without zsh or the resolver (a copied board/): ~/.local/bin/tmux plus TMUX_DASH_TMUX_ARGS. extra args (e.g.
    -S socket) go after; tmux lets the last -S/-L win."""
    try:
        r = subprocess.run(["zsh", "-f", "-c", 'source "$1" && print -rN -- "${TC_TMUX_CMD[@]}"', "_", str(RESOLVER)],
                           capture_output=True, text=True, timeout=10)
        words = [w for w in r.stdout.split("\0") if w]
        if r.returncode == 0 and words:
            return words + list(extra)
    except (OSError, subprocess.SubprocessError):
        pass
    base = [tmux_bin()]
    return base + shlex.split(os.environ.get("TMUX_DASH_TMUX_ARGS", "")) + list(extra)


def tmux_runner(extra=(), env=None):
    """A tmux(*args, check=False) -> stdout callable; extra args (e.g. -S socket) go before the command. env: the
    environment tmux itself runs in (default: this process's), which a server it starts keeps."""
    base = tmux_cmd(extra)

    def run(*args, check=False):
        r = subprocess.run(base + list(args), capture_output=True, text=True, env=env)
        if check and r.returncode != 0:
            raise RuntimeError(r.stderr.strip() or f"tmux {args[0]} failed")
        return r.stdout

    return run


def pane_status(tmux, pane, lines=40):
    info = tmux("display", "-p", "-t", pane, f"#{{pane_current_command}}{SEP}#{{window_bell_flag}}", check=True).strip()
    cmd, _, bell = info.partition(SEP)
    rows = [l.rstrip() for l in tmux("capture-pane", "-p", "-J", "-t", pane, "-S", f"-{lines}").splitlines()]
    while rows and not rows[-1]:
        rows.pop()
    return classify(cmd, rows, bell == "1", mod_states().get(pane))


def pane_tell_refusal(tmux, pane):
    info = tmux("display", "-p", "-t", pane, f"#{{pane_id}}{SEP}#{{window_bell_flag}}{SEP}#{{pane_in_mode}}", check=True).strip()
    pane_id, bell, in_mode = info.split(SEP)
    if in_mode == "1":
        return "is in copy mode — keys would not reach the agent"
    raw = tmux("capture-pane", "-p", "-e", "-J", "-t", pane, "-S", "-40", check=True).splitlines()
    return tell_refusal(raw, bell == "1", mod_states().get(pane_id))


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "tellable":
        why = pane_tell_refusal(tmux_runner(), sys.argv[2])
        if why:
            print(why)
            sys.exit(1)
    elif len(sys.argv) == 3 and sys.argv[1] == "status":
        print(*pane_status(tmux_runner(), sys.argv[2]))
    else:
        print("usage: paneclass.py status|tellable <pane-id>", file=sys.stderr)
        sys.exit(2)
