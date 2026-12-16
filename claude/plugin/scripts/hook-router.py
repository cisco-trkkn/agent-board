#!/usr/bin/env python3
"""One router per hook event (spec docs/superpowers/specs/2026-12-15-s4-c-fewer-hooks-design.md).

Usage: hook-router.py <Event> sync|async   (one hooks.json registration per event and kind)
Reads the hook JSON on stdin once and runs every row of hook-routes.tsv (next to this file; AB_HOOK_ROUTES names
another table, whose scripts sit next to it) whose event and kind match and whose matcher matches tool_name ("*"
matches everything; otherwise the regex must match the whole tool_name). Each script runs as `<script> --scoped` with
the same stdin bytes and environment, in its own process group, under its own timeout. The matching scripts start
together, as Claude Code starts the hooks of one event today; their results are combined in table order.
Combining (sync only; async discards output):
- exit 2, any event: the first one in table order wins: its stderr is copied to stderr and the router exits 2; every
  other row's output is dropped.
- PreToolUse: the first output in table order whose hookSpecificOutput.permissionDecision is "deny" is printed as is
  and every other row's output is dropped. Otherwise the first "ask", else the first "allow", is kept with its
  permissionDecisionReason (Claude Code's own precedence: deny > ask > allow).
- "decision": "block" (Stop, PostToolUse): one block whose reason joins every blocking reason with a blank line, in
  table order.
- additionalContext: joined with a blank line in table order; systemMessage: joined with a newline.
- plain (non-JSON) stdout: additionalContext on SessionStart and UserPromptSubmit, else logged and dropped.
A timeout, a crash (exit other than 0 or 2), a script that cannot start or a malformed row is logged to
AB_HOOK_ROUTER_LOG (default ~/.local/state/agent-board/hook-router.log) and skipped. The router fails open: an error
of its own exits 0 with nothing printed.
"""
import json
import os
import re
import signal
import subprocess
import sys
import threading
import time

HERE = os.path.dirname(os.path.realpath(__file__))
PLAIN_IS_CONTEXT = ("SessionStart", "UserPromptSubmit")


def log(event, script, what):
    try:
        p = os.environ.get("AB_HOOK_ROUTER_LOG") or os.path.expanduser("~/.local/state/agent-board/hook-router.log")
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "a") as f:
            f.write("%s %s %s %s\n" % (time.strftime("%Y-%m-%dT%H:%M:%S"), event, script, " ".join(str(what).split())[:300]))
    except Exception:
        pass


def rows(table, event, kind):
    """[(script, matcher, timeout)] of the rows for this event and kind, in file order."""
    out = []
    with open(table) as f:
        for n, line in enumerate(f, 1):
            if not line.strip() or line.lstrip().startswith("#"):
                continue
            parts = line.split()
            try:
                ev, kd, matcher, timeout, script = parts
                timeout = float(timeout)
            except ValueError:
                log(event, "-", "malformed row %d: %s" % (n, line))
                continue
            if ev == event and kd == kind:
                try:
                    if matcher != "*":
                        re.compile(matcher)
                except re.error as e:
                    log(event, script, "bad matcher %r on row %d: %s" % (matcher, n, e))
                    continue
                out.append((script, matcher, timeout))
    return out


def matches(matcher, tool):
    if matcher == "*":
        return True
    return isinstance(tool, str) and re.fullmatch(matcher, tool) is not None


def run(path, raw, timeout):
    """("ok", returncode, stdout bytes, stderr bytes), ("timeout",) after killing the process group, or ("oserror", e)."""
    try:
        p = subprocess.Popen([path, "--scoped"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                             start_new_session=True)
    except OSError as e:
        return ("oserror", e)
    try:
        out, err = p.communicate(raw, timeout=timeout)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(p.pid, signal.SIGKILL)
        except OSError:
            pass
        p.communicate()
        return ("timeout",)
    return ("ok", p.returncode, out, err)


def run_all(base, todo, raw):
    """Start every (script, timeout) of todo at once; their run() results, in todo's order."""
    res = [None] * len(todo)

    def one(i, script, timeout):
        res[i] = run(os.path.join(base, script), raw, timeout)

    threads = [threading.Thread(target=one, args=(i, s, t), daemon=True) for i, (s, t) in enumerate(todo)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    return res


def main(argv):
    event, kind = argv[1], argv[2]
    raw = sys.stdin.buffer.read()
    try:
        tool = json.loads(raw).get("tool_name")
    except Exception:
        tool = None
    table = os.environ.get("AB_HOOK_ROUTES") or os.path.join(HERE, "hook-routes.tsv")
    base = os.path.dirname(os.path.abspath(table))
    todo = [(script, timeout) for script, matcher, timeout in rows(table, event, kind) if matches(matcher, tool)]
    results = run_all(base, todo, raw)
    ctx, msgs, reasons, decisions, deny, exit2 = [], [], [], {}, None, None
    for (script, timeout), r in zip(todo, results):
        if r[0] == "timeout":
            log(event, script, "timeout after %gs" % timeout)
            continue
        if r[0] == "oserror":
            log(event, script, "cannot run: %s" % r[1])
            continue
        rc, out, err = r[1], r[2], r[3]
        if rc == 2:
            if exit2 is None:
                exit2 = err
            continue
        if rc != 0:
            log(event, script, "exit %d: %s" % (rc, err.decode("utf-8", "replace")))
            continue
        if kind != "sync":
            continue
        text = out.decode("utf-8", "replace").strip()
        if not text:
            continue
        try:
            d = json.loads(text)
            if not isinstance(d, dict):
                raise ValueError("not an object")
        except ValueError:
            if event in PLAIN_IS_CONTEXT:
                ctx.append(text)
            else:
                log(event, script, "plain output dropped: " + text)
            continue
        hso = d.get("hookSpecificOutput") if isinstance(d.get("hookSpecificOutput"), dict) else {}
        pd = hso.get("permissionDecision") if event == "PreToolUse" else None
        if pd == "deny":
            if deny is None:
                deny = text
            continue
        if pd in ("ask", "allow") and pd not in decisions:
            decisions[pd] = str(hso.get("permissionDecisionReason") or "")
        if d.get("decision") == "block":
            reasons.append(str(d.get("reason") or ""))
        if isinstance(hso.get("additionalContext"), str) and hso["additionalContext"]:
            ctx.append(hso["additionalContext"])
        if isinstance(d.get("systemMessage"), str) and d["systemMessage"]:
            msgs.append(d["systemMessage"])
    if exit2 is not None:
        sys.stderr.write(exit2.decode("utf-8", "replace"))
        sys.stderr.flush()
        return 2
    if deny is not None:
        sys.stdout.write(deny + "\n")
        return 0
    res = {}
    if reasons:
        res["decision"] = "block"
        res["reason"] = "\n\n".join(reasons)
    if msgs:
        res["systemMessage"] = "\n".join(msgs)
    hso = {}
    for pd in ("ask", "allow"):
        if pd in decisions:
            hso = {"permissionDecision": pd, "permissionDecisionReason": decisions[pd]}
            break
    if ctx:
        hso["additionalContext"] = "\n\n".join(ctx)
    if hso:
        res["hookSpecificOutput"] = dict({"hookEventName": event}, **hso)
    if res:
        sys.stdout.write(json.dumps(res, ensure_ascii=False) + "\n")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv))
    except SystemExit:
        raise
    except BaseException:
        sys.exit(0)
