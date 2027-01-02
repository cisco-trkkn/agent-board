"""Overview latency of a base commit and of this checkout, side by side: python3 board/tests/bench_overview.py <base commit>.
Not a test (no test_ name): run it by hand or from a plan. One ephemeral board per side, on a free port, with that
side's code (the base from `git archive`), against one scratch tmux server of 5 projects, a scratch HOME and state dir. The loops of server.py do not run
and the overview cache is cleared before each GET, so every GET builds an overview. The two boards take turns, so both
see the same load. Prints the load average before and after, each side's median and quartiles, and one verdict line; exits 1
when it is slower: the median of the pairs' differences is over 5 % of the base's median and at least 65 % of the pairs are slower."""
import io
import json
import os
import statistics
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.request
from pathlib import Path

PROJECTS, ROUNDS, WARMUP = 5, 40, 3
SERVE = """
import sys, threading
sys.path.insert(0, sys.argv[1])
import server
class H(server.Handler):
    def do_GET(self):
        server._overview_cache.update(at=0.0, value=None)
        super().do_GET()
srv = server.ThreadingHTTPServer(("127.0.0.1", 0), H)
port = srv.server_address[1]
server.ALLOWED_HOSTS.add(f"127.0.0.1:{port}")
print(port, flush=True)
srv.serve_forever()
"""


def get(port):
    t = time.perf_counter()
    with urllib.request.urlopen(f"http://127.0.0.1:{port}/bench/api/overview", timeout=60) as r:
        body = json.load(r)
    return (time.perf_counter() - t) * 1000, body


def main(base_rev):
    here = Path(__file__).resolve().parents[2]
    tar = subprocess.run(["git", "-C", str(here), "archive", base_rev, "board", "bin", "tools/lib", "config"], capture_output=True, check=True).stdout
    tmux_bin = os.environ.get("TC_TMUX") or str(Path.home() / ".local/bin/tmux")
    sock = f"bench-{os.getpid()}"
    procs = []
    with tempfile.TemporaryDirectory() as td:
        td = Path(td).resolve()
        with tarfile.open(fileobj=io.BytesIO(tar)) as t:
            t.extractall(td / "base", filter="data")
        trees = (td / "base", here)
        home = td / "home"
        (home / ".claude" / "sessions").mkdir(parents=True)
        env = {k: v for k, v in os.environ.items() if k not in ("TMUX", "TMUX_PANE")}
        env.update(HOME=str(home), TC_STATE=str(td / "state"), TMUX_DASH_STATE=str(td / "dash"), TMUX_DASH_TOKEN="bench", TC_TMUX=tmux_bin,
                   TMUX_DASH_TMUX_ARGS=f"-L {sock}", TC_NOTIFY="0", TC_DISCORD_ALERTS="0", TC_DISCORD_BRIDGE="0")

        def tmux(*a):
            return subprocess.run([tmux_bin, "-L", sock, "-f", "/dev/null", *a], capture_output=True, text=True, env=env, check=True).stdout
        try:
            for i in range(PROJECTS):
                name = f"p{i}"
                (td / name).mkdir()
                # like a real lead: a shell in the pane, the lead's process under it
                tmux("new-session", "-d", "-s", name, "-n", "claude", "-c", str(td / name), "sleep 3600 & echo $! > lead.pid; wait")
                while not (td / name / "lead.pid").exists() or not (td / name / "lead.pid").read_text().strip():
                    time.sleep(0.05)
                sid = f"{i:08d}-0"
                ids = tmux("display", "-p", "-t", f"={name}:claude", "#{window_id}.#{pane_id}").strip()
                (home / ".claude/sessions" / f"{i}.json").write_text(json.dumps(
                    {"sessionId": sid, "pid": int((td / name / "lead.pid").read_text()), "tmux": f"{name}:{ids}", "updatedAt": 1, "startedAt": 1}))
                tasks = home / ".claude/tasks" / f"session-{sid[:8]}"
                tasks.mkdir(parents=True)
                (tasks / "1.json").write_text(json.dumps({"id": "1", "subject": "T", "status": "in_progress"}))
            ports = []
            for tree in trees:
                p = subprocess.Popen([sys.executable, "-c", SERVE, str(tree / "board")], stdout=subprocess.PIPE, text=True, env=env, cwd=td)
                procs.append(p)
                ports.append(int(p.stdout.readline()))
            print("load average before: %.2f %.2f %.2f" % os.getloadavg())
            times = ([], [])
            for n in range(WARMUP + ROUNDS):
                for side in ((0, 1) if n % 2 else (1, 0)):
                    ms, body = get(ports[side])
                    live = sum(1 for p in body["projects"] if p["plan"]["active"])
                    if live != PROJECTS:
                        sys.exit(f"{trees[side]}: {live} of {PROJECTS} leads found: nothing to compare")
                    if n >= WARMUP:
                        times[side].append(ms)
            print("load average after:  %.2f %.2f %.2f" % os.getloadavg())
        finally:
            for p in procs:
                p.terminate()
                p.wait()
            subprocess.run([tmux_bin, "-L", sock, "kill-server"], capture_output=True)
    (q1, base, q3), (c1, changed, c3) = (statistics.quantiles(t, n=4) for t in times)
    print(f"base:    median {base:.0f} ms, quartiles {q1:.0f}-{q3:.0f} ({ROUNDS} uncached GETs)")
    print(f"changed: median {changed:.0f} ms, quartiles {c1:.0f}-{c3:.0f} ({ROUNDS} uncached GETs)")
    diffs = [c - b for b, c in zip(*times)]
    diff, worse = statistics.median(diffs), sum(d > 0 for d in diffs) / len(diffs)
    slower = diff > 0.05 * base and worse >= 0.65
    print(f"verdict: {'SLOWER' if slower else 'not measurably slower'} (median of the pairs {diff:+.0f} ms, {worse:.0%} of the pairs slower)")
    return 1 if slower else 0


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    sys.exit(main(sys.argv[1]))
