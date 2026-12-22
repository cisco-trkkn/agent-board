"""K2 effectiveness measure (spec 2026-12-20-k2-effectiveness-measure-design): the user's attention per spec (B), the
quality veto (C) and cost per difficulty point (A). Pure functions over plain data; metrics.py reads the files and calls these."""
import itertools
import json
import math
import random
import re
import sqlite3
import statistics
from collections import Counter
from datetime import datetime
from pathlib import Path

WEIGHTS = {"mechanical": 1, "standard": 3, "frontier": 8}
NEW_W, MOD_W = 2, 1
KINDS = ("answer", "nudge", "rescue", "drop", "message")
USER_KINDS = ("message", "signal", "done", "drop", "pause", "resume", "stop")
INJECTED = ("<system-reminder", "<command-name>", "<command-message>", "<local-command", "<task-notification",
            "<teammate-message", "<user-prompt-submit-hook", "<bash-", "Caveat:", "[Request interrupted",
            "Another Claude session", "[Engine]", "[Watch]", "[Scout]", "[Desk]", "This session is being continued")
# Prompts the software sends as typed user text: the handoff relay boot prompt, the handoff checkpoint, the test probe.
SOFTWARE_SENT = re.compile(r"Read \S*handoffs/\S+ and continue from where the previous session left off\."
                           r"|Handoff checkpoint\. |Reply with the single word ok\.\s*$")
MATCH_S = 600   # a desk message row and its transcript turn sit within this many seconds of each other
CHANNEL_BODY = re.compile(r"^\s*<channel\b[^>]*>(.*)</channel>\s*$", re.S)
EXACT_MAX, SAMPLES = 200000, 20000
HEAD = re.compile(r"^- (Create|Modify):\s*`([^`]+)`", re.M)


def _epoch(s):
    try:
        return datetime.fromisoformat((s or "").replace("Z", "+00:00")).timestamp()
    except ValueError:
        return 0.0


# ---- A: difficulty ----------------------------------------------------------------------------------------------

def difficulty(tiers, plan_text, declared):
    """{"files_new", "files_modified", "difficulty"}: sum(weight[tier] * tasks) + 2 * new + modified. New and modified
    come from the plan's `- Create:` / `- Modify:` heads (docs/superpowers/ paths and `:12-30` line suffixes dropped);
    a plan with neither head counts every declared file as modified."""
    new, mod = set(), set()
    for kind, p in HEAD.findall(plan_text or ""):
        p = re.sub(r":\d[\d,\-]*$", "", p)
        if not p.startswith("docs/superpowers/"):
            (new if kind == "Create" else mod).add(p)
    if not new and not mod:
        mod = set(declared or [])
    mod -= new
    total = sum(WEIGHTS.get(t, WEIGHTS["standard"]) * n for t, n in (tiers or {}).items()) + NEW_W * len(new) + MOD_W * len(mod)
    return {"files_new": len(new), "files_modified": len(mod), "difficulty": total}


# ---- B: the user's turns (group 1) -------------------------------------------------------------------------------

def user_turn_text(d):
    """The text of a transcript line when it is a turn the user typed or a Discord message relayed to the lead, else None.
    A Discord relay is isMeta with origin.kind "channel"; every other isMeta line is software, as are the INJECTED prefixes
    and compact summaries."""
    if not isinstance(d, dict) or d.get("type") != "user" or d.get("isSidechain") or d.get("agentName") or d.get("isCompactSummary"):
        return None
    c = (d.get("message") or {}).get("content")
    if isinstance(c, list):
        if any(isinstance(b, dict) and b.get("type") == "tool_result" for b in c):
            return None
        c = "".join(b.get("text", "") for b in c if isinstance(b, dict) and b.get("type") == "text")
    if not isinstance(c, str) or not c.strip():
        return None
    s = c.lstrip()
    if d.get("isMeta") and (d.get("origin") or {}).get("kind") != "channel" and not s.startswith("<channel "):
        return None
    if s.startswith(INJECTED) or SOFTWARE_SENT.match(s):
        return None
    return c


def read_turns(dirs, since=0.0):
    """[(epoch, text)] of every user turn in the lead transcripts under `dirs` (subagents/ left out); a file last written
    before `since` cannot hold a later turn and is not read."""
    out = []
    for d in dirs:
        for f in Path(d).rglob("*.jsonl"):
            if "subagents" in f.parts:
                continue
            try:
                if f.stat().st_mtime < since:
                    continue
                text = f.read_text()
            except OSError:
                continue
            for raw in text.splitlines():
                if '"type":"user"' not in raw:
                    continue
                try:
                    d = json.loads(raw)
                except ValueError:
                    continue
                t = user_turn_text(d)
                if t is not None:
                    out.append((_epoch(d.get("timestamp")), t))
    return sorted(out)


def oldest_ts(dirs):
    """Epoch of the earliest timestamp (first stamped line of each file) in the transcripts under `dirs`; None when none."""
    best = None
    for d in dirs:
        for f in Path(d).rglob("*.jsonl"):
            if "subagents" in f.parts:
                continue
            try:
                with open(f) as fh:
                    for raw in fh:
                        try:
                            ts = json.loads(raw).get("timestamp")
                        except ValueError:
                            continue
                        if ts:
                            e = _epoch(ts)
                            best = e if best is None else min(best, e)
                            break
            except OSError:
                continue
    return best


def turn_matches(text, payload):
    """True when a transcript turn is the desk message `payload` (a `message` inbox row): with a Discord message id, the
    turn carries that id as its message_id attribute; without one, the turn's text (its channel body, if wrapped) equals
    the row's text exactly. A substring never matches."""
    mid = str(payload.get("message_id") or "")
    if mid:
        return f'message_id="{mid}"' in text
    body = (payload.get("text") or "").strip()
    m = CHANNEL_BODY.match(text)
    return bool(body) and (m.group(1) if m else text).strip() == body


# ---- B: the engine's rows (group 2) ------------------------------------------------------------------------------

def read_inbox(db_path):
    """[{"spec","source","kind","payload","at"}] of every inbox row, read-only; [] when there is no database."""
    p = Path(db_path)
    if not p.exists():
        return []
    conn = sqlite3.connect(f"file:{p}?mode=ro", uri=True)
    try:
        rows = conn.execute("select spec, source, kind, payload, received_at from inbox").fetchall()
        return [{"spec": s, "source": so, "kind": k, "payload": _payload(pl), "at": at} for s, so, k, pl, at in rows]
    finally:
        conn.close()


def read_specs(db_path):
    """The spec ids the engine database knows (a spec the engine ran has engine-side rows); set() without a database."""
    p = Path(db_path)
    if not p.exists():
        return set()
    conn = sqlite3.connect(f"file:{p}?mode=ro", uri=True)
    try:
        return {s for (s,) in conn.execute("select id from specs")}
    finally:
        conn.close()


def read_waits(db_path):
    """{spec: seconds a job of the spec waited on the user} from jobs.needs_you_total."""
    p = Path(db_path)
    if not p.exists():
        return {}
    conn = sqlite3.connect(f"file:{p}?mode=ro", uri=True)
    try:
        return {s: t or 0 for s, t in conn.execute("select spec, sum(needs_you_total) from jobs group by spec")}
    finally:
        conn.close()


def _payload(text):
    try:
        v = json.loads(text) if text else {}
    except ValueError:
        return {}
    return v if isinstance(v, dict) else {}


def classify(row):
    """The typed kind of a counted inbox row (one of KINDS), None when the row is not a user action. An `approval` row is
    the engine's hold request (engine/lib/engine/hold.js), not the user's answer: the answering tap or signal is its own row."""
    s, k, pl = row["source"], row["kind"], row.get("payload") or {}
    if s == "button":
        return "answer"
    if s != "user" or k not in USER_KINDS:
        return None
    if k == "signal":
        return None if pl.get("note") == "from Discord" else ("answer" if "answer" in pl else "nudge")
    return {"message": "message", "done": "rescue", "drop": "drop"}.get(k, "nudge")


def window_owner(ts, windows):
    """The spec whose window holds `ts` (the one that started latest when several do), else None."""
    hit = [(lo, s) for s, (lo, hi) in windows.items() if lo <= ts <= hi]
    return max(hit)[1] if hit else None


def score_attention(windows, turns, rows, waits=None, engine=True):
    """({spec: interventions}, overhead). windows {spec: (lo, hi)}; turns from read_turns; rows from read_inbox.
    A row goes to its own spec when that spec has a window, else to the window holding its time, else to the overhead.
    A turn matching a `message` row (same id, or same text, within MATCH_S) is the same action and is dropped, once per row. interventions = {"user_turns", KINDS..., "total",
    "user_wait_s"}; on the baseline (engine False) only user_turns and total."""
    per = {s: {"user_turns": 0, **{k: 0 for k in KINDS}} for s in windows}
    over = {"user_turns": 0, **{k: 0 for k in KINDS}}
    msgs = []
    if engine:
        for r in rows:
            kind = classify(r)
            if kind is None:
                continue
            spec = r["spec"] if r["spec"] in windows else window_owner(r["at"], windows)
            (per[spec] if spec else over)[kind] += 1
            if kind == "message":
                msgs.append((r["at"], r["payload"]))
    for ts, text in turns:
        hit = next((i for i, (at, p) in enumerate(msgs) if abs(ts - at) <= MATCH_S and turn_matches(text, p)), None)
        if hit is not None:   # one-to-one: each desk message row absorbs at most one turn
            msgs.pop(hit)
            continue
        spec = window_owner(ts, windows)
        (per[spec] if spec else over)["user_turns"] += 1
    for s, d in per.items():
        d["total"] = d["user_turns"] + sum(d[k] for k in KINDS)
        if engine:
            d["user_wait_s"] = int((waits or {}).get(s, 0))
        else:
            for k in KINDS:
                del d[k]
    return per, over


# ---- statistics --------------------------------------------------------------------------------------------------

def addone_ratio(ch, base):
    """(mean(ch) + 1) / (mean(base) + 1)."""
    return (statistics.fmean(ch) + 1) / (statistics.fmean(base) + 1)


def mean_diff_p(ch, base):
    """One-sided permutation test, statistic mean(ch) - mean(base); p = share of splits with a statistic <= observed
    (lower is better). Exact when comb(n+m, m) <= 200000, else 20,000 splits from random.Random(0). -> (p, mode)."""
    vals = list(ch) + list(base)
    m, n, total = len(ch), len(base), sum(vals)
    obs = sum(vals[:m]) / m - sum(vals[m:]) / n

    def stat(idx):
        s = sum(vals[i] for i in idx)
        return s / m - (total - s) / n
    if math.comb(m + n, m) <= EXACT_MAX:
        splits = list(itertools.combinations(range(m + n), m))
        return sum(stat(i) <= obs + 1e-12 for i in splits) / len(splits), "exact"
    rng = random.Random(0)
    return sum(stat(rng.sample(range(m + n), m)) <= obs + 1e-12 for _ in range(SAMPLES)) / SAMPLES, "sampled"


# ---- C: the quality veto -----------------------------------------------------------------------------------------

CATEGORIES = (("failed specs", lambda r: r.get("outcome") == "failed"),
              ("post-merge fixes", lambda r: (r.get("post_fixes") or 0) > 0 if r.get("post_fixes") is not None else None),
              ("fix waves", lambda r: bool(r.get("fix_wave"))))


def veto(chal, base):
    """(holds, lines): per category the share of scored specs with one or more events; it vetoes when the challenger's
    share is above 1.5x the baseline's and at least 2 challenger specs are hit. A spec a category cannot score
    (post_fixes null) is left out of that category and counted in its line."""
    holds, lines = False, []
    for name, pred in CATEGORIES:
        def share(rs):
            scored = [pred(r) for r in rs if pred(r) is not None]
            return sum(scored), len(scored), len(rs) - len(scored)
        hc, nc, uc = share(chal)
        hb, nb, ub = share(base)
        sc, sb = (hc / nc if nc else 0.0), (hb / nb if nb else 0.0)
        over = hc >= 2 and sc > 1.5 * sb
        holds = holds or over
        lines.append(f"{name}: challenger {hc}/{nc} ({sc:.2f}), baseline {hb}/{nb} ({sb:.2f}), limit 1.5x and 2 hit "
                     f"{'over' if over else 'ok'}" + (f"; unscored {uc} challenger, {ub} baseline" if uc or ub else ""))
    return holds, lines


# ---- the verdict -------------------------------------------------------------------------------------------------

def verdict(n, inc_n, inc_batches, idx_b, p_b, idx_a, vetoed):
    """The first rule that applies (spec section "The new gate rule"): n challenger specs, inc_n of them in the index."""
    if n < 4:
        return "too early"
    if n >= 8 and ((idx_b is not None and idx_b > 1.0) or vetoed):
        return "kill or adjust"
    if (inc_n >= 8 and inc_batches >= 2 and idx_b is not None and idx_b <= 1.0 and p_b is not None and p_b < 0.10
            and idx_a is not None and idx_a <= 1.5 and not vetoed):
        return "replace"
    return "weak evidence" if n >= 16 else "continue"


# ---- C: fix commits after the merge, and CI rounds ---------------------------------------------------------------

FIX = re.compile(r"^fix(\([^)]*\))?!?:")
HOT_MIN, FIX_DAYS = 5, 7


def hot_files(runs):
    """Files in the touched_list of HOT_MIN or more of the measured runs."""
    c = Counter(f for r in runs for f in set(r.get("touched_list") or []))
    return {f for f, n in c.items() if n >= HOT_MIN}


def fixes_after(git, merge_sha, merge_ct, base="main"):
    """[(sha, subject, files)] of the non-merge `fix` commits reachable from `base` but not from the merge, committed
    within FIX_DAYS of it. `git(*args)` returns stdout."""
    out = []
    for l in git("log", f"{merge_sha}..{base}", "--no-merges", "--format=%H%x09%ct%x09%s").splitlines():
        sha, ct, subject = l.split("\t", 2)
        if int(ct) <= merge_ct + FIX_DAYS * 86400 and FIX.match(subject):
            out.append((sha, subject, git("show", "--name-only", "--format=", sha).split()))
    return out


def count_post_fixes(fixes, touched, hot, others):
    """Fix commits that count for a spec: not in `others` (shas on another measured spec's branch) and at least half
    of their files in the spec's touched list, hot files not counting toward the half."""
    t = set(touched or []) - set(hot)
    return sum(1 for sha, _, files in fixes if sha not in others and files and 2 * sum(f in t for f in files) >= len(files))


def ci_red_rounds(branch, gh):
    """Failed pull_request workflow runs of `branch`. `gh(*args)` returns the JSON text of `gh run list --json`. None
    for no branch, a gh failure, or no pull_request run (a spec merged without a PR has no CI rounds)."""
    if not branch:
        return None
    try:
        runs = json.loads(gh("run", "list", "--branch", branch, "--event", "pull_request", "--limit", "100", "--json", "conclusion"))
    except (ValueError, OSError, RuntimeError):
        return None
    return sum(1 for r in runs if r.get("conclusion") == "failure") if runs else None


# ---- compare: the engine-c2 evaluation ---------------------------------------------------------------------------

K2_METRICS = ("interventions_per_spec", "cost_per_point")


def is_k2(conf):
    return any(t.get("metric") in K2_METRICS for t in (conf or {}).get("targets") or [])


def _total(r):
    i = r.get("interventions")
    return i.get("total") if isinstance(i, dict) and isinstance(i.get("total"), (int, float)) else None


def _per_point(r):
    t, d = _total(r), r.get("difficulty")
    return t / d if t is not None and d else None


def _cost(r):
    tot, d = (r.get("tokens") or {}).get("total"), r.get("difficulty")
    return tot / d if tot and d else None


def lead_time_h(r):
    a, b = _epoch(r.get("ready_at")), _epoch(r.get("ended_at"))
    return (b - a) / 3600 if a and b and b >= a else None


def _med(vs):
    vs = [v for v in vs if v is not None]
    return statistics.median(vs) if vs else None


def escaped_defects(chal, defects):
    """Hand-written `defect` lines within 14 days of the end of a challenger spec they name (they have no baseline data)."""
    ends = {r["spec"]: _epoch(r.get("ended_at")) for r in chal if r.get("ended_at")}
    n = 0
    for d in defects:
        if d.get("spec") in ends and d.get("date"):
            n += 0 <= (_epoch(d["date"] + "T00:00:00+00:00") - ends[d["spec"]]) / 86400 <= 14
    return int(n)


def evaluate(chal, base, conf, defects=()):
    """The engine-c2 numbers from the last run line per spec of each side. chal/base: run dicts. Returns a dict
    with verdict, indexes, veto and the lines `render` prints."""
    inc_c = [r for r in chal if r.get("outcome") not in ("failed", "kept")]
    inc_b = [r for r in base if r.get("outcome") not in ("failed", "kept")]
    bc, bb = [_total(r) for r in inc_c if _total(r) is not None], [_total(r) for r in inc_b if _total(r) is not None]
    out = {"chal": chal, "base": base, "inc_c": inc_c, "inc_b": inc_b, "n": len(chal), "n_b_index": len(bb), "n_c_index": len(bc),
           "batches": len({r.get("batch") for r in inc_c}), "idx_b": None, "p_b": None, "mode": None, "idx_pp": None,
           "idx_a": None, "mean_c": None, "mean_b": None}
    if bc and bb:
        out["idx_b"], (out["p_b"], out["mode"]) = addone_ratio(bc, bb), mean_diff_p(bc, bb)
        out["mean_c"], out["mean_b"] = statistics.fmean(bc), statistics.fmean(bb)
    pc, pb = [v for v in map(_per_point, inc_c) if v is not None], [v for v in map(_per_point, inc_b) if v is not None]
    if pc and pb and statistics.fmean(pb):
        out["idx_pp"] = statistics.fmean(pc) / statistics.fmean(pb)
    cc, cb = _med([_cost(r) for r in inc_c]), _med([_cost(r) for r in inc_b])
    if cc is not None and cb:
        out["idx_a"] = cc / cb
    out["veto"], out["veto_lines"] = veto(chal, base)
    out["verdict"] = verdict(len(chal), len(bc), len({r.get("batch") for r in inc_c if _total(r) is not None}), out["idx_b"],
                             out["p_b"], out["idx_a"], out["veto"])
    scored = [r["ci_red_rounds"] for r in chal if r.get("ci_red_rounds") is not None]
    out["ci_red"], out["ci_scored"], out["escaped"] = sum(scored), len(scored), escaped_defects(chal, defects)
    out["unfixed"] = [r["spec"] for r in chal if r.get("outcome") in ("merged", "mr") and r.get("post_fixes") is None]
    out["lead_c"], out["lead_b"] = _med([lead_time_h(r) for r in inc_c]), _med([lead_time_h(r) for r in inc_b])
    return out


def render(config, d, overhead=None):
    f = lambda v, n=3: "-" if v is None else f"{v:.{n}f}"
    out = [f"compare {config} (K2: the user's attention per merged spec)", f"Verdict: {d['verdict']}", "",
           f"Challenger specs: {d['n']} over {d['batches']} batches; {d['n_c_index']} in the interventions index",
           f"Baseline specs: {len(d['base'])}; {d['n_b_index']} in the interventions index (the headline has fewer baseline "
           f"specs than the {len(d['base'])} recorded: the rest have no user_turns)"]
    t = f"Target interventions_per_spec (max 1.0): index {f(d['idx_b'])}, mean {f(d['mean_c'], 2)} vs {f(d['mean_b'], 2)}"
    if d["p_b"] is not None:
        t += f", p {d['p_b']:.4f} ({d['mode']})"
    out.append(t + f", {'met' if d['idx_b'] is not None and d['idx_b'] <= 1.0 else 'not met'}")
    out.append(f"Guardrail cost_per_point (max 1.5): index {f(d['idx_a'])}, "
               f"{'met' if d['idx_a'] is not None and d['idx_a'] <= 1.5 else 'not met'}")
    out.append(f"Printed, no target: interventions_per_point ratio of means {f(d['idx_pp'])}; lead_time_h median "
               f"{f(d['lead_c'], 1)} vs {f(d['lead_b'], 1)}")
    rec = lambda rs, k: _med([r.get(k) for r in rs])
    out.append("Recorded counts, median challenger vs baseline (all baseline specs, with or without user_turns): "
               + ", ".join(f"{k} {f(rec(d['inc_c'], k), 1)} vs {f(rec(d['inc_b'], k), 1)}" for k in ("questions", "handoffs", "rulings", "parked")))
    if overhead:
        out.append("Overhead (turns and rows outside every spec window, not counted): " + ", ".join(f"{k} {v}" for k, v in overhead.items()))
    out.append(f"Printed, not in the veto (no baseline data): red CI rounds {d['ci_red']} over {d['ci_scored']} scored challenger specs; "
               f"escaped defects {d['escaped']} (within 14 days)")
    if d["unfixed"]:
        out.append("Left out of the post-merge fix numbers (under 7 days from the merge, merge not found on main, or backfill-k2 not run since): " + ", ".join(d["unfixed"]))
    out.append("Quality veto: " + ("holds" if d["veto"] else "does not hold"))
    out += ["  " + l for l in d["veto_lines"]]
    if d["verdict"] == "weak evidence":
        b_ok = d["idx_b"] is not None and d["idx_b"] <= 1.0
        a_ok = d["idx_a"] is not None and d["idx_a"] <= 1.5
        out.append("The evidence is weak: interventions index is on the " + ("right" if b_ok else "wrong") + " side of 1.0, cost index on the "
                   + ("right" if a_ok else "wrong") + " side of 1.5." + (" B and A disagree: a matched pair (D) is the next step." if b_ok != a_ok else "")
                   + " The user decides.")
    out.append("Per spec in the interventions index (interventions, difficulty, tokens per point, lead time h):")
    for tag, rs in (("challenger", d["inc_c"]), ("baseline", d["inc_b"])):
        for r in (r for r in rs if _total(r) is not None):
            out.append(f"- {tag} {r['spec']}: {_total(r) if _total(r) is not None else '-'}, {r.get('difficulty') or '-'}, "
                       f"{f(_cost(r), 0)}, {f(lead_time_h(r), 1)}")
    return "\n".join(out)
