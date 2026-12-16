"""watch: the night watch. Acts on the notifier's events for projects in queue mode: one nudge to the lead per stall,
the awake fix, one re-alert after REALERT_S, a heartbeat on every overview. Spec docs/superpowers/specs/2026-11-23-night-watch-design.md.
The stall watch (spec 2026-11-26-stall-watch-design.md): a Claude pane whose live spinner's token count stays flat is
alerted, then interrupted with one Escape; a queue where nothing moves for an hour is posted. While the lead's pane shows a
usage-limit line (D9) the watch holds every nudge, typed line and Escape of that project.

Deterministic, no LLM, no thread of its own: server.py calls Watch.observe(ov, events) after Notifier.observe on each
overview. Clock, tmux-ctl runner, nudge and alert sinks are injected. State: <state_dir>/watch.json (open stalls),
<state_dir>/watch/heartbeat ({"at", "queue"}). Never raises from observe: a failing piece is logged to stderr.
"""
import datetime
import json
import os
import re
import signal
import sys
import time
from pathlib import Path
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

sys.path.insert(0, str(Path(__file__).resolve().parent))  # python3 -I does not add the script dir
import notify, tc_env  # noqa: E402

STALL_KINDS = ("teammate_gone", "teammate_silent", "lead_idle", "awake_dropped")   # alert + nudge + re-alert
WATCH_KINDS = STALL_KINDS + ("weekly_pace",)                                       # weekly_pace: alert only
REALERT_S = 900
AWAKE_ARGV = ("awake", "on", "--queue", "--lid")
# Run watch (spec 2026-11-24-run-watch-design.md §b): a run in a `✦` pane past its cap is alerted once; with no progress
# (CPU time not risen and the same PID set) on FLAT_KILL overviews in a row spanning at least FLAT_KILL_S seconds it is
# killed by PID (TERM, KILL after KILL_GRACE_S if alive).
CAPS_FILE = Path(__file__).resolve().parent.parent / "docs" / "superpowers" / "run-caps.json"
DEFAULT_CAPS = {"default_s": 900, "caps": [
    {"match": "node --test", "cap_s": 360}, {"match": "npm test", "cap_s": 360},
    {"match": "unittest discover -s board/tests", "cap_s": 1080},
    {"match": "tools/tests/all.zsh", "cap_s": 1620}, {"match": "tools/tests/run-all.zsh", "cap_s": 1620}]}
STALL_DEFAULTS = {"warn_s": 900, "interrupt_s": 1800, "esc_grace_s": 600, "standstill_s": 3600}   # run-caps.json "stall"
HOLD_CAP_S = 3600     # a usage-limit hold whose reset time does not parse lasts at most this, then is re-taken (D9)
STALL_KEEP_S = 3600   # an interrupted pane's entry never outlives this after its Esc, unless it is still flat (no response)
FLAT_KILL = 2
FLAT_KILL_S = 120
KILL_GRACE_S = 10
KILLED_KEEP_S = 3600   # a killed entry never outlives this, settled or not
_caps_logged = set()


def load_caps(path=None):
    """{"default_s", "caps": [{"match", "cap_s"}]} from `path`, else $TC_RUN_CAPS, else docs/superpowers/run-caps.json.
    A missing or unparsable file gives DEFAULT_CAPS and one log line (once per file and error kind)."""
    p = Path(path or os.environ.get("TC_RUN_CAPS") or CAPS_FILE)
    try:
        d = json.loads(p.read_text())
        caps = [{"match": str(c["match"]), "cap_s": int(c["cap_s"])} for c in d.get("caps") or []]
        return {"default_s": int(d.get("default_s", DEFAULT_CAPS["default_s"])), "caps": caps}
    except (OSError, ValueError, TypeError, KeyError, AttributeError) as e:
        k = (str(p), type(e).__name__)
        if k not in _caps_logged:
            _caps_logged.add(k)
            print(f"watch: run caps {p}: {type(e).__name__}: {e}; using the defaults", file=sys.stderr, flush=True)
        return DEFAULT_CAPS


def load_stall(path=None):
    """The stall thresholds {warn_s, interrupt_s, esc_grace_s, standstill_s}: the run-caps file's "stall" key (same lookup
    as load_caps), each missing or unreadable value from STALL_DEFAULTS."""
    p = Path(path or os.environ.get("TC_RUN_CAPS") or CAPS_FILE)
    try:
        d = json.loads(p.read_text()).get("stall") or {}
        return {k: int(d.get(k, v)) for k, v in STALL_DEFAULTS.items()}
    except (OSError, ValueError, TypeError, AttributeError) as e:
        k = (str(p), "stall", type(e).__name__)
        if k not in _caps_logged:
            _caps_logged.add(k)
            print(f"watch: stall thresholds {p}: {type(e).__name__}: {e}; using the defaults", file=sys.stderr, flush=True)
        return dict(STALL_DEFAULTS)


_MONTHS = ("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec")
RESET_RE = re.compile(r"^(?:(?P<mon>[A-Za-z]{3})[a-z]*\.?\s+(?P<day>\d{1,2})\s+at\s+)?(?P<h>\d{1,2})(?::(?P<mi>\d{2}))?\s*(?P<ap>am|pm)"
                      r"\s*(?:\((?P<zone>[^)]+)\))?\s*$", re.I)


def reset_at(when, since):
    """The epoch of a usage-limit reset time as the line draws it (`Nov 28 at 1pm (America/New_York)`, `1pm (UTC)`,
    `Nov 28 at 1:30pm`; zone default the local zone) relative to `since`: a date with no year is this year, or next year
    when it lies more than a day before `since`; a time-only form is today, or tomorrow when it lies more than 12 h before
    `since`. A time already past (a stale line) is returned as is. None when it does not parse."""
    m = RESET_RE.match(str(when or "").strip())
    if not m:
        return None
    tz = None
    if m.group("zone"):
        try:
            tz = ZoneInfo(m.group("zone").strip())
        except (ZoneInfoNotFoundError, ValueError):
            return None
    base = datetime.datetime.fromtimestamp(since, tz) if tz else datetime.datetime.fromtimestamp(since).astimezone()
    hour = int(m.group("h")) % 12 + (12 if m.group("ap").lower() == "pm" else 0)
    try:
        dt = base.replace(hour=hour, minute=int(m.group("mi") or 0), second=0, microsecond=0)
        if m.group("mon"):
            mon = m.group("mon").lower()
            if mon not in _MONTHS:
                return None
            dt = dt.replace(month=_MONTHS.index(mon) + 1, day=int(m.group("day")))
            if dt < base - datetime.timedelta(days=1):
                dt = dt.replace(year=dt.year + 1)
        elif base - dt > datetime.timedelta(hours=12):
            dt += datetime.timedelta(days=1)   # `1am` seen at 11pm is tomorrow; `1pm` seen at 3pm is a stale line
    except ValueError:
        return None
    return dt.timestamp()


def cap_for(cmd, caps):
    """The cap of the first line that any cap's `match` is a substring of (within one line, the first such cap), else
    default_s. `cmd` is one command line or a list, outermost first: the run's collapsed chain, the run, its subtree.
    The line nearest the top decides, so a full all.zsh keeps its cap while its `node --test` job runs below it."""
    cmds = [cmd] if isinstance(cmd, str) else [str(x) for x in cmd]
    return next((c["cap_s"] for x in cmds for c in caps["caps"] if c["match"] in x), caps["default_s"])


def iso(ts):
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(ts))


def _key(project, kind, key):
    return f"{project}\t{kind}\t{key}"


def _write_json(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False, sort_keys=True))
    os.replace(tmp, path)


def _lead_ready(rec):
    """The lead's own pane (window `claude`) is at its prompt. Not lead.status: that reads `working` while a teammate works."""
    return any(a.get("window") == "claude" and a.get("state") == "ready" for a in rec.get("agents") or [])


def _owned(rec, owner):
    return next((o for o in rec.get("owned") or [] if o.get("owner") == owner), {})


def nudge_line(kind, key, rec, stall):
    if kind == "teammate_gone":
        return f"[Watch] teammate {key} window is gone (task #{_owned(rec, key).get('task', '?')} in progress): respawn it."
    if kind == "teammate_silent":
        o = _owned(rec, key)
        return (f"[Watch] teammate {key} has been idle {(o.get('ready_s') or 0) // 60} min with task #{o.get('task', '?')} in progress: "
                "check its report or nudge it.")
    if kind == "lead_idle":
        plan, lead = rec.get("plan") or {}, rec.get("lead") or {}
        k = (plan.get("total") or 0) - (plan.get("done") or 0)
        return f"[Watch] you have been idle {(lead.get('idle_s') or 0) // 60} min with {k} open tasks: continue the queue."
    if kind == "awake_dropped":
        return f"[Watch] the awake hold dropped and I restarted it: {stall.get('fix') or 'failed: not run'}."
    return None


class Watch:
    def __init__(self, now=time.time, run=None, nudge=None, alert=None, state_dir=None, tell=None, kill=os.kill, caps_file=None,
                 keys=None):
        """run(argv) -> output, raises on failure (argv starts with "awake"; the caller prefixes tmux-ctl).
        nudge(project, line) queues one line for the lead's pane. alert(event) posts one Discord line (notify.discord_sink)."""
        self.now = now
        self.run = run or (lambda argv: (_ for _ in ()).throw(RuntimeError("no runner")))
        self.nudge = nudge or (lambda project, line: None)
        self.alert = alert or (lambda ev: None)
        self._dir = state_dir
        self._queue = frozenset()   # queue-mode projects in the previous overview (awake_dropped grace)
        self.stalls = None   # read from watch.json on the first observe
        self.runs = None     # run watch entries, "<window>:<pid>" -> {...}, from the same file
        self.tell = tell or (lambda pane, line: False)   # tell(pane, line) -> True when typed into a teammate's pane
        self.kill = kill     # kill(pid, sig), os.kill's shape
        self.caps_file = caps_file
        self.keys = keys or (lambda pane, key: (_ for _ in ()).throw(RuntimeError("no key sender")))   # keys(pane, "Escape")
        self.stall = None    # stall watch entries, "<project>\tstall\t<window>\t<pane>" -> {...}, from the same file
        self.hold = None     # usage-limit holds (D9), project -> {until, since, ends_at, parsed, ended_at}, from the same file
        self.moved = {}      # queue standstill, project -> {sig, moved_at, posted_at}; memory only (a restart restarts the hour)

    @property
    def dir(self):
        """state_dir as given, else tc_env.state_dir() at call time ($TC_STATE_DIR: a test's TC_STATE set after import counts)."""
        return Path(self._dir) if self._dir else tc_env.state_dir()

    @property
    def file(self):
        return self.dir / "watch.json"

    @property
    def heartbeat(self):
        return self.dir / "watch" / "heartbeat"

    def _load(self, part="stalls"):
        try:
            d = json.loads(self.file.read_text())
            return {k: v for k, v in (d.get(part) or {}).items() if isinstance(v, dict)}
        except (OSError, ValueError, AttributeError):
            return {}

    @property
    def kills_file(self):
        return self.dir / "watch" / "kills.jsonl"

    def _save(self):
        try:
            _write_json(self.file, {"stalls": self.stalls, "runs": self.runs or {}, "stall": self.stall or {}, "hold": self.hold or {}})
        except OSError as e:
            print(f"watch: save failed: {e}", file=sys.stderr, flush=True)

    def _alert(self, project, text, kind="watch", key=""):
        try:
            self.alert({"project": project, "kind": kind, "key": key, "title": project, "text": text, "ts": self.now()})
        except Exception as e:   # noqa: BLE001
            print(f"watch: alert failed: {type(e).__name__}: {e}", file=sys.stderr, flush=True)

    def observe(self, ov, events):
        """Act on one overview and the notifier's events for it. Returns the actions taken, for tests:
        [("nudge"|"fix"|"alert"|"realert", project, kind, key, text)]."""
        now = self.now()
        if self.stalls is None:
            self.stalls = self._load()
            # a project with a persisted stall was in queue mode before the restart: keep awake_dropped's grace
            self._queue = frozenset(k.split("\t")[0] for k in self.stalls)
        if self.runs is None:
            self.runs = self._load("runs")
        if self.stall is None:
            self.stall = self._load("stall")
        if self.hold is None:
            self.hold = self._load("hold")
        recs = {p["project"]: p for p in ov.get("projects") or [] if p.get("queue")}
        try:
            _write_json(self.heartbeat, {"at": iso(now), "queue": sorted(recs)})
        except OSError as e:
            print(f"watch: heartbeat failed: {e}", file=sys.stderr, flush=True)
        acts, changed = [], False
        try:
            changed = self._limits(ov, recs, now, acts)
        except Exception as e:   # noqa: BLE001 - observe never raises
            print(f"watch: limit hold failed: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
        cur = {_key(c["project"], c["kind"], c["key"]): c for c in notify.conditions(ov, self._queue)
               if c["project"] in recs and c["kind"] in WATCH_KINDS}
        self._queue = frozenset(recs)
        # The watch latches on the record fields, not on the notifier's events (its RATE_S would swallow a second stall).
        for k, c in cur.items():
            if k in self.stalls or c["kind"] not in STALL_KINDS:
                continue
            self.stalls[k] = {"first_at": now, "nudged_at": None, "fixed_at": None, "realerted_at": None}
            changed = True
            if c["kind"] == "lead_idle":   # the notifier's lead_idle is card-only (routine tier): post it in queue mode
                self._alert(c["project"], c["text"])
                acts.append(("alert", c["project"], c["kind"], c["key"], c["text"]))
        for k in [k for k in self.stalls if k not in cur]:
            del self.stalls[k]
            changed = True
        for k, st in self.stalls.items():
            c = cur[k]
            project, kind, key, rec = c["project"], c["kind"], c["key"], recs[c["project"]]
            if kind == "awake_dropped" and st.get("fixed_at") is None:
                try:
                    self.run(list(AWAKE_ARGV))
                    st["fix"] = "ok"
                except Exception as e:   # noqa: BLE001
                    first = (str(e).strip().splitlines() or [type(e).__name__])[0]
                    st["fix"] = f"failed: {first[:200]}"
                st["fixed_at"] = now
                changed = True
                text = f"awake hold restarted: {st['fix']}"
                self._alert(project, text)
                acts.append(("fix", project, kind, key, text))
            if kind in STALL_KINDS and st.get("nudged_at") is None and _lead_ready(rec) and self._may_nudge(project):
                line = nudge_line(kind, key, rec, st)
                try:
                    self.nudge(project, line)
                    st["nudged_at"] = now
                    changed = True
                    acts.append(("nudge", project, kind, key, line))
                except Exception as e:   # noqa: BLE001 - try again on the next overview
                    print(f"watch: nudge failed: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
            if kind in STALL_KINDS and st.get("realerted_at") is None and now - st["first_at"] >= REALERT_S:
                text = f"{c['text']} — lead did not react (15 min)"
                self._alert(project, text)
                st["realerted_at"] = now
                changed = True
                acts.append(("realert", project, kind, key, text))
        if self._watch_runs(recs, now, acts):
            changed = True
        try:
            if self._watch_stalls(ov, recs, now, acts):
                changed = True
        except Exception as e:   # noqa: BLE001 - observe never raises; the rest of the watch has run
            print(f"watch: stall watch failed: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
            changed = True
        if changed:
            self._save()
        return acts

    def _watch_runs(self, recs, now, acts):
        """Overdue runs in queue-mode `✦` panes (run watch spec §b); True when self.runs changed."""
        changed, seen, caps = False, set(), None
        for project, rec in recs.items():
            for r in rec.get("runs") or []:
                if r.get("nokill"):
                    continue   # a bg run nobody owns (lead-typed or unknown): shown on the board, never alerted or killed
                k = f"{r['window']}:{r['pid']}"
                seen.add(k)
                st = self.runs.get(k)
                if st is not None and (st.get("cmd") != notify.flat_cmd(r["cmd"], 200)
                                       or r["elapsed_s"] < now - st["first_at"] - 2):   # 2 s: ps rounding
                    del self.runs[k]   # the PID was reused (another command, or a process younger than the entry): a fresh run
                    st = None
                    changed = True
                if st is None:
                    caps = caps or load_caps(self.caps_file)
                    cap = cap_for([*(r.get("chain") or []), r["cmd"], *(r.get("pcmds") or [])], caps)
                    if r["elapsed_s"] <= cap:
                        continue
                    st = self.runs[k] = {"project": project, "first_at": now, "cpu": r["cpu_s"], "flat_count": 0, "flat_since": None,
                                         "pidset": sorted(r["pids"]),
                                         "killed_at": None, "cap_s": cap, "cmd": notify.flat_cmd(r["cmd"], 200)}
                    changed = True
                    text = notify.run_overdue_text(r["window"].removeprefix("✦ "), r["cmd"], r["elapsed_s"], cap)
                    self._alert(project, text, kind="run_overdue", key=k)
                    acts.append(("alert", project, "run_overdue", k, text))
                    continue
                if st.get("killed_at") is not None:
                    continue
                if r["cpu_s"] > st["cpu"] or sorted(r["pids"]) != st.get("pidset"):
                    # moving: CPU rose, or the subtree's PIDs changed (a worker exited, so its CPU left the sum)
                    st.update(cpu=r["cpu_s"], flat_count=0, flat_since=None, pidset=sorted(r["pids"]))
                else:
                    if st.get("flat_since") is None:
                        st["flat_since"] = now   # also an entry persisted before flat_since existed
                    st["flat_count"] += 1
                changed = True
                if st["flat_count"] >= FLAT_KILL and now - st["flat_since"] >= FLAT_KILL_S:
                    self._kill(project, k, r, st, now, acts)
        for k in list(self.runs):
            st = self.runs[k]
            rec = recs.get(st.get("project"))
            if rec is None or (k not in seen and st.get("killed_at") is None):
                del self.runs[k]   # queue mode off, or the PID was gone before the kill: the stall clears
                changed = True
            elif st.get("killed_at") is not None:
                changed |= self._after_kill(rec, k, st, now, acts)
                settled = st.get("escalated") and st.get("told") and st.get("nudged_at") is not None
                old = now - max(st["killed_at"], st.get("held_at") or 0) > KILLED_KEEP_S   # held_at: the end of a hold (D9)
                if (k not in seen and settled) or (old and self._may_nudge(st["project"])):
                    del self.runs[k]
                    changed = True
        return changed

    def _kill(self, project, k, r, st, now, acts):
        try:
            self.kill(r["pid"], signal.SIGTERM)
        except ProcessLookupError:
            del self.runs[k]   # gone before the kill: the stall clears
            return
        except OSError as e:   # incl. PermissionError: not ours to kill, and no retry on every overview
            print(f"watch: kill {r['pid']} failed: {e}; dropped", file=sys.stderr, flush=True)
            if isinstance(e, PermissionError):
                del self.runs[k]
            return
        for q in r["pids"][1:]:
            try:
                self.kill(q, signal.SIGTERM)
            except OSError:
                pass
        n = r["elapsed_s"] // 60
        st.update(killed_at=now, pids=list(r["pids"]), pcmds={str(q): c for q, c in zip(r["pids"], r.get("pcmds") or [])}, escalated=False, told=None, nudged_at=None, min=n, window=r["window"],
                  pane=r.get("pane"), bg=bool(r.get("bg")))
        line = {"at": iso(now), "project": project, "window": r["window"], "pid": r["pid"], "cmd": st["cmd"],
                "elapsed_s": r["elapsed_s"], "cap_s": st["cap_s"]}
        try:
            self.kills_file.parent.mkdir(parents=True, exist_ok=True)
            with open(self.kills_file, "a") as f:
                f.write(json.dumps(line, ensure_ascii=False) + "\n")
        except OSError as e:
            print(f"watch: kills.jsonl failed: {e}", file=sys.stderr, flush=True)
        acts.append(("kill", project, "run_overdue", k, st["cmd"]))

    def _after_kill(self, rec, k, st, now, acts):
        """The teammate line, the lead nudge and the KILL escalation of one killed run, each once; True when st changed."""
        changed, project = False, rec["project"]
        cmd80, n, window = notify.flat_cmd(st["cmd"], 80), st.get("min", 0), st.get("window") or k.rsplit(":", 1)[0]
        if not self._may_nudge(project):
            pass   # D9: the teammate line and the lead nudge wait for the usage limit to end
        elif st.get("told") is None:
            # the run's own pane; a bg run's notice goes to its agent's pane (the window's claude pane)
            pane = None if st.get("bg") else st.get("pane")
            mate = next((a for a in rec.get("agents") or [] if (a.get("pane") == pane if pane else a.get("window") == window)), None)
            if mate is None:
                st["told"] = "no pane"   # the window has no claude pane any more: nobody to tell
                changed = True
            elif mate.get("state") in ("ready", "working"):   # at its prompt, or busy waiting on the killed command
                line = f"[Watch] killed {cmd80} after {n} min, no progress: report to the lead"
                try:
                    if self.tell(mate["pane"], line):
                        st["told"] = "typed"
                        changed = True
                        acts.append(("tell", project, "run_overdue", k, line))
                except Exception as e:   # noqa: BLE001 - try again on the next overview
                    print(f"watch: tell failed: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
        if st.get("nudged_at") is None and _lead_ready(rec) and self._may_nudge(project):
            line = f"[Watch] killed {window.removeprefix('✦ ')}'s {cmd80} after {n} min, no progress: read its report."
            try:
                self.nudge(project, line)
                st["nudged_at"] = now
                changed = True
                acts.append(("nudge", project, "run_overdue", k, line))
            except Exception as e:   # noqa: BLE001
                print(f"watch: nudge failed: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
        if not st.get("escalated") and now - st["killed_at"] >= KILL_GRACE_S:
            # KILL only a PID this overview's sample shows with the command line seen at TERM time (a reused PID, or an
            # entry from an earlier board run, must never get a signal); an old entry gets none at all.
            cur = {}
            if now - st["killed_at"] <= KILL_GRACE_S * 6:
                for r in rec.get("runs") or []:
                    if f"{r['window']}:{r['pid']}" == k:
                        cur = dict(zip(r["pids"], r.get("pcmds") or []))
            for q in st.get("pids") or []:
                if q not in cur or cur[q] != (st.get("pcmds") or {}).get(str(q)):
                    continue
                try:
                    self.kill(q, 0)
                    self.kill(q, signal.SIGKILL)
                    acts.append(("kill9", project, "run_overdue", k, str(q)))
                except OSError:
                    pass   # gone
            st["pids"] = []
            st["escalated"] = True
            changed = True
        return changed

    # ---------------------------------------------------------------- stall watch (spec 2026-11-26-stall-watch-design.md)

    def _watch_stalls(self, ov, recs, now, acts):
        """D1-D7 for every project (queue mode or not): each `✦` pane and the lead's `claude` pane; D5 for queue-mode
        projects. self.stall holds one stretch per pane and the lead nudges still owed after an interrupt (entries with
        `owed_at`, kept at most STALL_KEEP_S from the interrupt or the end of a usage-limit hold, and through any hold).
        A held project (D9) is not watched.
        True when self.stall changed (self.moved is memory only: its changes never write watch.json)."""
        th, changed, seen = load_stall(self.caps_file), False, set()
        for p in ov.get("projects") or []:
            project, queue = p["project"], p["project"] in recs
            if not self._may_nudge(project):
                self.moved.pop(project, None)   # D9: a flat stretch or a standstill overlapping the limit restarts when it ends
                changed |= self._report_held(p, now, acts)
                continue   # its stretches are not seen, so they are dropped below
            for a in p.get("agents") or []:
                w = a.get("window") or ""
                if w != "claude" and not w.startswith("✦ "):
                    continue
                k = _key(project, "stall", f"{w}\t{a.get('pane')}")   # per pane (D1): a split window holds two
                seen.add(k)
                changed |= self._stall_pane(p, queue, a, k, now, th, acts)
            for k, st in list(self.stall.items()):
                if "owed_at" in st and st.get("project") == project and self._stall_nudge(p, k, st, acts):
                    del self.stall[k]
                    changed = True
            if p.get("engine_quiet"):
                self.moved.pop(project, None)   # paused or stopped by the user: the hour restarts when it ends
            elif queue and p.get("progress") is not None:   # no fingerprint: unknown is never read as standing still
                self._standstill(p, now, th, acts)
        names = {p["project"] for p in ov.get("projects") or []}
        for k, st in list(self.stall.items()):
            owed = st.get("owed_at")
            if (k not in seen) if owed is None else (st.get("project") not in names
                                                     or (now - owed > STALL_KEEP_S and self._may_nudge(st.get("project")))):
                del self.stall[k]   # the pane is gone, its project closed, or an owed nudge is too old to send
                changed = True
        for project in [x for x in self.moved if x not in recs]:
            del self.moved[project]   # queue mode off
        return changed

    def _report_held(self, p, now, acts):
        """A usage-limit hold drops the project's stretches, so an interrupt nothing was said about yet is reported first:
        nothing is typed into the pane, and a teammate's lead nudge is owed until the hold ends. True when it reported."""
        project, changed = p["project"], False
        for k, st in list(self.stall.items()):
            if st.get("project") != project or st.get("esc_at") is None or st.get("reported") or st.get("gave_up_at") is not None:
                continue
            w = k.split("\t")[2]
            self._interrupted(p, k, st, w == "claude", w.removeprefix("✦ "), now, acts)
            changed = True
        return changed

    def _stall_pane(self, p, queue, a, k, now, th, acts):
        project, w = p["project"], a["window"]
        lead, name = w == "claude", ("lead" if w == "claude" else w.removeprefix("✦ "))
        st, changed = self.stall.get(k), False
        counted = bool(a.get("spinner")) and a.get("tokens") is not None   # a row cut off before its count says nothing
        # flat-capable: a live Bash child is the run watch's case (D1); a waiting pane holds a dialog the Escape would answer
        live = counted and a.get("tool_child") is False and a.get("state") not in ("waiting", "waiting-on-lead")
        if st is not None and st.get("esc_at") is not None:
            if not (counted and a.get("tokens") != st.get("tokens")):
                return self._after_esc(p, a, k, st, lead, name, live, now, th, acts)
            # the pane resumed: the interrupted stretch is over, nothing is typed into it, and a new one can start
            if not st.get("reported"):
                self._interrupted(p, k, st, lead, name, now, acts)
            del self.stall[k]
            st, changed = None, True
        if not live:
            if st is not None:
                del self.stall[k]
                changed = True
            return changed
        if st is None or st.get("tokens") != a.get("tokens"):
            self.stall[k] = {"project": project, "pane": a["pane"], "tokens": a.get("tokens"), "flat_since": now,
                             "warned_at": None, "nudge": None, "esc_at": None}
            return True
        flat_s = now - st["flat_since"]
        n, tok = int(flat_s // 60), st["tokens"]
        if st.get("warned_at") is None and flat_s >= th["warn_s"]:
            text = (f"[Watch] lead busy {n} min with no progress (↓ {tok} tokens unchanged)." if lead else
                    f"[Watch] teammate {name} busy {n} min with no progress (↓ {tok} tokens unchanged): check it.")
            self._alert(project, text, kind="stall", key=k)
            acts.append(("alert", project, "stall", k, text))
            st["warned_at"] = now
            st["nudge"] = text if (queue and not lead) else None   # D4: a hung lead never reads a nudge; D7: no nudge outside queue mode
            changed = True
        changed |= self._stall_nudge(p, k, st, acts)
        # the warning has to be old enough: after a gap in observations one pass must not both warn and interrupt
        if (queue and flat_s >= th["interrupt_s"] and st.get("warned_at") is not None
                and now - st["warned_at"] >= th["interrupt_s"] - th["warn_s"]):
            try:
                self.keys(a["pane"], "Escape")
            except Exception as e:   # noqa: BLE001 - try again on the next overview
                print(f"watch: Escape to {a['pane']} failed: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
                return changed
            st.update(esc_at=now, esc_min=n, gave_up_at=None)
            acts.append(("esc", project, "stall", k, a["pane"]))
            changed = True
        return changed

    def _stall_nudge(self, p, k, st, acts):
        """The pending lead nudge of one entry, typed through the nudge sink once the lead's pane is ready."""
        if not st.get("nudge") or not _lead_ready(p):
            return False
        try:
            self.nudge(p["project"], st["nudge"])
        except Exception as e:   # noqa: BLE001 - try again on the next overview
            print(f"watch: nudge failed: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
            return False
        acts.append(("nudge", p["project"], "stall", k, st["nudge"]))
        st["nudge"] = None
        return True

    def _after_esc(self, p, a, k, st, lead, name, live, now, th, acts):
        """D3/D4 after the Escape, until a spinner shows another token count: the typed line once the pane is ready,
        tried for esc_grace_s. A line that went in ends the stretch. When the grace runs out the watch stops typing and
        reports once: a still flat pane, and the lead in any state, "did not respond to Esc"; any other teammate pane the
        interrupt itself (Discord and the lead nudge)."""
        project, n, changed = p["project"], st.get("esc_min", 0), False
        waited = now - st["esc_at"]
        if a.get("state") == "ready" and waited <= th["esc_grace_s"]:
            line = (f"[Watch] you were interrupted after {n} min with no output: continue the queue." if lead else
                    f"[Watch] you were interrupted after {n} min with no output: re-read your brief and report to the lead.")
            try:
                typed = self.tell(a["pane"], line)
            except Exception as e:   # noqa: BLE001 - try again on the next overview
                print(f"watch: tell failed: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
                typed = False
            if typed:
                acts.append(("tell", project, "stall", k, line))
                self._interrupted(p, k, st, lead, name, now, acts, told=True)
                del self.stall[k]
                return True
        changed |= self._stall_nudge(p, k, st, acts)
        still = live and a.get("tokens") == st.get("tokens")
        if st.get("gave_up_at") is None and waited >= th["esc_grace_s"]:
            if lead or still:
                text = f"{name} did not respond to Esc"
                self._alert(project, text, kind="stall", key=k)
                acts.append(("alert", project, "stall", k, text))
            else:
                self._interrupted(p, k, st, lead, name, now, acts)
            st["gave_up_at"] = now
            changed = True
        if not still and waited > STALL_KEEP_S:
            del self.stall[k]   # the pane moved on long ago: the next flat stretch starts fresh
            changed = True
        return changed

    def _interrupted(self, p, k, st, lead, name, now, acts, told=False):
        """Post that the pane was interrupted (D3, D4) and owe the lead the teammate's line. The owed nudge is an entry of
        its own, so it outlives the pane's stretch; it replaces a D2 nudge not yet sent. `told`: the line was typed."""
        project, n = p["project"], st.get("esc_min", 0)
        if lead:
            text = f"[Watch] interrupted the lead after {n} min with no progress" + (": told it to continue the queue." if told else ".")
        else:
            text = f"[Watch] interrupted {name} after {n} min with no progress: read its report or replace it."
        self._alert(project, text, kind="stall", key=k)
        acts.append(("alert", project, "stall", k, text))
        st.update(nudge=None, reported=True)
        if not lead:
            self.stall[_key(project, "stall-nudge", st["pane"])] = {"project": project, "nudge": text, "owed_at": now}

    def _standstill(self, p, now, th, acts):
        """D5: post once per standstill_s while nothing in a queue-mode project changes (tasks, branch heads, the last run,
        any Claude pane's token count)."""
        project, r = p["project"], p.get("last_run") or {}
        panes = sorted([a.get("window") or "", a.get("pane") or "", a.get("tokens") or ""] for a in p.get("agents") or [])
        sig = json.dumps([p.get("progress"), [r.get("id"), r.get("exit")], panes], sort_keys=True)
        m = self.moved.get(project)
        if m is None or m.get("sig") != sig:
            self.moved[project] = {"sig": sig, "moved_at": now, "posted_at": None}
            return
        idle = now - m["moved_at"]
        if idle < th["standstill_s"] or (m.get("posted_at") is not None and now - m["posted_at"] < th["standstill_s"]):
            return
        plan, lead = p.get("plan") or {}, p.get("lead") or {}
        text = (f"nothing has moved for {int(idle // 60)} min ({(plan.get('total') or 0) - (plan.get('done') or 0)} open tasks; "
                f"lead {lead.get('status') or 'missing'})")
        self._alert(project, text, kind="standstill", key="queue")
        acts.append(("alert", project, "standstill", "queue", text))
        m["posted_at"] = now

    # ---------------------------------------------------------------- usage-limit hold (stall watch spec D9)

    def _limits(self, ov, recs, now, acts):
        """Open a hold when a project's lead pane shows a usage-limit line (one Discord post per new line, queue mode
        only). It ends at the first of: the line is gone, the reset time parsed from it (reset_at), or HOLD_CAP_S
        after it opened when the time does not parse; a capped hold is re-taken while the line is still the lowest.
        A hold ended at its reset time is not re-taken for the same line. True when self.hold changed."""
        changed, names = False, set()
        for p in ov.get("projects") or []:
            project = p["project"]
            names.add(project)
            lim = next((a.get("limit") for a in p.get("agents") or [] if a.get("window") == "claude" and a.get("limit")), None)
            h = self.hold.get(project)
            if not lim:
                if h is not None:
                    if h.get("ended_at") is None:
                        self._hold_over(project, now)
                    del self.hold[project]   # the line is gone: the hold (open or ended) is over
                    changed = True
                continue
            if h is not None and h.get("ended_at") is None:
                if now >= h["ends_at"]:
                    h["ended_at"] = now   # the reset time (or the cap) has passed with the line still on screen
                    self._hold_over(project, now)
                    changed = True
                continue
            if h is not None and h.get("until") == lim and h.get("parsed"):
                continue   # ended at its reset time: the line is stale until the lead writes again
            parsed = reset_at(lim, now)
            new = h is None or h.get("until") != lim
            self.hold[project] = {"until": lim, "since": now, "ended_at": None, "parsed": parsed is not None,
                                  "ends_at": parsed if parsed is not None else now + HOLD_CAP_S}
            changed = True
            if new and project in recs:
                text = f"usage limit until {lim}; the watch holds its nudges"
                self._alert(project, text, kind="limit_hold", key="lead")
                acts.append(("alert", project, "limit_hold", "lead", text))
        for project in [x for x in self.hold if x not in names]:
            del self.hold[project]
            changed = True
        return changed

    def _hold_over(self, project, now):
        """What waited for the hold, a killed run's lines and an owed lead nudge, gets its full hour to go out from now,
        also when the board slept through the end of the hold."""
        for st in self.runs.values():
            if st.get("project") == project and st.get("killed_at") is not None:
                st["held_at"] = now
        for st in self.stall.values():
            if st.get("project") == project and "owed_at" in st:
                st["owed_at"] = now

    def _may_nudge(self, project):
        """False while the project's usage-limit hold is open. Once it ends every held nudge goes at once: the first
        one is what wakes a lead that was blocked by the limit."""
        h = (self.hold or {}).get(project)
        return h is None or h.get("ended_at") is not None
