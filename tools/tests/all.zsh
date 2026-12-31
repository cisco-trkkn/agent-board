#!/usr/bin/env zsh
# all.zsh — run every test suite of the repo in parallel and print one verdict line.
#   zsh tools/tests/all.zsh [--suite board|zsh|tools|skills|statusline|hooks|engine]… [--job <name>]… [--tier fast] [--serial] [-j N] [--list]
# One job per test file (board, zsh, tools, hooks), one for engine/ (node), or per suite dir (3 docs skills, statusline).
# A file whose first 5 lines contain "# serial" runs alone after the parallel phase. Timings: <TC_STATE>/test-timings.tsv.
# Each job prints "start <job>" and "end <job> <s>s rc=<rc>" as it runs: a start with no end names what a cancelled run was on.
# --job <name> (repeatable, names as --list prints them): only those jobs, one at a time, nothing beside them; an unknown name exits 2.
# A failed job's full log is kept at <TC_STATE>/test-logs/<run>/<job>.log (its FAIL line ends with the path); runs older than 7 days are pruned.
# Headers, in a file's first 5 lines, as a "#" or "//" comment line: "tier: fast" puts the file in the fast tier;
# "long: <why>" starts a file with no timing yet before all others (a CI runner has none, and a long file must not run last);
# "quarantine: <date> <why>" runs it as a non-gating job in every mode (a failure prints QUARANTINED <job> rc=<rc>).
# --tier fast: only the "tier: fast" files (skills and statusline are never fast), the fast engine files as one job engine-fast.
# A job over 2 s (engine-fast: 2 s per file) or a tier over 30 s prints a SLOW: line, and with TC_FAST_STRICT=1 exits 1
# (a quarantined job's own time never does). No fast file at all is a pass.
# Exit: 0 all pass, 1 any failure; without --tier 4 all pass but over TC_TEST_BUDGET seconds (default 300).
emulate -L zsh
zmodload zsh/datetime zsh/mathfunc
root="${TC_TEST_ROOT:-${0:A:h:h:h}}"
tfile="${TC_STATE:-${TMPDIR:-/tmp}/tmux-ctl-$UID}/test-timings.tsv"   # resolved now: jobs get their own TC_STATE
hfile="${TC_STATE:-$HOME/.local/state/agent-board}/tests/history.jsonl"   # test history, resolved now like tfile
budget="${TC_TEST_BUDGET:-300}"
logroot="${TC_STATE:-${${TMPDIR:-/tmp}%/}/tmux-ctl-$UID}/test-logs"   # failed jobs' full logs, one dir per run, resolved now like tfile

suites=(); jobs_want=(); serial=0; jn=; list=0; tier=
while (( $# )); do
  case $1 in
    --suite)   [[ -n $2 ]] || { print -u2 "all.zsh: --suite needs a value"; exit 2 }; suites+=("$2"); shift 2 ;;
    --suite=*) suites+=("${1#--suite=}"); shift ;;
    --job)     [[ -n $2 ]] || { print -u2 "all.zsh: --job needs a job name (all.zsh --list names them)"; exit 2 }; jobs_want+=("$2"); shift 2 ;;
    --job=*)   jobs_want+=("${1#--job=}"); shift ;;
    --tier)    [[ $2 == fast ]] || { print -u2 "all.zsh: --tier takes only 'fast', got '$2'"; exit 2 }; tier=$2; shift 2 ;;
    --tier=*)  tier="${1#--tier=}"; [[ $tier == fast ]] || { print -u2 "all.zsh: --tier takes only 'fast', got '$tier'"; exit 2 }; shift ;;
    --serial)  serial=1; shift ;;
    -j)        [[ -n $2 ]] || { print -u2 "all.zsh: -j needs a positive number"; exit 2 }; jn="$2"; shift 2 ;;
    -j*)       jn="${1#-j}"; shift ;;
    --list)    list=1; shift ;;
    *) print -u2 "usage: all.zsh [--suite board|zsh|tools|skills|statusline|hooks|engine]… [--job <name>]… [--tier fast] [--serial] [-j N] [--list]"; exit 2 ;;
  esac
done
[[ -z $jn || $jn == <1-> ]] || { print -u2 "all.zsh: -j needs a positive number, got '$jn'"; exit 2 }
for s in $suites; do
  [[ $s == (board|zsh|tools|skills|statusline|hooks|engine) ]] || { print -u2 "all.zsh: unknown suite '$s'"; exit 2 }
done
want() { (( ${#suites} == 0 || ${suites[(Ie)$1]} )) }

cd "$root" || { print -u2 "all.zsh: no such root $root"; exit 2 }
J_name=(); J_cmd=(); J_ser=(); J_q=(); J_lim=(); J_long=()   # J_q: quarantined (non-gating); J_lim: fast-tier time limit, s
hdr() { head -5 "$1" 2>/dev/null | grep -Eq "^(#|//) $2" }   # hdr <file> <header>: one of the first 5 lines is that comment
sel() { [[ -z $tier ]] || hdr "$1" 'tier: fast' }           # sel <file>: does this run include the file?
add() {   # add <name> <command> [file, for its headers] [fast-tier limit in s]
  J_name+=("$1"); J_cmd+=("$2"); J_lim+=("${4:-2}")
  [[ -n $3 && -f $3 ]] && head -5 "$3" | grep -q '# serial' && J_ser+=1 || J_ser+=0
  [[ -n $3 ]] && hdr "$3" quarantine: && J_q+=1 || J_q+=0
  [[ -n $3 ]] && hdr "$3" long: && J_long+=1 || J_long+=0
}
f=
if want board;  then for f in board/tests/test_*.py(N);  do sel $f && add "board/${f:t:r}" "python3 -m unittest board.tests.${f:t:r}" $f; done; fi
if want zsh;    then for f in tools/tests/test_*.zsh(N); do sel $f && add "zsh/${f:t}" "zsh $f" $f; done; fi
if want tools;  then for f in tools/tests/test_*.py(N);  do sel $f && add "tools/${f:t}" "python3 -m unittest discover -s tools/tests -p '${f:t}'" $f; done; fi
if want skills && [[ -z $tier ]]; then for d in docs-architecture docs-compose docs-report; do
  [[ -d claude/skills/$d/tests ]] && add "skill/$d" "python3 -m unittest discover -s claude/skills/$d/tests"
done; fi
if want statusline && [[ -z $tier && -d claude/statusline/tests ]]; then add statusline "python3 -m unittest discover -s claude/statusline/tests"; fi
if want hooks;  then for f in claude/hooks/tests/test-*.sh(N); do sel $f && add "hooks/${f:t}" "bash $f" $f; done; fi
if want engine && [[ -f engine/package.json ]]; then
  ef=(); eq=()   # gating engine files (one node job), quarantined ones (a job each)
  nt="node --test --test-timeout=600000"   # per file too: a stuck engine file fails and is named
  for f in engine/test/*.test.js(N); do
    sel $f || continue
    if hdr $f quarantine:; then eq+=$f; else ef+=$f; fi
  done
  if [[ -n $tier ]]; then
    (( ${#ef} )) && add engine-fast "cd engine && $nt ${(j: :)${(@q)ef#engine/}}" '' $(( 2 * ${#ef} ))
  elif (( ! ${#eq} )); then add engine "cd engine && $nt test/*.test.js"
  elif (( ${#ef} )); then add engine "cd engine && $nt ${(j: :)${(@q)ef#engine/}}"
  fi
  for f in $eq; do add "engine/${f:t}" "cd engine && $nt ${(q)f#engine/}" $f; done
fi
n=${#J_name}
if (( ${#jobs_want} )); then   # --job: only the named jobs, in the order given, serially and alone (the engine reruns a red job by itself)
  keep=()
  for w in $jobs_want; do
    k=${J_name[(Ie)$w]}
    (( k )) || { print -u2 "all.zsh: unknown job '$w' (all.zsh --list names them)"; exit 2 }
    (( ${keep[(Ie)$k]} )) || keep+=$k
  done
  kn=(); kc=(); ks=(); kq=(); kl=(); for k in $keep; do kn+=("$J_name[$k]"); kc+=("$J_cmd[$k]"); ks+=0; kq+=$J_q[$k]; kl+=$J_lim[$k]; done
  J_name=("${kn[@]}"); J_cmd=("${kc[@]}"); J_ser=("${ks[@]}"); J_q=("${kq[@]}"); J_lim=("${kl[@]}"); n=${#J_name}; serial=1
fi

if (( list )); then
  for (( i=1; i<=n; i++ )); do print -r -- "$J_name[$i]"$'\t'"$J_cmd[$i]"; done
  exit 0
fi
if (( ! n )); then
  [[ -n $tier ]] && { print "ALL PASS 0 jobs in 0m0s"; exit 0 }   # nothing tagged fast yet is a pass
  print -u2 "all.zsh: no jobs"; exit 2
fi

if (( serial )); then jn=1
elif [[ $jn != <1-> ]]; then jn="$(sysctl -n hw.ncpu 2>/dev/null || nproc 2>/dev/null)"; [[ $jn == <1-> ]] || jn=4
fi

# order: parallel jobs with no timing first ("# long" ones, then suite order), then slowest first; "# serial" jobs last, alone
typeset -A tm
if [[ -r $tfile ]]; then while IFS=$'\t' read -r k v; do [[ -n $k && -n $v ]] && tm[$k]=$v; done < "$tfile"; fi
par=(); ser=()
for (( i=1; i<=n; i++ )); do
  if (( serial )) || [[ $J_ser[$i] == 0 ]]; then par+=$i; else ser+=$i; fi
done
if (( serial )); then order=($par)
else
  lines=(); for i in $par; do lines+=("${tm[$J_name[$i]]:-$(( 1000000000 + J_long[i] ))}"$'\t'"$i"); done
  order=(${${(f)"$(print -rl -- $lines | LC_ALL=C sort -t$'\t' -k1,1gr -k2,2n)"}##*$'\t'})
fi

# kept logs of runs older than 7 days go first; this run's own go under $logroot/$runts
[[ -d $logroot ]] && find "$logroot" -mindepth 1 -maxdepth 1 -type d -mtime +7 -exec rm -rf {} + 2>/dev/null
runts="$(strftime %Y%m%dT%H%M%S $EPOCHSECONDS)-$$"
rundir="$(mktemp -d "${TMPDIR:-/tmp}/tc-all.XXXXXX")"; rundir="${rundir:A}"
# scratch tmux servers: tmux ignores TMPDIR (it uses TMUX_TMPDIR), and a socket path is limited to 104 bytes, so each job gets
# its own TMUX_TMPDIR under one short per-run root; an interrupt sweeps the servers under it, a normal end removes it
sockroot="$(mktemp -d /tmp/tcs.XXXXXX)"
real_tmx="${TMUX_TMPDIR:-/tmp}"   # where the real tmux sockets live, captured before any job gets its own TMUX_TMPDIR
T0=$EPOCHREALTIME

run_job() {   # run_job <index>: log, then <name>.res = "rc seconds" (written last, so its existence means done)
  local i=$1 name=$J_name[$i] jt t0 rc
  # short dir name: a unix socket path under TMPDIR is limited to 104 bytes on macOS
  jt="$rundir/tmp/$i"; mkdir -p "$jt/state" "$rundir/${name:h}" "$sockroot/$i"
  print -r -- "start $name"
  t0=$EPOCHREALTIME
  if (( $+commands[perl] )); then
    env TMPDIR="$jt" TMUX_TMPDIR="$sockroot/$i" TC_REAL_TMUX_TMPDIR="$real_tmx" TC_STATE="$jt/state" perl -MPOSIX -e 'POSIX::setsid(); exec @ARGV' sh -c "$J_cmd[$i]" > "$rundir/$name.log" 2>&1 &
  else
    env TMPDIR="$jt" TMUX_TMPDIR="$sockroot/$i" TC_REAL_TMUX_TMPDIR="$real_tmx" TC_STATE="$jt/state" sh -c "$J_cmd[$i]" > "$rundir/$name.log" 2>&1 &
  fi
  print -r -- $! > "$rundir/$name.pid"
  wait $!; rc=$?
  print -r -- "end $name $(( int(EPOCHREALTIME - t0) ))s rc=$rc"   # before the .res: the summary comes after every end line
  print -r -- "$rc $(( EPOCHREALTIME - t0 ))" > "$rundir/$name.res.tmp" && mv "$rundir/$name.res.tmp" "$rundir/$name.res"
}
typeset -A jpid
running=(); polls=0
reap() {
  local k st; local -a still
  (( polls++ ))
  for k in $running; do
    [[ -e "$rundir/$J_name[$k].res" ]] && continue
    # a job subshell that died without writing its .res (SIGKILL, OOM) would be waited for forever: count it as failed.
    # Checked about once a second; a finished child that is not yet waited for shows as a zombie (Z).
    if (( polls % 20 == 0 )); then
      st="$(ps -o stat= -p ${jpid[$k]} 2>/dev/null)"
      if [[ -z $st || $st == Z* ]]; then
        [[ -e "$rundir/$J_name[$k].res" ]] || print -r -- "137 0" > "$rundir/$J_name[$k].res"
        continue
      fi
    fi
    still+=$k
  done
  running=($still)
}
# each job's command runs in its own session (setsid via perl; pgid = its pid, in <name>.pid), so an interrupt kills the whole
# tree (sh, the test, its tmux and board servers) and not only the job subshell
# Only jobs still running are signalled (no .res yet): a finished job's pid may be reused. TERM to each live group (jobs
# inherit SIGINT ignored, so INT would do nothing), up to 3 s for them to go, then KILL what is left; then kill every scratch
# tmux server under $sockroot (each kill-server bounded to 2 s) and remove the root.
# Limit: a test that sets its own TMUX_TMPDIR (e.g. test_fresh_path.zsh) puts its servers outside $sockroot; they are not swept. TC_REAL_TMUX_TMPDIR (the TMUX_TMPDIR all.zsh itself inherited, default /tmp) tells a test where the real
# sockets live, e.g. test_e2e_isolation.zsh's check that the real agent-board server is untouched.
killjobs() {
  local k p i; local -a pids=() left=()
  for k in ${(k)jpid}; do
    [[ -e "$rundir/$J_name[$k].res" ]] && continue
    kill -TERM ${jpid[$k]} 2>/dev/null
    p="$(<"$rundir/$J_name[$k].pid" 2>/dev/null)"; [[ -n $p ]] && pids+=$p
  done
  for p in $pids; do kill -TERM -- -$p 2>/dev/null; done
  for (( i=0; i<30; i++ )); do
    left=(); for p in $pids; do kill -0 -- -$p 2>/dev/null && left+=$p; done
    (( ${#left} )) || break
    sleep 0.1
  done
  for p in $left; do kill -KILL -- -$p 2>/dev/null; done
  local s
  for s in ${(f)"$(find "$sockroot" -type s 2>/dev/null)"}; do
    [[ -n $s ]] || continue
    if (( $+commands[timeout] )); then timeout 2 tmux -S "$s" kill-server; else perl -e 'alarm 2; exec @ARGV' tmux -S "$s" kill-server; fi 2>/dev/null
  done
  rm -rf "$sockroot"
}
keep_log() {   # keep_log <index>: copy the job's full log to $logroot/$runts/<job>.log and print that path (nothing on failure)
  local dst="$logroot/$runts/$J_name[$1].log"
  mkdir -p "${dst:h}" 2>/dev/null && cp "$rundir/$J_name[$1].log" "$dst" 2>/dev/null && print -r -- "$dst"
}
keep_failed() {   # the interrupt path: keep the log of every job that already finished red
  local k rc s
  for (( k=1; k<=n; k++ )); do
    [[ -r "$rundir/$J_name[$k].res" ]] || continue
    read -r rc s < "$rundir/$J_name[$k].res"; [[ $rc != 0 ]] && keep_log $k >/dev/null
  done
  return 0
}
trap 'keep_failed; killjobs; print -u2 "all.zsh: interrupted, run dir $rundir"; exit 130' INT TERM

for i in $order; do
  while (( ${#running} >= jn )); do sleep 0.05; reap; done
  run_job $i &
  jp=$!; jpid[$i]=$jp
  running+=$i
done
while (( ${#running} )); do sleep 0.05; reap; done
wait
for i in $ser; do
  run_job $i &
  jp=$!; jpid[$i]=$jp
  wait $jpid[$i]
done

# summary
failed=(); rows=()
for (( i=1; i<=n; i++ )); do
  read -r rc secs < "$rundir/$J_name[$i].res"
  rows+=("$secs"$'\t'"$J_name[$i]")
  if [[ $rc != 0 && $J_q[$i] == 1 ]]; then
    print -r -- "QUARANTINED $J_name[$i] rc=$rc"
  elif [[ $rc != 0 ]]; then
    failed+=$i
    kept="$(keep_log $i)"
    print -r -- "FAIL $J_name[$i] ($(( int(secs) ))s)${kept:+ $kept}"
    tail -30 "$rundir/$J_name[$i].log"
  fi
done
# tests run: unittest "Ran N tests" lines + zsh "ok" lines + hook "PASS" lines, summed over every job log (read before the run dir goes)
logs=(); for (( i=1; i<=n; i++ )); do logs+="$rundir/$J_name[$i].log"; done   # each job's own log, not logs a test left under its TMPDIR
print "tests: $(cat $logs 2>/dev/null | awk '/^Ran [0-9]+ tests? in /{n+=$2} /^(ok|PASS)( |$)/{n++} END{print n+0}')"
print "slowest:"
for r in ${(f)"$(print -rl -- $rows | LC_ALL=C sort -t$'\t' -k1,1gr | head -5)"}; do print -r -- "  ${r#*$'\t'} $(( int(${r%%$'\t'*}) ))s"; done

if (( ${#suites} == 0 && ${#jobs_want} == 0 )) && [[ -z $tier ]]; then   # full run: rewrite the timings
  mkdir -p "${tfile:h}" && { for r in $rows; do print -r -- "${r#*$'\t'}"$'\t'"${r%%$'\t'*}"; done > "$tfile.tmp" && mv "$tfile.tmp" "$tfile" }
fi

# history: one line per finished run (existing file above 2000 lines is cut to its last 1500 before the append) (FAIL and ALL PASS paths; an interrupt exits in the trap before this). Never changes the exit code.
write_history() {
  local hd hdirty=0 hfull=1 hrows=
  hd="$(git -C "$root" rev-parse HEAD 2>/dev/null)"
  [[ -n "$(git -C "$root" status --porcelain --untracked-files=no 2>/dev/null)" ]] && hdirty=1
  (( ${#suites} || ${#jobs_want} )) && hfull=0
  [[ -n $tier ]] && hfull=0
  for (( i=1; i<=n; i++ )); do read -r rc secs < "$rundir/$J_name[$i].res"; hrows+="$J_name[$i]"$'\t'"$rc"$'\t'"$secs"$'\n'; done
  print -rn -- "$hrows" | python3 -I -c '
import fcntl, json, os, sys
hfile, ts, root, head, dirty, full = sys.argv[1:7]
jobs = {}
for line in sys.stdin.read().splitlines():
    name, rc, secs = line.rsplit("\t", 2)
    jobs[name] = [int(rc), float(secs)]
rec = {"ts": int(ts), "root": root, "head": head or None, "dirty": dirty == "1", "full": full == "1", "jobs": jobs}
os.makedirs(os.path.dirname(hfile), exist_ok=True)
with open(hfile + ".lock", "w") as lk:
    fcntl.flock(lk, fcntl.LOCK_EX)
    try:
        with open(hfile) as f:
            lines = f.readlines()
    except FileNotFoundError:
        lines = []
    if len(lines) > 2000:
        tmp = hfile + ".tmp"
        with open(tmp, "w") as f:
            f.writelines(lines[-1500:])
        os.replace(tmp, hfile)
    with open(hfile, "a") as f:
        f.write(json.dumps(rec) + "\n")
' "$hfile" "${EPOCHSECONDS}" "$root" "$hd" "$hdirty" "$hfull" 2>&1 | tail -1 | sed 's/^/all.zsh: history: /' >&2
  return 0
}
write_history

total=$(( EPOCHREALTIME - T0 )); ts=$(( int(total) ))
fmt="$(( ts / 60 ))m$(( ts % 60 ))s"
slow=0   # fast tier: SLOW lines come before the verdict; slow=1 when one of them gates under TC_FAST_STRICT
if [[ -n $tier ]]; then
  for (( i=1; i<=n; i++ )); do
    secs="${rows[$i]%%$'\t'*}"
    (( secs > J_lim[i] )) || continue
    printf 'SLOW: %s %.2fs over %ss\n' "$J_name[$i]" $secs $J_lim[$i]
    (( J_q[i] )) || slow=1
  done
  if (( total > 30 )); then printf 'SLOW: tier %.2fs over 30s\n' $total; slow=1; fi
fi
if (( ${#failed} )); then
  rm -rf "$sockroot"
  print "run dir kept: $rundir"
  fnames=(); for i in $failed; do fnames+=$J_name[$i]; done   # not J_name[$failed]: with two failures the subscript is "22 33" (arithmetic)
  print -r -- "FAIL ${#failed}/$n: ${(j:, :)fnames}"
  exit 1
fi
rm -rf "$rundir" "$sockroot"
print "ALL PASS $n jobs in $fmt"
if [[ -n $tier ]]; then
  (( slow )) && [[ $TC_FAST_STRICT == 1 ]] && exit 1
  exit 0
fi
if (( total > budget )); then
  (( budget == 300 )) && bl="5 min" || bl="${budget}s"
  print "SLOW: $fmt over the $bl budget"
  exit 4
fi
exit 0
