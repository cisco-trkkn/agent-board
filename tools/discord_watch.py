#!/usr/bin/env python3
"""discord_watch.py — the watchdog behind `tmux-ctl discord watch --once` (launchd runs it every 60 s).

A lead started with `--channels plugin:discord@claude-plugins-official` must have a discord MCP server (server.ts)
among its descendants. When one is missing (Claude Code skipped the connection after a cached failure, or the server
died) the watchdog reconnects it through /mcp if the lead's pane is idle at its prompt, and sends a macOS banner (at
most once per lead per 15 minutes) when it could not. It does not use the board: tmux, ps and the pane's own text only.

For a project with the engine desk off (TC_DESK=0, or no home channel in its bridge.json) it also restarts an idle lead
that has no channel while the project has a token and nobody holds the bot. With the desk on it never does: no lead
takes the channel then.

State and log: ${TC_STATE:-~/.local/state/agent-board}/discord-watch.{json,log}.
Off: TC_DISCORD_WATCH=0, or a file discord-watch.off in that directory."""
import json
import os
import plistlib
import re
import shlex
import shutil
import subprocess
import sys
import time
from collections import namedtuple
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "board"))
import paneclass  # noqa: E402
import tc_env  # noqa: E402

CHANNEL = "plugin:discord@claude-plugins-official"
NOTIFY_EVERY = 900      # seconds between two banners for one lead
GRACE = 45              # a lead younger than this may still be starting its servers
DC_BUN = re.compile(r"\bbun run\b.*\bstart\b|\bbun\b.*\bserver\.ts\b|\bnode\b.*(?:^|[ /])server\.ts\b")   # the plugin's launchers: bun run --cwd <plugin> start, bun <path>/server.ts, node --experimental-strip-types <path>/server.ts
VERSION_ARG0 = re.compile(r"^\d+\.\d+\.\d+$")

Proc = namedtuple("Proc", "pid ppid age args")


def state_dir(env=None):
    env = os.environ if env is None else env
    return Path(env.get("TC_STATE") or Path.home() / ".local" / "state" / "agent-board")


def _etime(s):
    """ps etime ([[dd-]hh:]mm:ss) -> seconds."""
    days, _, rest = s.rpartition("-")
    parts = [int(x) for x in rest.split(":")]
    sec = 0
    for p in parts:
        sec = sec * 60 + p
    return sec + (int(days) * 86400 if days else 0)


def parse_ps(out):
    t = {}
    for line in out.splitlines():
        f = line.split(None, 3)
        if len(f) < 4:
            continue
        try:
            t[int(f[0])] = Proc(int(f[0]), int(f[1]), _etime(f[2]), f[3])
        except ValueError:
            continue
    return t


def read_table():
    r = subprocess.run(["ps", "-axo", "pid=,ppid=,etime=,args="], capture_output=True, text=True, timeout=15)
    return parse_ps(r.stdout)


def _is_claude(args):
    arg0 = args.split(None, 1)[0]
    base = os.path.basename(arg0)
    return base == "claude" or bool(VERSION_ARG0.match(base))


def find_leads(table):
    """claude processes started with the discord channel, as `--channels plugin:discord@…` or `--channels=plugin:…`."""
    def has_channel(args):
        w = args.split()
        return CHANNEL in w or f"--channels={CHANNEL}" in w
    return [p.pid for p in table.values() if has_channel(p.args) and _is_claude(p.args)]


def descendants(pid, table):
    kids = {}
    for p in table.values():
        kids.setdefault(p.ppid, []).append(p.pid)
    out, todo = [], list(kids.get(pid, []))
    while todo:
        n = todo.pop()
        out.append(n)
        todo += kids.get(n, [])
    return out


def _is_server(args):
    if "discord-mcp-stub.js" in args:   # a stub is not a live channel
        return False
    return "discord-mcp-launch" in args or ("/discord/" in args and bool(DC_BUN.search(args)))


def has_server(pid, table):
    return any(_is_server(table[d].args) for d in descendants(pid, table))


def pane_of(pid, table, panes):
    """pane id of the tmux pane whose process is pid or one of its ancestors (panes: pane_pid -> pane id)."""
    seen = set()
    while pid in table and pid not in seen:
        if pid in panes:
            return panes[pid]
        seen.add(pid)
        pid = table[pid].ppid
    return panes.get(pid)


BACKOFF_FIRST, BACKOFF_CAP = 60, 1800   # seconds between reconnect attempts: 60, 120, 240 ... capped at 30 min


class State:
    """notified: pid -> last banner time. tries: pid -> {"n": failed attempts in a row, "next": earliest next attempt}."""

    def __init__(self, path):
        self.path = Path(path)
        self.notified, self.tries = {}, {}
        self.idle_seen, self.restarted = {}, {}     # project-keyed (the bot-less lead repair); prune leaves them alone
        try:
            d = json.loads(self.path.read_text())
            self.idle_seen = {str(k): int(v) for k, v in d.get("idle_seen", {}).items()}
            self.restarted = {str(k): float(v) for k, v in d.get("restarted", {}).items()}
            self.notified = {int(k): float(v) for k, v in d.get("notified", {}).items()}
            self.tries = {int(k): {"n": int(v["n"]), "next": float(v["next"])} for k, v in d.get("tries", {}).items()}
        except (OSError, ValueError, AttributeError, TypeError, KeyError):
            self.notified, self.tries, self.idle_seen, self.restarted = {}, {}, {}, {}

    def should_notify(self, pid, now):
        return now - self.notified.get(pid, -1e12) >= NOTIFY_EVERY

    def mark_notified(self, pid, now):
        self.notified[pid] = now
        self.save()

    def may_try(self, pid, now):
        return now >= self.tries.get(pid, {"next": 0})["next"]

    def failed(self, pid, now):
        """Record a failed reconnect; returns how many in a row. The next attempt waits 60 s, then 120, 240 ... up to 30 min."""
        n = self.tries.get(pid, {"n": 0})["n"] + 1
        self.tries[pid] = {"n": n, "next": now + min(BACKOFF_FIRST * 2 ** (n - 1), BACKOFF_CAP)}
        self.save()
        return n

    def alive(self, pid):
        """A server was seen under this lead: forget its failures."""
        if self.tries.pop(pid, None) is not None:
            self.save()

    def prune(self, live):
        gone = [p for p in set(self.notified) | set(self.tries) if p not in live]
        for p in gone:
            self.notified.pop(p, None)
            self.tries.pop(p, None)
        if gone:
            self.save()

    def save(self):
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_name(self.path.name + ".tmp")
            tmp.write_text(json.dumps({"notified": {str(k): v for k, v in self.notified.items()},
                                       "tries": {str(k): v for k, v in self.tries.items()},
                                       "idle_seen": self.idle_seen, "restarted": self.restarted}))
            os.replace(tmp, self.path)
        except OSError:
            pass


# ---- the pane

def idle_at_prompt(cmd, rows, mod):
    """A claude pane that is ready (no spinner, no dialog) and whose input line is empty."""
    if paneclass.classify(cmd, rows, False, mod) != ("claude", "ready"):
        return False
    return not paneclass.input_has_text(rows) and not paneclass.spinner_live(rows[-30:])   # a fresh mod state can say ready over a live spinner


COMMAND = "/mcp reconnect plugin:discord:discord"
QUIET_GAP = 3      # seconds between the two captures that must show an untouched, empty input line (TC_DISCORD_WATCH_QUIET)
NOT_TYPED = "pane busy or has typed text"
QUIET_GAP_MAX = 10 # TC_DISCORD_WATCH_QUIET is capped here: it was a 30 s activity window before it became the gap
NOT_QUIET = "input line not quiet (busy, typed text or changing)"


def input_text(rows):
    """The text on Claude's input line (the `❯` line right below a full-width rule, lowest first), '' when empty,
    None when there is no input line. Same screen rules as paneclass.input_has_text."""
    tail = rows[-30:]
    for n in range(len(tail) - 1, -1, -1):
        m = paneclass.INPUT_RE.match(tail[n])
        if not m:
            continue
        boxed = tail[n].lstrip()[:1] in ("│", "|")
        if not boxed and not (n > 0 and paneclass.RULE_RE.match(tail[n - 1])):
            continue
        txt = m.group(1)
        return "" if txt.startswith('Try "') else txt
    return None


def input_frame(rows):
    """The input box as drawn: the rule above the input line, the line itself and the rule below it (when there is one).
    The status rows under the box (ctx %, usage) redraw on their own, so they are left out. None when there is no input line."""
    tail = rows[-30:]
    for n in range(len(tail) - 1, 0, -1):
        if paneclass.INPUT_RE.match(tail[n]) and paneclass.RULE_RE.match(tail[n - 1]):
            below = tail[n + 1] if n + 1 < len(tail) and paneclass.RULE_RE.match(tail[n + 1]) else ""
            return (tail[n - 1], tail[n], below)
    return None


def quiet_gap(env=None):
    """Seconds between the two quiet captures: TC_DISCORD_WATCH_QUIET (0..QUIET_GAP_MAX), QUIET_GAP when unset or not a number."""
    env = os.environ if env is None else env
    try:
        v = float(env.get("TC_DISCORD_WATCH_QUIET") or QUIET_GAP)
    except ValueError:
        v = QUIET_GAP
    return min(max(v, 0), QUIET_GAP_MAX)


def unsafe_reason(in_mode):
    return "pane in copy mode" if in_mode else None


class PaneCtl:
    """What reconnect() needs from a pane: capture() -> rows, type_text(t), enter(), clear(), check() -> reason or None,
    pane_idle() -> bool, sleep(s), remove(back, count): delete count characters that end `back` characters before the end
    of the input line (End, Left x back, Backspace x count)."""

    def __init__(self, capture, type_text, enter, clear, check, pane_idle, sleep=time.sleep, remove=None):
        self.capture, self.type_text, self.enter, self.clear = capture, type_text, enter, clear
        self.check, self.pane_idle, self.sleep, self.remove = check, pane_idle, sleep, remove


def _remove_command(ctl, line):
    """The line did not read back as the command: take our text out and keep the user's. Done only when the line holds the
    command once; afterwards the line must be exactly the user's own text, else it is left as it is and the caller notifies."""
    left_as_is = "input changed while typing, line left as is"
    if not line or line.count(COMMAND) != 1 or ctl.remove is None:
        return left_as_is
    before, _, after = line.partition(COMMAND)
    ctl.remove(len(after), len(COMMAND))
    ctl.sleep(0.3)
    if input_text(ctl.capture()) != before + after:
        return left_as_is
    return "input changed while typing"


def reconnect(ctl, has_server, settle=8, quiet_gap=QUIET_GAP):
    """Type `/mcp reconnect plugin:discord:discord` and Enter into an idle pane. 'ok', 'no server after reconnect' (the
    command ran) or why nothing was sent. The pane is checked again right before typing; after typing, the input line must
    read back exactly the command (the user may have started typing) or no Enter is sent and only our command text is
    removed from the line, so what the user typed stays."""
    why = ctl.check()
    if why:
        return why
    # nobody is typing: two captures quiet_gap apart, both idle with an empty input line, the input box identical
    first = ctl.capture()
    if not idle_at_prompt("claude", first, None) or input_text(first) != "":
        return NOT_QUIET
    ctl.sleep(quiet_gap)
    second = ctl.capture()
    if not idle_at_prompt("claude", second, None) or input_text(second) != "" or input_frame(first) != input_frame(second):
        return NOT_QUIET
    why = ctl.check()
    if why:
        return why
    if not ctl.pane_idle() or input_text(ctl.capture()) != "":
        return NOT_TYPED
    ctl.type_text(COMMAND)
    ctl.sleep(0.3)                  # the slash-command list needs a moment before Enter submits
    line = input_text(ctl.capture())
    if line != COMMAND:
        return _remove_command(ctl, line)
    ctl.enter()
    for _ in range(settle * 2):
        ctl.sleep(0.5)
        if has_server():
            return "ok"
    return "no server after reconnect"


# ---- the bot-less lead repair (spec 2026-11-19 §3)

RESTART_EVERY = 900     # seconds between two restart attempts for one project
IDLE_RUNS = 2           # consecutive idle runs before a restart
LEAD_WINDOWS = ("claude", "claude-next")


def projects_with_token(sd):
    """Projects with a bot token: <state>/discord/<project>/.env holds DISCORD_BOT_TOKEN=… (`_ops` and other `_` dirs are not projects)."""
    out = []
    for d in sorted((Path(sd) / "discord").glob("*")):
        if d.name.startswith("_") or not d.is_dir():
            continue
        try:
            if any(l.startswith("DISCORD_BOT_TOKEN=") and len(l) > 18 for l in d.joinpath(".env").read_text().splitlines()):
                out.append(d.name)
        except OSError:
            continue
    return out


def pick_lead(project, rows):
    """(pane id, pane pid) of the project's lead window, or None. rows: (session, group, bg, window name, pane id, pane pid).
    A real (non-bg) session named for the project or in its group; window `claude`, else `claude-next`; nothing else is a lead."""
    live = [r for r in rows if not r[2] and (r[0] == project or r[1] == project)]
    for want in LEAD_WINDOWS:
        for r in live:
            if r[3] == want:
                return r[4], int(r[5])
    return None


def _lead_of(project):
    SEP = "\t"
    try:
        out = _tmux()("list-windows", "-a", "-F", SEP.join(["#{session_name}", "#{session_group}", "#{@tc_bg}", "#{window_name}", "#{pane_id}", "#{pane_pid}"]))
    except (OSError, subprocess.SubprocessError):
        return None
    rows = [l.split(SEP) for l in out.splitlines()]
    return pick_lead(project, [r for r in rows if len(r) == 6 and r[5].isdigit()])


def _holder(project):
    """Who holds the project's bot, by tools/lib/discord.zsh dc_holder: '<pid> <pane|->' or ''. A failure to ask reads as held (never restart on a guess)."""
    lib = Path(__file__).resolve().parent / "lib" / "discord.zsh"
    d = state_dir() / "discord" / project
    try:
        r = subprocess.run(["zsh", "-c", 'source "$1" && dc_holder "$2"', "dc", str(lib), str(d)], capture_output=True, text=True, timeout=30)
    except (OSError, subprocess.SubprocessError):
        return "unknown"
    return r.stdout.strip() if r.returncode == 0 else "unknown"


def _restart(project):
    """(ok, text): `tmux-ctl lead-restart <project> --resume`."""
    try:
        r = subprocess.run([str(tmux_ctl_path()), "lead-restart", project, "--resume"], capture_output=True, text=True, timeout=120)
    except (OSError, RuntimeError, subprocess.SubprocessError) as e:
        return False, str(e)
    text = " ".join(((r.stderr or "") + " " + (r.stdout or "")).split())[-200:]
    return r.returncode == 0, text or f"exit {r.returncode}"


def _post(project, text):
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "board"))
    import discord_feed
    import tc_env
    discord_feed.outbox_write(tc_env.discord_dir(project), {"op": "post", "text": text, "tier": "routine", "mention_user": False})


def _claude_under(pane_pid, table):
    """Args of the claude process in the pane (the pane's own process or a descendant), or None."""
    for pid in [pane_pid] + descendants(pane_pid, table):
        if pid in table and _is_claude(table[pid].args):
            return table[pid].args
    return None


def _has_channel(args):
    w = args.split()
    return CHANNEL in w or f"--channels={CHANNEL}" in w


def repair_botless(st, now, table, log, projects, holder, lead_of, pane_idle, restart, post, notify):
    for project in projects:
        def reset():
            if st.idle_seen.pop(project, None) is not None:
                st.save()
        if holder(project):
            reset()
            continue
        lead = lead_of(project)
        args = _claude_under(lead[1], table) if lead else None
        if args is None or _has_channel(args) or not pane_idle(lead[0]):
            reset()
            continue
        n = st.idle_seen.get(project, 0) + 1
        st.idle_seen[project] = n
        st.save()
        if n < IDLE_RUNS or now - st.restarted.get(project, -1e12) < RESTART_EVERY:
            continue
        st.restarted[project] = now          # an attempt counts, successful or not
        st.idle_seen.pop(project, None)
        st.save()
        ok, text = restart(project)
        if ok:
            log(f"project {project} pane {lead[0]}: lead had no discord channel and nobody holds the bot, restarted with --resume")
            try:
                post(project, f"{project} lead reconnected to Discord")
            except Exception as e:  # noqa: BLE001 - the restart worked; a failed post is only logged
                log(f"project {project}: post failed: {e}")
        else:
            log(f"project {project} pane {lead[0]}: lead restart failed: {text}")
            notify("Discord lead restart failed", f"{project}: tmux-ctl lead-restart --resume failed: {text}")


# ---- one pass

def watch_once(env=None, now=None, table=None, panes=None, pane_idle=None, do_reconnect=None, notify=None,
               projects=None, holder=None, restart=None, lead_of=None, post=None):
    env = os.environ if env is None else env
    now = time.time() if now is None else now
    sd = state_dir(env)
    if env.get("TC_DISCORD_WATCH") == "0" or (sd / "discord-watch.off").exists():
        return []
    table = read_table() if table is None else table
    leads = find_leads(table)
    st = State(sd / "discord-watch.json")
    st.prune(set(leads))
    lines = []

    def log(msg):
        line = f"{time.strftime('%Y-%m-%dT%H:%M:%S', time.localtime(now))} {msg}"
        lines.append(line)
        try:
            sd.mkdir(parents=True, exist_ok=True)
            with open(sd / "discord-watch.log", "a") as f:
                f.write(line + "\n")
        except OSError:
            pass

    # With the engine desk on for a project (tc_env.desk_on) its lead takes no plugin, so a channel-less lead is healthy:
    # the bot-less repair runs only for the others.
    plist = [p for p in (projects_with_token(sd) if projects is None else projects()) if not tc_env.desk_on(p, env, base=sd)]
    if plist:
        try:
            repair_botless(st, now, table, log, plist, holder or _holder, lead_of or _lead_of, pane_idle or _pane_idle,
                           restart or _restart, post or _post, notify or _notify)
        except Exception as e:   # noqa: BLE001 -- the old reconnect path below must still run
            log(f"repair skipped: {type(e).__name__}: {e}")
    grace = float(env.get("TC_DISCORD_WATCH_GRACE") or GRACE)
    for pid in leads:
        if has_server(pid, table):
            st.alive(pid)
    need = [p for p in leads if table[p].age >= grace and not has_server(p, table) and st.may_try(p, now)]
    if not need:
        return lines
    if panes is None:
        panes = tmux_panes()
    for pid in sorted(need):
        pane = pane_of(pid, table, panes)
        why = ""
        if pane is None:
            why = "no tmux pane"
            log(f"lead pid {pid}: discord server missing, {why}")
        elif not (pane_idle or _pane_idle)(pane):
            why = NOT_TYPED
            log(f"lead pid {pid} pane {pane}: discord server missing, {why}, not typing")
        else:
            res = (do_reconnect or _do_reconnect)(pane)
            log(f"lead pid {pid} pane {pane}: discord server missing, reconnect: {res}")
            if res == "ok":
                st.alive(pid)
                continue
            if res == "no server after reconnect":      # the command ran and did not help: back off, one banner
                if st.failed(pid, now) == 1:
                    (notify or _notify)("Discord is down", f"lead pid {pid}: reconnect did not bring the server back; retrying with backoff. Check /mcp.")
                    log(f"lead pid {pid} pane {pane}: notified, backing off")
                continue
            why = res                                   # nothing was typed: same as a busy pane
        if st.should_notify(pid, now):
            st.mark_notified(pid, now)
            (notify or _notify)("Discord is down", f"lead pid {pid}: {why}. Run /mcp reconnect plugin:discord:discord.")
            log(f"lead pid {pid}: notified")
    return lines


# ---- the real world

def _tmux():
    return paneclass.tmux_runner()


def tmux_panes():
    try:
        out = _tmux()("list-panes", "-a", "-F", "#{pane_pid} #{pane_id}")
    except (OSError, subprocess.SubprocessError):
        return {}
    d = {}
    for line in out.splitlines():
        a, _, b = line.partition(" ")
        if a.isdigit() and b:
            d[int(a)] = b.strip()
    return d


SGR_RE = re.compile(r"\x1b\[([0-?]*)m")
ANSI_RE = re.compile(r"\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[@-Z\\-_])")
COLOUR_ARGS = {"5": 1, "2": 3}   # after 38/48/58: `5;n` takes one more parameter, `2;r;g;b` three


def _dim_flips(params, dim):
    """Dim state after one SGR sequence, or None when it does not parse (the caller then trusts nothing on the line).
    A standalone 2 turns dim on; 22 and 0 (or an empty list or entry) turn it off. The arguments of the colour
    attributes 38, 48 and 58 (`38;5;2`, `38;2;r;g;b`, and the colon form `38:2::r:g:b`) are skipped: their 2 is a colour."""
    toks = params.split(";") if params else [""]
    i = 0
    while i < len(toks):
        head = toks[i].split(":")[0]
        if not (head.isascii() and (head.isdigit() or head == "")) or not all(p.isascii() and (p.isdigit() or p == "") for p in toks[i].split(":")):
            return None
        i += 1
        if head in ("38", "48", "58"):
            if ":" in toks[i - 1]:
                continue                        # the colon form carries its own arguments
            kind = toks[i] if i < len(toks) else None
            if kind not in COLOUR_ARGS:
                return None
            args = toks[i + 1:i + 1 + COLOUR_ARGS[kind]]
            if len(args) != COLOUR_ARGS[kind] or not all(a.isascii() and a.isdigit() for a in args):
                return None
            i += 1 + COLOUR_ARGS[kind]
        elif head == "2":
            dim = True
        elif head in ("0", "22", ""):
            dim = False
    return dim


def _plain_line(line):
    """The line without escape sequences; on an input line (`❯ …`) also without its dim text, which is Claude's greyed
    prompt suggestion (real 2.1.322 capture: fixtures/discord-watch/real-ghost-suggestion.ansi), not typed text.
    An SGR sequence that does not parse leaves the whole line as it is: unknown styling counts as typed."""
    out, dim, pos, plain = [], False, 0, ANSI_RE.sub("", line)
    ghostable = bool(paneclass.INPUT_RE.match(plain))
    for m in ANSI_RE.finditer(line):
        out.append((line[pos:m.start()], dim))
        if m.group().endswith("m") and m.group().startswith("\x1b["):
            sgr = SGR_RE.fullmatch(m.group())
            new = _dim_flips(sgr.group(1), dim) if sgr else None
            if new is None:
                ghostable = False
            else:
                dim = new
        pos = m.end()
    out.append((line[pos:], dim))
    return "".join(t for t, d in out if not (d and ghostable)).rstrip()


def plain_rows(text):
    """Rows from a `capture-pane -p -e -J` capture: escapes removed, dim text on the input line dropped (a prompt suggestion)."""
    rows = [_plain_line(l) for l in text.splitlines()]
    while rows and not rows[-1]:
        rows.pop()
    return rows


def _rows(pane):
    return plain_rows(_tmux()("capture-pane", "-p", "-e", "-J", "-t", pane, "-S", "-40"))


def _pane_idle(pane):
    # the pane holds a claude process (find_leads found it by its command line), whatever tmux calls the command
    # (a bare version number, node...): classify it as claude
    return idle_at_prompt("claude", _rows(pane), paneclass.mod_states().get(pane))


def send_remove(t, pane, back, count):
    """Delete `count` characters that end `back` characters before the end of the input line: End, Left×back, BSpace×count."""
    keys = ["End"] + ["Left"] * back + ["BSpace"] * count
    t("send-keys", "-t", pane, *keys)


def _do_reconnect(pane):
    t = _tmux()

    def check():
        f = t("display", "-p", "-t", pane, "#{pane_in_mode} #{pane_pid}").split()
        if len(f) < 2:
            return "pane not found"
        return unsafe_reason(f[0] != "0")

    pid = int((t("display", "-p", "-t", pane, "#{pane_pid}").strip() or "0"))

    def leads():
        tbl = read_table()
        return tbl, [p for p in find_leads(tbl) if pane_of(p, tbl, {pid: pane}) == pane]

    if not leads()[1]:
        return "lead has gone"           # never type into a shell prompt

    def server():
        tbl, lead = leads()
        return bool(lead) and all(has_server(p, tbl) for p in lead)

    ctl = PaneCtl(lambda: _rows(pane),
                  lambda text: t("send-keys", "-t", pane, "-l", text),
                  lambda: t("send-keys", "-t", pane, "Enter"),
                  lambda: t("send-keys", "-t", pane, "C-u"),
                  check, lambda: _pane_idle(pane),
                  remove=lambda back, count: send_remove(t, pane, back, count))
    return reconnect(ctl, server, quiet_gap=quiet_gap())


def _notify(title, text):
    if sys.platform != "darwin" or os.environ.get("TC_NOTIFY") == "0":
        return
    try:
        sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "board"))
        import notify as board_notify
        subprocess.run(board_notify.banner_argv(title, text), capture_output=True, timeout=10)
    except Exception:  # noqa: BLE001 - a banner that fails is not worth failing the watchdog
        pass


# ---- the launchd job (every 60 s), same shape as `agent-worktrees schedule`

LABEL = "com.user.agent-board-discord-watch"


def _home():
    return Path(os.environ.get("TW_HOME") or Path.home())


def _plist_path(home=None):
    return Path(home or _home()) / "Library" / "LaunchAgents" / f"{LABEL}.plist"


def plist_text(cli_path, home):
    """The LaunchAgent plist (bytes): `<cli_path> discord watch --once` every 60 seconds."""
    log = f"{home}/.local/state/agent-board/discord-watch.launchd.log"
    return plistlib.dumps({
        "Label": LABEL,
        "ProgramArguments": [str(cli_path), "discord", "watch", "--once"],
        "StartInterval": 60,
        "StandardOutPath": log,
        "StandardErrorPath": log,
        # ~/.bun/bin: tmux-ctl's helpers and the plugin's launcher live there; tmux and python3 come from the other two
        "EnvironmentVariables": {"PATH": f"{home}/.local/bin:/opt/homebrew/bin:{home}/.bun/bin:/usr/bin:/bin"},
    })


def _launchctl(*args):
    cmd = shlex.split(os.environ.get("TW_LAUNCHCTL") or "launchctl")
    try:
        return subprocess.run([*cmd, *args], capture_output=True, text=True, timeout=30)
    except (OSError, subprocess.TimeoutExpired) as e:
        return subprocess.CompletedProcess(args, 127, "", str(e))


def _executable(p):
    return p.is_file() and os.access(p, os.X_OK)


def tmux_ctl_path(home=None):
    """~/.local/bin/tmux-ctl, else the one beside this checkout (TW_BIN_DIR is the test seam); RuntimeError otherwise."""
    beside = Path(os.environ.get("TW_BIN_DIR") or Path(__file__).resolve().parent.parent / "bin")
    cands = [Path(home or _home()) / ".local" / "bin" / "tmux-ctl", beside / "tmux-ctl"]
    for c in cands:
        if _executable(c):
            return c
    raise RuntimeError("no executable tmux-ctl to schedule; checked " + ", ".join(str(c) for c in cands))


def schedule_install():
    home = _home()
    target = tmux_ctl_path(home)               # before anything is written
    plist = _plist_path(home)
    plist.parent.mkdir(parents=True, exist_ok=True)
    (home / ".local" / "state" / "agent-board").mkdir(parents=True, exist_ok=True)
    lines = []
    if plist.exists():
        bak = plist.with_name(f"{plist.name}.bak-{datetime.now():%Y%m%d}")
        shutil.copy2(plist, bak)
        lines.append(f"backed up the old plist to {bak}")
    plist.write_bytes(plist_text(target, str(home)))
    uid = os.getuid()
    _launchctl("bootout", f"gui/{uid}/{LABEL}")   # not loaded yet is fine
    r = _launchctl("bootstrap", f"gui/{uid}", str(plist))
    if r.returncode != 0:
        raise RuntimeError(f"launchctl bootstrap failed: {(r.stderr or r.stdout).strip()}")
    return lines + [f"installed {plist}: discord watch --once every 60 seconds"]


def schedule_uninstall():
    plist = _plist_path()
    _launchctl("bootout", f"gui/{os.getuid()}/{LABEL}")
    if plist.exists():
        plist.unlink()
        return [f"removed {plist}"]
    return ["not installed"]


def schedule_status():
    r = _launchctl("print", f"gui/{os.getuid()}/{LABEL}")
    if r.returncode != 0:
        return ["not installed"]
    keep = [l.strip() for l in r.stdout.splitlines() if re.match(r"^\t(state|last exit code) = ", l)]
    return keep or ["installed"]


def main(argv):
    if argv[:1] == ["--once"] or not argv:
        for line in watch_once():
            print(line)
        return 0
    if argv[:1] in (["install"], ["uninstall"], ["status"]):
        if sys.platform != "darwin" and "TW_LAUNCHCTL" not in os.environ and not shutil.which("launchctl"):
            print("discord watch: launchd is macOS only; run `tmux-ctl discord watch --once` from cron or a timer", file=sys.stderr)
            return 2
        try:
            lines = {"install": schedule_install, "uninstall": schedule_uninstall, "status": schedule_status}[argv[0]]()
        except RuntimeError as e:
            print(f"discord watch: {e}", file=sys.stderr)
            return 1
        print("\n".join(lines))
        return 0
    print("usage: tmux-ctl discord watch --once|install|uninstall|status", file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
