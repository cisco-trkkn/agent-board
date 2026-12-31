#!/usr/bin/env zsh
# test_all_runner.zsh — all.zsh on a fake repo layout (TC_TEST_ROOT) of stub jobs. No tmux server needed.
# Stubs append "S <name>" at start and "E <name>" at end to one shared $STUB_LOG; line order is the event order.
# TC_ALL_RUNNER overrides the runner under test (used to run the mutations named in the comments below).
source "${0:A:h}/lib.zsh"
zmodload zsh/datetime
ALL="${TC_ALL_RUNNER:-${0:A:h}/all.zsh}"
SCR="$(mktemp -d "${TMPDIR:-/tmp}/test-all-runner.XXXXXX")"; SCR="${SCR:A}"
trap 'rm -rf "$SCR"; tt_teardown' EXIT INT TERM

# stub <root> <relpath> <sleep> <rc> [extra first-lines]: a job file that logs S/E around a sleep and exits <rc>.
stub() {
  local root=$1 rel=$2 sl=$3 rc=$4 hdr=$5 n=${2:t}; mkdir -p "$root/${rel:h}"
  case $rel in
  *.py) cat > "$root/$rel" <<EOF
${hdr:+# $hdr}
import os, time, unittest
def log(m):
    with open(os.environ["STUB_LOG"], "a") as f: f.write(m + "\n")
class T(unittest.TestCase):
    def test(self):
        log("S $n"); log("ENV $n " + os.environ.get("TMPDIR", "") + " " + os.environ.get("TC_STATE", "") + " " + os.getcwd())
        time.sleep($sl); log("E $n")
        self.assertEqual($rc, 0)
EOF
    ;;
  *) cat > "$root/$rel" <<EOF
${hdr:+# $hdr}
printf 'S %s\n' $n >> "\$STUB_LOG"
printf 'ENV %s %s %s %s\n' $n "\$TMPDIR" "\$TC_STATE" "\$PWD" >> "\$STUB_LOG"
if [ $n = test_bad.zsh ]; then i=1; while [ \$i -le 40 ]; do echo "noise \$i"; i=\$((i+1)); done; echo LAST-LINE; fi
sleep $sl
printf 'E %s\n' $n >> "\$STUB_LOG"
exit $rc
EOF
    ;;
  esac
}
mkroot() {   # mkroot <dir>: 12 jobs, all passing
  local r=$1
  stub $r board/tests/test_slow.py 0.5 0
  stub $r board/tests/test_mid.py 0.3 0
  stub $r board/tests/test_quick.py 0.1 0
  stub $r tools/tests/test_z1.zsh 0.3 0
  stub $r tools/tests/test_z2.zsh 0.3 0
  stub $r tools/tests/test_z3.zsh 0.1 0
  stub $r tools/tests/test_ser1.zsh 0.3 0 '# serial: shares a port'
  stub $r tools/tests/test_ser2.zsh 0.3 0 '# serial'
  stub $r tools/tests/test_t.py 0.1 0
  stub $r claude/skills/docs-compose/tests/test_s.py 0.2 0
  stub $r claude/statusline/tests/test_st.py 0.1 0
  stub $r claude/hooks/tests/test-h.sh 0.2 0
}
ROOT="$SCR/root"; mkroot $ROOT
export STUB_LOG="$SCR/stub.log"

# run <args…>: run the runner on $ROOT; $out is its output, $rc its exit code; the stub log starts empty.
run() { : > "$STUB_LOG"; out=$(env TC_TEST_ROOT="$ROOT" TMPDIR="$SCR" TC_STATE="$SCR/st" "$@" 2>&1); rc=$? }
slog() { awk '$1=="S"{printf "%s ", $2}' "$STUB_LOG" }   # start order, space separated

# --- RED guard: with no runner every check below fails; with one it must exist
[[ -f $ALL ]] || print -u2 "note: $ALL missing"

# --- verdict, exit 0, run dir removed
run zsh $ALL -j 4
# mutation: print another verdict format (e.g. drop "jobs") → fails
check "pass: verdict ALL PASS 12 jobs in NmNs" grep -Eq '^ALL PASS 12 jobs in [0-9]+m[0-9]+s$' <<<"$out"
check "pass: verdict is the last line" [ "$(tail -1 <<<"$out" | cut -c1-8)" = "ALL PASS" ]
check "pass: exit 0" [ $rc -eq 0 ]
# mutation: never rm the run dir → fails
check "pass: run dir removed" [ -z "$(print -l $SCR/tc-all.*(N))" ]
check "pass: 5 slowest listed before the verdict" [ "$(grep -c '^  .* [0-9]*s$' <<<"$out")" = 5 ]
rm -rf $SCR/tc-all.*(N)

# --- test count: `tests: <N>` just before the slowest list, N = unittest "Ran N" + "ok" lines + "PASS" lines of every job log
CNTROOT="$SCR/cntroot"
stub $CNTROOT board/tests/test_c1.py 0.1 0                      # unittest: "Ran 1 test"
mkdir -p $CNTROOT/tools/tests $CNTROOT/claude/hooks/tests
# the job also leaves a log of its own under its TMPDIR (inside the run dir): 3 more "ok" lines that must not be counted
print -r -- "echo 'ok   - one'; echo 'ok   - two'; echo 'not ok - three'; echo 'ok'; printf 'ok\\nok\\nok\\n' > \"\$TMPDIR/nested.log\"" > $CNTROOT/tools/tests/test_c2.zsh
print -r -- "echo 'PASS first'; echo 'PASS second'; echo 'FAIL third'; echo 'passed=2 failed=1'" > $CNTROOT/claude/hooks/tests/test-c3.sh
run env TC_TEST_ROOT="$CNTROOT" zsh $ALL -j 3
# mutation: count every *.log under the run dir (find) → 9; count only the unittest lines (1) or also count "not ok"/"FAIL" lines → fails
check "count: tests: 6 line (1 Ran + 3 ok + 2 PASS)" grep -qx 'tests: 6' <<<"$out"
check "count: tests line comes right before the slowest list" [ "$(grep -A1 -x 'tests: 6' <<<"$out" | tail -1)" = "slowest:" ]
check "count: verdict is still the last line" [ "$(tail -1 <<<"$out" | cut -c1-8)" = "ALL PASS" ]
rm -rf $SCR/tc-all.*(N)

# --- concurrency cap (6 jobs of 1 s each: two are alive together unless the runner starts them one by one, whatever the load)
CAPROOT="$SCR/caproot"; for n in 1 2 3 4 5 6; do stub $CAPROOT tools/tests/test_cap$n.zsh 1 0; done
ROOT_SAVE=$ROOT; ROOT=$CAPROOT
run zsh $ALL -j 2
ROOT=$ROOT_SAVE
maxc=$(awk '$1=="S"{r++; if(r>m)m=r} $1=="E"{r--} END{print m+0}' "$STUB_LOG")
# mutation: drop the -j cap (no running-count wait) → max concurrency is 6
check "-j 2: never more than 2 jobs at once" [ "$maxc" -le 2 ]
check "-j 2: does use 2 at once" [ "$maxc" -eq 2 ]
rm -rf $SCR/tc-all.*(N)

# --- serial jobs run alone, after every parallel job
run zsh $ALL -j 4
serbad=$(awk '$1=="S" && $2 ~ /^test_ser/ {if (r!=0) bad=1; seen=1}
              $1=="S" && $2 !~ /^test_ser/ && seen {bad=1}
              $1=="S"{r++} $1=="E"{r--} END{print bad+0 seen*10}' "$STUB_LOG")
# mutation: schedule "# serial" jobs in the parallel phase → one starts while others run (bad=1)
check "serial: '# serial' jobs start only after every parallel job ended, one at a time" [ "$serbad" = "010" ]
rm -rf $SCR/tc-all.*(N)

# --- order: untimed first (suite order), then slowest first by the timings file; serial last
mkdir -p $SCR/st
printf 'board/test_slow\t5\nboard/test_mid\t3\nboard/test_quick\t1\nzsh/test_z1.zsh\t4\n' > $SCR/st/test-timings.tsv
run zsh $ALL -j 1
want="test_z2.zsh test_z3.zsh test_t.py test_s.py test_st.py test-h.sh test_slow.py test_z1.zsh test_mid.py test_quick.py test_ser1.zsh test_ser2.zsh "
# mutation: sort ascending, or untimed last, or ignore the timings file → order differs
check "order: untimed first, then slowest first (from seeded timings)" [ "$(slog)" = "$want" ]
rm -rf $SCR/tc-all.*(N)

# --- "# long" header: without a timing the file starts before every other job (a CI runner has no timings file); a timing wins
LGROOT="$SCR/lgroot"
stub $LGROOT board/tests/test_a.py 0.1 0
stub $LGROOT tools/tests/test_b.zsh 0.1 0
stub $LGROOT tools/tests/test_z.zsh 0.1 0 'long: runs for minutes'
rm -f $SCR/st/test-timings.tsv
run env TC_TEST_ROOT="$LGROOT" zsh $ALL -j 1
# mutation: ignore the header → suite order, test_z starts last
check "long: with no timings the '# long' file starts first" [ "$(slog)" = "test_z.zsh test_a.py test_b.zsh " ]
printf 'board/test_a\t5\nzsh/test_b.zsh\t3\nzsh/test_z.zsh\t1\n' > $SCR/st/test-timings.tsv
run env TC_TEST_ROOT="$LGROOT" zsh $ALL -j 1
# mutation: let the header outrank the timings → test_z first
check "long: a measured timing wins over the header" [ "$(slog)" = "test_a.py test_b.zsh test_z.zsh " ]
# mutation: drop the header from the thread e2e → it runs alone at the tail of a CI run
check "long: the thread e2e is marked" eval 'head -5 ${ALL:h}/test_threads_e2e.zsh | grep -q "^# long"'
rm -rf $SCR/tc-all.*(N)

# --- progress: a line when a job starts and when it ends, so that a cancelled run names what was still running
run zsh $ALL -j 4
# mutation: drop either line → a count is not 12
check "progress: one start line per job (12)" [ "$(grep -Ec '^start [^ ]+$' <<<"$out")" = 12 ]
check "progress: one end line per job, with seconds and rc (12)" [ "$(grep -Ec '^end [^ ]+ [0-9]+s rc=0$' <<<"$out")" = 12 ]
check "progress: a '# serial' job has both lines" [ "$(grep -Ec '^(start|end) zsh/test_ser1\.zsh' <<<"$out")" = 2 ]
check "progress: the verdict is still the last line" [ "$(tail -1 <<<"$out" | cut -c1-8)" = "ALL PASS" ]
rm -rf $SCR/tc-all.*(N)

# --- timings: rewritten after a full run, untouched by a --suite run
printf 'bogus\t99\n' > $SCR/st/test-timings.tsv
run zsh $ALL -j 4
# mutation: skip the rewrite → bogus stays and board/test_slow is missing
check "timings: rewritten after a full run (job TAB seconds)" grep -Eq '^board/test_slow	[0-9.]+$' $SCR/st/test-timings.tsv
check "timings: old entries dropped" [ -z "$(grep bogus $SCR/st/test-timings.tsv)" ]
check "timings: one line per job (12)" [ "$(wc -l < $SCR/st/test-timings.tsv | tr -d ' ')" = 12 ]
printf 'bogus\t99\n' > $SCR/st/test-timings.tsv; cp $SCR/st/test-timings.tsv $SCR/st/before
run zsh $ALL --suite zsh
# mutation: rewrite after --suite runs too → file differs
check "timings: not rewritten after a --suite run" cmp -s $SCR/st/test-timings.tsv $SCR/st/before
rm -rf $SCR/tc-all.*(N)
# default path, resolved from TMPDIR when TC_STATE is unset
: > "$STUB_LOG"; env -u TC_STATE HOME="$SCR/home" TC_TEST_ROOT="$ROOT" TMPDIR="$SCR" zsh $ALL -j 4 >/dev/null 2>&1
check "timings: default path \${TMPDIR}/tmux-ctl-\$UID/test-timings.tsv" [ -s "$SCR/tmux-ctl-$UID/test-timings.tsv" ]
rm -rf $SCR/tc-all.*(N)

# --- --suite zsh
run zsh $ALL --suite zsh -j 4
# mutation: ignore --suite → board/tools/skill/hook stubs start too
check "--suite zsh: only zsh jobs ran" [ "$(slog | tr ' ' '\n' | grep -v '^$' | grep -vc '^test_\(z[0-9]\|ser[0-9]\)\.zsh$')" = 0 ]
check "--suite zsh: all 5 zsh jobs ran" grep -q '^ALL PASS 5 jobs' <<<"$out"
run zsh $ALL --suite hooks --suite statusline -j 4
check "--suite is repeatable" grep -q '^ALL PASS 2 jobs' <<<"$out"
rm -rf $SCR/tc-all.*(N)

# --- --list runs nothing and prints name + command
run zsh $ALL --list
# mutation: run the jobs under --list → stamps appear
check "--list: runs nothing (no stamps)" [ ! -s "$STUB_LOG" ]
check "--list: prints 12 lines" [ "$(wc -l <<<"$out" | tr -d ' ')" = 12 ]
check "--list: board job with its command" grep -q "^board/test_slow.*python3 -m unittest board.tests.test_slow" <<<"$out"
check "--list: zsh job with its command" grep -q "^zsh/test_z1.zsh.*zsh tools/tests/test_z1.zsh" <<<"$out"
check "--list: tools py job" grep -q "^tools/test_t.py.*unittest discover -s tools/tests -p 'test_t.py'" <<<"$out"
check "--list: skill job" grep -q "^skill/docs-compose.*unittest discover -s claude/skills/docs-compose/tests" <<<"$out"
check "--list: statusline job" grep -q "^statusline.*unittest discover -s claude/statusline/tests" <<<"$out"
check "--list: hooks job" grep -q "^hooks/test-h.sh.*bash claude/hooks/tests/test-h.sh" <<<"$out"

# --- --serial: suite order, one at a time (timings file present and must be ignored)
printf 'board/test_slow\t5\n' > $SCR/st/test-timings.tsv
run zsh $ALL --serial
maxc=$(awk '$1=="S"{r++; if(r>m)m=r} $1=="E"{r--} END{print m+0}' "$STUB_LOG")
want="test_mid.py test_quick.py test_slow.py test_ser1.zsh test_ser2.zsh test_z1.zsh test_z2.zsh test_z3.zsh test_t.py test_s.py test_st.py test-h.sh "
# mutation: --serial keeps the timing sort or -j default → order or concurrency check fails
check "--serial: suite order (board, zsh, tools, skills, statusline, hooks)" [ "$(slog)" = "$want" ]
check "--serial: one job at a time" [ "$maxc" -eq 1 ]
rm -rf $SCR/tc-all.*(N)

# --- per-job TMPDIR and TC_STATE, cwd = repo root
run zsh $ALL -j 4
envs=("${(@f)$(grep '^ENV ' "$STUB_LOG")}")
bad=0; typeset -A seen
for l in $envs; do
  w=(${=l}); [[ $w[3] == $SCR/* && $w[4] == $w[3]/state && $w[5] == $ROOT && -z $seen[$w[3]] ]] || bad=1; seen[$w[3]]=1
done
# mutation: share one TMPDIR, or leave TC_STATE unset → a line breaks the rule
check "env: every job (zsh, sh and python stubs) has its own TMPDIR, TC_STATE=\$TMPDIR/state, cwd = root" [ $bad -eq 0 -a ${#envs} -eq 12 ]
rm -rf $SCR/tc-all.*(N)

# --- TC_REAL_TMUX_TMPDIR: the TMUX_TMPDIR the runner inherited (where the real tmux sockets live), since every job gets its own
RROOT="$SCR/rroot"; mkdir -p $RROOT/tools/tests
cat > $RROOT/tools/tests/test_real.zsh <<'STUBEND'
printf '%s\n' "${TC_REAL_TMUX_TMPDIR-UNSET}" > "$STUB_REAL"
STUBEND
export STUB_REAL="$SCR/real.out"
env TC_TEST_ROOT="$RROOT" TMPDIR="$SCR" TC_STATE="$SCR/st" TMUX_TMPDIR=/tmp/inherited-x zsh $ALL -j 1 >/dev/null 2>&1
# mutation: drop TC_REAL_TMUX_TMPDIR from the job env → UNSET
check "real tmpdir: a job sees the TMUX_TMPDIR the runner inherited" [ "$(<$STUB_REAL)" = /tmp/inherited-x ]
env -u TMUX_TMPDIR TC_TEST_ROOT="$RROOT" TMPDIR="$SCR" TC_STATE="$SCR/st" zsh $ALL -j 1 >/dev/null 2>&1
check "real tmpdir: with none inherited a job sees /tmp" [ "$(<$STUB_REAL)" = /tmp ]
rm -rf $SCR/tc-all.*(N)

# --- budget: rc 4 and SLOW line
run env TC_TEST_BUDGET=0 zsh $ALL -j 4
# mutation: ignore TC_TEST_BUDGET → rc 0
check "budget 0: exit 4" [ $rc -eq 4 ]
check "budget 0: verdict still ALL PASS" grep -Eq '^ALL PASS 12 jobs in ' <<<"$out"
check "budget 0: SLOW line is last" grep -Eq '^SLOW: [0-9]+m[0-9]+s over the ' <(tail -1 <<<"$out")
rm -rf $SCR/tc-all.*(N)

# --- failure
FROOT="$SCR/froot"; mkroot $FROOT; stub $FROOT tools/tests/test_bad.zsh 0.1 1
ROOT_SAVE=$ROOT; ROOT=$FROOT
rm -rf $SCR/st/test-logs
run zsh $ALL -j 4
ROOT=$ROOT_SAVE
# mutation: exit 0 on failure, or list no names → fails
check "fail: verdict FAIL 1/13: zsh/test_bad.zsh" grep -q '^FAIL 1/13: zsh/test_bad.zsh$' <<<"$out"
check "fail: verdict is the last line" [ "$(tail -1 <<<"$out" | cut -c1-4)" = FAIL ]
check "fail: exit 1" [ $rc -eq 1 ]
check "fail: FAIL <job> (<s>s) <kept log> line" grep -Eq "^FAIL zsh/test_bad.zsh \\([0-9]+s\\) $SCR/st/test-logs/[0-9T]+-[0-9]+/zsh/test_bad.zsh.log\$" <<<"$out"
# --- D3: the failed job's full log survives at the path its FAIL line names; a passing job keeps none
kp=$(sed -n 's/^FAIL zsh\/test_bad.zsh ([0-9]*s) //p' <<<"$out")
# mutation: drop the keep_log call → no path on the FAIL line and no file, these fail
check "kept log: the FAIL line names a file under \$TC_STATE/test-logs" [ -n "$kp" -a "${kp#$SCR/st/test-logs/}" != "$kp" -a -f "$kp" ]
check "kept log: the whole log, longer than 30 lines (noise 1 and LAST-LINE)" [ -n "$(grep -x 'noise 1' "$kp" 2>/dev/null)" -a "$(grep -cx LAST-LINE "$kp" 2>/dev/null)" = 1 -a "$(wc -l < "$kp" | tr -d ' ')" -gt 30 ]
nk=$(find $SCR/st/test-logs -name '*.log' | wc -l | tr -d ' ')
check "kept log: one log kept for 13 jobs, none for the 12 passing ones (found $nk)" [ "$nk" = 1 ]
# mutation: print the whole log, or none → LAST-LINE missing / "noise 1" present
check "fail: failed log tail printed (last line present)" grep -q '^LAST-LINE$' <<<"$out"
check "fail: only the last 30 lines (noise 1 absent, noise 12 present)" [ -n "$(grep -x 'noise 12' <<<"$out")" -a -z "$(grep -x 'noise 11' <<<"$out")" ]
dk=$(sed -n 's/^run dir kept: //p' <<<"$out")
# mutation: remove the run dir on failure too → fails
check "fail: run dir kept and its path printed" [ -n "$dk" -a -d "$dk" -a -f "$dk/zsh/test_bad.zsh.log" ]
rm -rf $SCR/tc-all.*(N)

# --- D3: kept runs older than 7 days are pruned when a run starts
mkdir -p $SCR/st/test-logs/old-run $SCR/st/test-logs/new-run; touch -t 202001010000 $SCR/st/test-logs/old-run
run zsh $ALL --suite hooks
# mutation: drop the find … -mtime +7 prune → old-run stays
check "kept log: a run dir older than 7 days is pruned, a fresh one stays" [ ! -e $SCR/st/test-logs/old-run -a -d $SCR/st/test-logs/new-run ]
rm -rf $SCR/tc-all.*(N)

# --- D11: --job runs only the named jobs, serially; an unknown name exits 2; no timings rewrite
run zsh $ALL --job zsh/test_z1.zsh
# mutation: ignore --job → every stub starts
check "--job: only that job ran" [ "$(slog)" = "test_z1.zsh " ]
check "--job: verdict ALL PASS 1 jobs" grep -q '^ALL PASS 1 jobs' <<<"$out"
run zsh $ALL --job board/test_slow --job=zsh/test_z2.zsh -j 8
maxc=$(awk '$1=="S"{r++; if(r>m)m=r} $1=="E"{r--} END{print m+0}' "$STUB_LOG")
# mutation: keep -j for --job runs (drop serial=1) → both start together, max 2
check "--job twice: both ran, in the order given" [ "$(slog)" = "test_slow.py test_z2.zsh " ]
check "--job twice: one at a time" [ "$maxc" -eq 1 ]
run zsh $ALL --job zsh/nope.zsh
# mutation: skip an unknown name instead of exiting → rc 0 (no jobs) or 2 for the wrong reason; the message check fails
unk() { [ $rc -eq 2 -a ! -s "$STUB_LOG" ] && grep -q "unknown job 'zsh/nope.zsh'" <<<"$out" }
check "--job unknown: exit 2, nothing ran, the name is in the message" unk
printf 'bogus\t99\n' > $SCR/st/test-timings.tsv; cp $SCR/st/test-timings.tsv $SCR/st/before
run zsh $ALL --job zsh/test_z1.zsh
# mutation: rewrite the timings after a --job run → file differs
check "--job: timings not rewritten" cmp -s $SCR/st/test-timings.tsv $SCR/st/before
rm -rf $SCR/tc-all.*(N)

# --- M2: a non-numeric -j is a usage error
run zsh $ALL -j abc
# mutation: ignore a bad -j (fall back to the cpu count) → rc 0 and the jobs run
check "-j abc: usage error, exit 2, nothing ran" [ $rc -eq 2 -a ! -s "$STUB_LOG" ]

# --- I2: a bare -j (no value) is a usage error, not an endless loop
: > "$STUB_LOG"
env TC_TEST_ROOT="$ROOT" TMPDIR="$SCR" TC_STATE="$SCR/st" zsh $ALL -j > $SCR/bare.out 2>&1 &
bp=$!
bgone() { ! kill -0 $bp 2>/dev/null }
tt_wait 5 bgone
if kill -0 $bp 2>/dev/null; then bdead=0; kill $bp; else bdead=1; fi
wait $bp 2>/dev/null; brc=$?
# mutation: "-j) jn=$2; shift 2" without a value check → shift fails, the loop never ends (killed after 5 s)
bareok() { [ $bdead -eq 1 -a $brc -eq 2 -a ! -s "$STUB_LOG" ] && grep -q 'needs a' $SCR/bare.out }
check "bare -j: exits 2 within 5 s with a usage message, nothing ran" bareok
rm -rf $SCR/tc-all.*(N)

# --- M5: nproc fallback, with sysctl failing and nproc printing 1 (PATH stubs): concurrency must be 1
mkdir -p $SCR/bin; printf '#!/bin/sh\nexit 1\n' > $SCR/bin/sysctl; printf '#!/bin/sh\necho 1\n' > $SCR/bin/nproc; chmod +x $SCR/bin/*
: > "$STUB_LOG"; out=$(env PATH="$SCR/bin:$PATH" TC_TEST_ROOT="$ROOT" TMPDIR="$SCR" TC_STATE="$SCR/st" zsh $ALL 2>&1); rc=$?
maxc=$(awk '$1=="S"{r++; if(r>m)m=r} $1=="E"{r--} END{print m+0}' "$STUB_LOG")
# mutation: drop the nproc fallback (or ignore the sysctl failure) → the default job count is 4 and the max is above 1
check "nproc fallback: sysctl fails, nproc says 1 → one job at a time" [ $maxc -eq 1 -a $rc -eq 0 ]
rm -rf $SCR/tc-all.*(N)

# --- Important 1: TERM to the runner kills every job's whole process tree
KROOT="$SCR/kroot"; mkdir -p $KROOT/tools/tests
for n in 1 2 3; do cat > $KROOT/tools/tests/test_hang$n.zsh <<STUBEND
echo \$\$ >> "$SCR/pids"
sleep 60 &
echo \$! >> "$SCR/pids"
wait
STUBEND
done
: > $SCR/pids
env TC_TEST_ROOT="$KROOT" TMPDIR="$SCR" TC_STATE="$SCR/st" zsh $ALL -j 3 > $SCR/term.out 2>&1 &
rp=$!
pids_n() { [ "$(wc -l < $SCR/pids | tr -d ' ')" -ge 6 ] }
tt_wait 10 pids_n
kill -TERM $rp; wait $rp 2>/dev/null
sleep 0.5
alive=0; for p in $(<$SCR/pids); do kill -0 $p 2>/dev/null && { alive=$((alive+1)); kill $p 2>/dev/null }; done   # by PID: only processes this test started
# mutation: kill only the job subshells (kill $(jobs -p)) → the stub shells and their sleep children stay alive
check "TERM to the runner: no job process (shell or child) is left alive" [ "$(wc -l < $SCR/pids | tr -d ' ')" -ge 6 -a $alive -eq 0 ]
rm -rf $SCR/tc-all.*(N)

# --- I1: an interrupt signals only jobs still running. A finished job leaves a straggler in its process group (its pgid is
# still the pid in <name>.pid); the runner must not signal that group, since a finished pid can be reused by something else.
IROOT="$SCR/iroot"; mkdir -p $IROOT/tools/tests
cat > $IROOT/tools/tests/test_fin.zsh <<STUBEND
sleep 60 &
echo \$! >> "$SCR/ipids_fin"
STUBEND
cat > $IROOT/tools/tests/test_run.zsh <<STUBEND
echo \$\$ >> "$SCR/ipids_run"
sleep 60 &
echo \$! >> "$SCR/ipids_run"
wait
STUBEND
: > $SCR/ipids_fin; : > $SCR/ipids_run
env TC_TEST_ROOT="$IROOT" TMPDIR="$SCR" TC_STATE="$SCR/st" zsh $ALL -j 2 > $SCR/int.out 2>&1 &
ip=$!
fin_done() { [ -s $SCR/ipids_fin -a "$(wc -l < $SCR/ipids_run | tr -d ' ')" -ge 2 ] && ls $SCR/tc-all.*/zsh/test_fin.zsh.res >/dev/null 2>&1 }
tt_wait 10 fin_done
fin_sp=$(<$SCR/ipids_fin)
kill -TERM $ip; wait $ip 2>/dev/null
sleep 0.5
finalive=0; kill -0 $fin_sp 2>/dev/null && finalive=1
runalive=0; for p in $(<$SCR/ipids_run); do kill -0 $p 2>/dev/null && runalive=$((runalive+1)); done
for p in $(<$SCR/ipids_fin) $(<$SCR/ipids_run); do kill $p 2>/dev/null; done   # by PID: only processes this test started
# mutation: signal every job's group, finished or not → the finished job's straggler dies (finalive=0)
check "interrupt: a finished job's process group is not signalled" [ $finalive -eq 1 ]
check "interrupt: the still-running job's tree is gone" [ $runalive -eq 0 ]
# mutation: print progress only in the summary → the interrupted run names nothing
check "interrupt: the output names the finished job and, with no end line, the running one" eval 'grep -Eq "^end zsh/test_fin\.zsh " $SCR/int.out && grep -qx "start zsh/test_run.zsh" $SCR/int.out && ! grep -q "^end zsh/test_run" $SCR/int.out'
rm -rf $SCR/tc-all.*(N)

# --- I3: a job that ignores INT and TERM is KILLed, after a grace period, in under 5 s in total
SROOT="$SCR/sroot"; mkdir -p $SROOT/tools/tests
cat > $SROOT/tools/tests/test_stub.zsh <<STUBEND
trap '' INT TERM
echo \$\$ >> "$SCR/spids"
while :; do sleep 0.2; done
STUBEND
: > $SCR/spids
env TC_TEST_ROOT="$SROOT" TMPDIR="$SCR" TC_STATE="$SCR/st" zsh $ALL -j 1 > $SCR/stub.out 2>&1 &
sp=$!
sp_n() { [ -s $SCR/spids ] }
tt_wait 10 sp_n
sleep 0.3; s0=$EPOCHREALTIME
kill -TERM $sp; wait $sp 2>/dev/null; src=$?
selapsed=$(( EPOCHREALTIME - s0 ))
sleep 0.2
salive=0; for p in $(<$SCR/spids); do kill -0 $p 2>/dev/null && { salive=1; kill -KILL $p 2>/dev/null }; done
# mutation: no KILL step → the stub survives; a 0.3 s gap → fine here, but no polling loop leaves it alive for the full 3 s (>5 s total)
(( selapsed < 8 )) || print -u2 "kill-check: elapsed=$selapsed alive=$salive rc=$src"
check "interrupt: a job ignoring INT and TERM is KILLed, runner exits 130 in under 8 s" [ $salive -eq 0 -a $src -eq 130 -a $(( selapsed < 8 )) -eq 1 ]
rm -rf $SCR/tc-all.*(N)

# a job that needs 1 s to wind down after TERM gets to finish (the old 0.3 s gap KILLed it first)
cat > $SROOT/tools/tests/test_stub.zsh <<STUBEND
trap '' INT
trap 'sleep 1; echo clean >> "$SCR/sclean"; exit 0' TERM
echo \$\$ >> "$SCR/spids"
while :; do sleep 0.2; done
STUBEND
: > $SCR/spids; : > $SCR/sclean
env TC_TEST_ROOT="$SROOT" TMPDIR="$SCR" TC_STATE="$SCR/st" zsh $ALL -j 1 > $SCR/stub.out 2>&1 &
sp=$!
tt_wait 10 sp_n
sleep 0.3
kill -TERM $sp; wait $sp 2>/dev/null
sleep 0.2
for p in $(<$SCR/spids); do kill -KILL $p 2>/dev/null; done
# mutation: KILL 0.3 s after TERM → the job dies before it writes "clean"
check "interrupt: a job that winds down within the grace period is not KILLed early" [ -s $SCR/sclean ]
rm -rf $SCR/tc-all.*(N)

# --- scratch tmux servers: each job gets TMUX_TMPDIR=<per-run socket root>/<n>; an interrupt sweeps the servers under that root
# and sends TERM only (INT is ignored by jobs and was useless). tmux ignores TMPDIR, so the root is its own short /tmp dir.
OUTD="$(mktemp -d /tmp/tcso.XXXXXX)"   # short path: a unix socket path is limited to 104 bytes, $SCR is under a long TMPDIR
# the stub's server is killed by its socket (never by a name pattern: that could match other sessions' processes)
trap '[ -n "$sk" ] && tmux -S "$sk" kill-server 2>/dev/null; tmux -S "$OUTD/outside.sock" kill-server 2>/dev/null; rm -rf "$SCR" "$OUTD"; tt_teardown' EXIT INT TERM
WROOT="$SCR/wroot"; mkdir -p $WROOT/tools/tests
cat > $WROOT/tools/tests/test_sweep.zsh <<STUBEND
tmux -f /dev/null -L stub-$$ new-session -d 'sleep 600'
tmux -L stub-$$ display -p '#{socket_path}' > "$SCR/sweep.sock"
trap 'echo TERM >> "$SCR/sweep.sigs"; exit 143' TERM
trap '' INT
while :; do sleep 0.2; done
STUBEND
tmux -f /dev/null -S "$OUTD/outside.sock" new-session -d 'sleep 60'
rm -f $SCR/sweep.sock; : > $SCR/sweep.sigs
env TC_TEST_ROOT="$WROOT" TMPDIR="$SCR" TC_STATE="$SCR/st" zsh $ALL -j 1 > $SCR/sweep.out 2>&1 &
wp=$!
sock_up() { [ -s $SCR/sweep.sock ] }
tt_wait 10 sock_up
sk="$(<$SCR/sweep.sock)"
tmux -S "$sk" has-session 2>/dev/null && sw_before=1 || sw_before=0
kill -TERM $wp; wait $wp 2>/dev/null; wrc=$?
sk_gone() { ! tmux -S "$sk" has-session 2>/dev/null }
tt_wait 5 sk_gone
sk_gone && sw_gone=1 || sw_gone=0
tmux -S "$OUTD/outside.sock" has-session 2>/dev/null && out_alive=1 || out_alive=0
sleep 0.3
sw_procs=$(pgrep -f "tmux -f /dev/null -L stub-$$ " | wc -l | tr -d ' ')
# mutation: remove the kill-server sweep from the trap → the stub's server survives
check "sweep: the job's scratch tmux server was running before the interrupt" [ $sw_before -eq 1 ]
check "sweep: within 5 s of TERM the scratch server is gone, runner exits 130" [ $sw_gone -eq 1 -a $wrc -eq 130 ]
check "sweep: no tmux process for the stub socket remains" [ "$sw_procs" = 0 ]
# mutation: sweep every tmux server on the box (not only the socket root) → the outside server dies
check "scope: a scratch server outside the socket root survives the interrupt" [ $out_alive -eq 1 ]
tmux -S "$OUTD/outside.sock" kill-server 2>/dev/null
# mutation: put back "for p in $pids; do kill -INT -- -$p; done" in killjobs → the source check fails
# (INT is not observable inside a job: jobs inherit SIGINT ignored, so the no-INT half is a source check)
check "no-INT: the job's TERM trap ran exactly once" [ "$(grep -c '^TERM$' $SCR/sweep.sigs)" = 1 ]
kj_int=$(awk '/^killjobs\(\) \{/{f=1} f{print} f&&/^\}/{exit}' "$ALL" | grep -c -- '-INT')
kj_len=$(awk '/^killjobs\(\) \{/{f=1} f{print} f&&/^\}/{exit}' "$ALL" | wc -l | tr -d ' ')
check "no-INT: killjobs body (found, $kj_len lines) has no -INT" [ $kj_len -gt 5 -a $kj_int -eq 0 ]
rm -rf $SCR/tc-all.*(N)

# env case: the job's TMUX_TMPDIR is /tmp/tcs.*/<n>, an existing directory, and a normal run leaves no root behind
EROOT="$SCR/eroot"; mkdir -p $EROOT/tools/tests
cat > $EROOT/tools/tests/test_envt.zsh <<STUBEND
echo "\$TMUX_TMPDIR" > "$SCR/env.tt"
[ -d "\$TMUX_TMPDIR" ] && echo dir > "$SCR/env.dir"
exit 0
STUBEND
rm -f $SCR/env.tt $SCR/env.dir
env TC_TEST_ROOT="$EROOT" TMPDIR="$SCR" TC_STATE="$SCR/st" zsh $ALL -j 1 > $SCR/env.out 2>&1; erc=$?
envroot="$(<$SCR/env.tt)"; envroot="${envroot:h}"   # this run's own root: other runs' /tmp/tcs.* dirs are not ours to judge
# mutation: leave TMUX_TMPDIR unset, or put it under TMPDIR → pattern fails; skip the final rm -rf of the root → a new /tmp/tcs.* stays
envpat() { [[ "$(<$SCR/env.tt)" == /tmp/tcs.*/<1-> && -f $SCR/env.dir ]] }
check "env: job TMUX_TMPDIR is /tmp/tcs.*/<n> and exists" envpat
check "env: normal run exits 0 and removes its socket root" [ $erc -eq 0 -a -n "$envroot" -a ! -e "$envroot" ]
rm -rf $SCR/tc-all.*(N)

# --- M1: a job subshell killed without writing its .res must not hang the runner
DROOT="$SCR/droot"; mkdir -p $DROOT/tools/tests
cat > $DROOT/tools/tests/test_die.zsh <<STUBEND
sleep 0.3
rd=\${TMPDIR%/tmp/*}
cp=\$(cat \$rd/zsh/test_die.zsh.pid)
kill -9 \$(ps -o ppid= -p \$cp)
sleep 2
STUBEND
env TC_TEST_ROOT="$DROOT" TMPDIR="$SCR" TC_STATE="$SCR/st" zsh $ALL > $SCR/die.out 2>&1 &
dp=$!
gone() { ! kill -0 $dp 2>/dev/null }
tt_wait 20 gone
if kill -0 $dp 2>/dev/null; then dead=0; kill $dp; else dead=1; fi
wait $dp 2>/dev/null; drc=$?
# mutation: drop the dead-PID check in reap → the runner waits forever (killed here after 20 s)
dieok() { [ $dead -eq 1 -a $drc -eq 1 ] && grep -q '^FAIL 1/1: zsh/test_die.zsh$' $SCR/die.out }
check "dead job subshell: runner finishes and reports FAIL 1/1" dieok
rm -rf $SCR/tc-all.*(N)

# --- two failing jobs: the verdict names both (the failed-job list is indexed by two numbers)
F2ROOT="$SCR/f2root"; mkroot $F2ROOT; stub $F2ROOT tools/tests/test_bad.zsh 0.1 1; stub $F2ROOT tools/tests/test_bad2.zsh 0.1 1
ROOT_SAVE=$ROOT; ROOT=$F2ROOT
run zsh $ALL -j 4
ROOT=$ROOT_SAVE
# mutation: index the job names with the failed list ("J_name[$failed]") → bad math expression, no verdict
check "two failures: exit 1" [ $rc -eq 1 ]
check "two failures: verdict FAIL 2/14 names both" grep -q '^FAIL 2/14: zsh/test_bad.zsh, zsh/test_bad2.zsh$' <<<"$out"
rm -rf $SCR/tc-all.*(N)

# --- history: one line per finished run in <TC_STATE>/tests/history.jsonl (isolated: TC_STATE and HOME are scratch dirs)
HROOT="$SCR/hroot"; mkroot $HROOT
git -C $HROOT init -q && git -C $HROOT add -A && git -C $HROOT -c user.name=t -c user.email=t@t commit -q -m one
HHEAD="$(git -C $HROOT rev-parse HEAD)"
HST="$SCR/hst"; HF="$HST/tests/history.jsonl"
hrun() {   # hrun <root> <args…>: run the runner on <root> against the history state dir; $out, $rc
  local r=$1; shift; : > "$STUB_LOG"; out=$(env TC_TEST_ROOT="$r" TMPDIR="$SCR" TC_STATE="$HST" HOME="$SCR/home" "$@" 2>&1); rc=$?
}
hq() {   # hq <python expr over d = last parsed history line> → prints it
  python3 -I -c 'import json,sys; L=[json.loads(x) for x in open(sys.argv[1])]; d=L[-1]; print(eval(sys.argv[2]))' "$HF" "$1"
}
rm -rf $HST
hrun $HROOT zsh $ALL -j 4
# mutation: drop the history write → "history: full run appends one line" fails
check "history: full run appends one line" [ "$(wc -l < $HF 2>/dev/null | tr -d ' ')" = 1 ]
check "history: full true" [ "$(hq 'd["full"]')" = True ]
check "history: all 12 jobs as [rc, secs]" [ "$(hq 'len(d["jobs"]) == 12 and d["jobs"]["zsh/test_z1.zsh"][0] == 0 and isinstance(d["jobs"]["zsh/test_z1.zsh"][1], float)')" = True ]
check "history: head is the fake root HEAD, dirty false" [ "$(hq 'd["head"]')" = "$HHEAD" -a "$(hq 'd["dirty"]')" = False ]
check "history: root is the abs root and ts an int" [ "$(hq 'd["root"]')" = "$HROOT" -a "$(hq 'type(d["ts"]) is int')" = True ]
# mutation: record full as always true → "--suite run appends full false" fails
hrun $HROOT zsh $ALL --suite board -j 4
check "history: --suite board run appends full false" [ "$(wc -l < $HF | tr -d ' ')" = 2 -a "$(hq 'd["full"]')" = False ]
check "history: --suite run lists only board jobs" [ "$(hq 'sorted(d["jobs"]) == ["board/test_mid","board/test_quick","board/test_slow"]')" = True ]
# dirty: a tracked file edited
print -r -- "# edit" >> $HROOT/tools/tests/test_z1.zsh
hrun $HROOT zsh $ALL --suite hooks -j 4
# mutation: never compute dirty (always false) → fails
check "history: tracked edit → dirty true" [ "$(hq 'd["dirty"]')" = True ]
git -C $HROOT checkout -q -- tools/tests/test_z1.zsh
# failing job on the FAIL exit path
FROOT="$SCR/hfroot"; mkroot $FROOT; stub $FROOT tools/tests/test_bad.zsh 0.1 3
hrun $FROOT zsh $ALL -j 4
# mutation: write the history only on the ALL PASS path → no line, this fails
check "history: FAIL exit path still writes its line, with the job's rc 3" [ $rc -eq 1 -a "$(hq 'd["jobs"]["zsh/test_bad.zsh"][0]')" = 3 -a "$(hq 'd["jobs"]["zsh/test_z1.zsh"][0]')" = 0 ]
# non-git root
hrun $ROOT zsh $ALL --suite hooks -j 4
# mutation: write the literal string "" or "None" for a missing head → fails
check "history: non-git root writes head null" [ "$(hq 'd["head"]')" = None ]
# trimming
python3 -I -c 'import json, sys
with open(sys.argv[1], "w") as f:
    for i in range(2001): f.write(json.dumps({"n": i}) + "\n")' "$HF"
hrun $HROOT zsh $ALL --suite hooks -j 4
# mutation: no cut, or keep 1500 including the new one → count is 2002 / 1500
check "history: 2001 lines cut to 1500 plus the new one" [ "$(wc -l < $HF | tr -d ' ')" = 1501 -a "$(head -1 $HF)" = '{"n": 501}' ]
python3 -I -c 'import sys; open(sys.argv[1],"w").write("{}\n"*1999)' "$HF"
hrun $HROOT zsh $ALL --suite hooks -j 4
check "history: 2000 lines stay (no cut at the limit)" [ "$(wc -l < $HF | tr -d ' ')" = 2000 ]
# write failure never changes the exit code
rm -rf $HST; mkdir -p $HST; : > $HST/tests
hrun $HROOT zsh $ALL --suite hooks -j 4
# mutation: let a failed history write abort (set -e style / exit 1) → rc is not 0
check "history: unwritable history dir keeps exit 0 and prints one history: line" [ $rc -eq 0 -a "$(grep -c '^all.zsh: history: ' <<<"$out")" = 1 ]
check "history: verdict still last line when the write failed" [ "$(tail -1 <<<"$out" | cut -c1-8)" = "ALL PASS" ]
# interrupted run writes nothing
rm -rf $HST
env TC_TEST_ROOT="$ROOT" TMPDIR="$SCR" TC_STATE="$HST" HOME="$SCR/home" zsh $ALL -j 1 > $SCR/hint.out 2>&1 &
hp=$!; sleep 1; kill -INT $hp 2>/dev/null; kill -TERM $hp 2>/dev/null; wait $hp 2>/dev/null
# mutation: write the history before the INT trap exits (e.g. in the trap) → file exists
check "history: interrupted run writes no history" [ ! -e $HF ]
# default path: TC_STATE unset (the earlier default-path run) → $HOME/.local/state/agent-board/tests/history.jsonl, here a scratch HOME
# mutation: hard-code another base (e.g. TMPDIR) → the scratch HOME has no file
check "history: default path is \$HOME/.local/state/agent-board/tests/history.jsonl" [ -s "$SCR/home/.local/state/agent-board/tests/history.jsonl" ]
rm -rf $SCR/tc-all.*(N)

# --- --tier fast: only files with a "tier: fast" header; quarantine: files run but never gate
ROOT2="$SCR/root2"
stub $ROOT2 board/tests/test_f1.py 0.1 0 'tier: fast'
stub $ROOT2 tools/tests/test_f2.zsh 0.1 0 'tier: fast'
stub $ROOT2 tools/tests/test_heavy.zsh 0.1 0
stub $ROOT2 tools/tests/test_q.zsh 0.1 1 'quarantine: 2026-12-04 flaky'
run2() { local r=$1; shift; local ROOT=$r; run "$@" }   # run2 <root> <command…>: run on another root
names() { slog | tr ' ' '\n' | grep -v '^$' | LC_ALL=C sort | tr '\n' ' ' }   # started jobs, sorted
run2 $ROOT2 zsh $ALL --tier fast
# mutation: ignore --tier → test_heavy.zsh and test_q.zsh start
check "tier fast: only the tier: fast files ran" [ "$(names)" = "test_f1.py test_f2.zsh " ]
check "tier fast: verdict ALL PASS 2 jobs is the last line" grep -Eq '^ALL PASS 2 jobs in ' <(tail -1 <<<"$out")
check "tier fast: exit 0, no SLOW and no QUARANTINED line" [ $rc -eq 0 -a -z "$(grep -E '^(SLOW|QUARANTINED)' <<<"$out")" ]
run2 $ROOT2 zsh $ALL
# mutation: count the quarantined rc in failed → rc 1, verdict FAIL
check "quarantine, full run: QUARANTINED zsh/test_q.zsh rc=1" grep -qx 'QUARANTINED zsh/test_q.zsh rc=1' <<<"$out"
check "quarantine, full run: verdict ALL PASS 4 jobs, exit 0" [ $rc -eq 0 -a "$(tail -1 <<<"$out" | cut -c1-15)" = "ALL PASS 4 jobs" ]
check "quarantine, full run: no FAIL line" [ -z "$(grep '^FAIL' <<<"$out")" ]
run2 $ROOT2 zsh $ALL --list --tier fast
# mutation: --list ignores --tier → 4 lines
check "--list --tier fast: exactly the 2 fast jobs, nothing ran" [ "$(cut -f1 <<<"$out" | tr '\n' ' ')" = "board/test_f1 zsh/test_f2.zsh " -a ! -s "$STUB_LOG" ]
run2 $ROOT2 zsh $ALL --tier=fast --job zsh/test_f2.zsh
check "--tier=fast --job: a job in the fast set runs alone" [ $rc -eq 0 -a "$(slog)" = "test_f2.zsh " ]
run2 $ROOT2 zsh $ALL --tier fast --job zsh/test_heavy.zsh
check "--tier fast --job outside the fast set: exit 2 as unknown, nothing ran" [ $rc -eq 2 -a ! -s "$STUB_LOG" -a -n "$(grep "unknown job 'zsh/test_heavy.zsh'" <<<"$out")" ]
tierbad() { [ $rc -eq 2 -a ! -s "$STUB_LOG" -a "$(wc -l <<<"$out" | tr -d ' ')" = 1 ] && grep -q -- '--tier' <<<"$out" && ! grep -q '^usage' <<<"$out" }
run2 $ROOT2 zsh $ALL --tier bogus
# mutation: accept any value → the jobs run
check "--tier bogus: exit 2, one line, nothing ran" tierbad
run2 $ROOT2 zsh $ALL --tier=
check "--tier= (empty): exit 2, one line, nothing ran" tierbad
run2 $ROOT2 zsh $ALL --tier
check "bare --tier: exit 2, one line, nothing ran" tierbad
# fast mode: timings untouched, history line written with full false
mkdir -p $SCR/st; printf 'bogus\t99\n' > $SCR/st/test-timings.tsv; cp $SCR/st/test-timings.tsv $SCR/st/before
rm -rf $SCR/st/tests
run2 $ROOT2 zsh $ALL --tier fast
# mutation: treat a fast run as a full run → timings rewritten, full true
check "tier fast: timings not rewritten" cmp -s $SCR/st/test-timings.tsv $SCR/st/before
check "tier fast: one history line, full false" [ "$(wc -l < $SCR/st/tests/history.jsonl | tr -d ' ')" = 1 -a "$(grep -c '"full": false' $SCR/st/tests/history.jsonl)" = 1 ]
rm -rf $SCR/tc-all.*(N)

# a header past line 5 does not count; skills and statusline are never fast, tagged or not
LROOT="$SCR/lroot"; stub $LROOT tools/tests/test_late.zsh 0.1 0 $'a\n#\n#\n#\n#\n# tier: fast'
stub $LROOT claude/skills/docs-compose/tests/test_s.py 0.1 0 'tier: fast'
stub $LROOT claude/statusline/tests/test_st.py 0.1 0 'tier: fast'
stub $LROOT tools/tests/test_heavy.zsh 0.1 0
run2 $LROOT zsh $ALL --tier fast
# mutation: keep the "no jobs" exit 2 → rc 2; grep the whole file → test_late runs
check "empty fast tier: ALL PASS 0 jobs in 0m0s, exit 0, nothing ran" [ $rc -eq 0 -a "$out" = "ALL PASS 0 jobs in 0m0s" -a ! -s "$STUB_LOG" ]
check "empty fast tier: no run dir and no socket root left" [ -z "$(print -l $SCR/tc-all.*(N))" ]

# a quarantined job: passing prints nothing extra; a real failure beside a quarantined one still gates; hooks too
QROOT="$SCR/qroot"
stub $QROOT tools/tests/test_qok.zsh 0.1 0 'quarantine: 2026-12-04 flaky'
stub $QROOT claude/hooks/tests/test-q.sh 0.1 7 $'tier: fast\n# quarantine: 2026-12-04 flaky'
run2 $QROOT zsh $ALL
check "quarantine pass: nothing extra printed for it" [ $rc -eq 0 -a -z "$(grep 'QUARANTINED zsh/test_qok' <<<"$out")" ]
run2 $QROOT zsh $ALL --tier fast
# mutation: apply quarantine only without --tier → FAIL, rc 1
check "quarantine under --tier fast: QUARANTINED hooks/test-q.sh rc=7, exit 0" [ $rc -eq 0 -a -n "$(grep -x 'QUARANTINED hooks/test-q.sh rc=7' <<<"$out")" ]
stub $QROOT tools/tests/test_bad.zsh 0.1 1
run2 $QROOT zsh $ALL
check "quarantine beside a real failure: FAIL 1/3 names only the real one" [ $rc -eq 1 -a "$(tail -1 <<<"$out")" = "FAIL 1/3: zsh/test_bad.zsh" ]
rm -rf $SCR/tc-all.*(N)

# --- fast-tier time limits: 2 s per job, SLOW lines before the verdict, exit 1 only with TC_FAST_STRICT=1
WSROOT="$SCR/wsroot"; stub $WSROOT tools/tests/test_slow_f.zsh 2.5 0 'tier: fast'
run2 $WSROOT env -u TC_FAST_STRICT TC_TEST_BUDGET=0 zsh $ALL --tier fast
# mutation: drop the per-job check → no SLOW line; keep the budget block in fast mode → rc 4
check "slow: SLOW: zsh/test_slow_f.zsh <n>s over 2s" grep -Eq '^SLOW: zsh/test_slow_f\.zsh [0-9.]+s over 2s$' <<<"$out"
check "slow: exit 0 without strict, never 4 (budget 0)" [ $rc -eq 0 ]
check "slow: verdict stays the last line" grep -Eq '^ALL PASS 1 jobs in ' <(tail -1 <<<"$out")
run2 $WSROOT env TC_FAST_STRICT=1 TC_TEST_BUDGET=0 zsh $ALL --tier fast
# mutation: drop the strict branch → rc 0
check "slow strict: exit 1, SLOW line, verdict last" [ $rc -eq 1 -a -n "$(grep '^SLOW: zsh/test_slow_f' <<<"$out")" -a "$(tail -1 <<<"$out" | cut -c1-8)" = "ALL PASS" ]
run2 $WSROOT env TC_FAST_STRICT=1 zsh $ALL
check "slow: no SLOW line and no strict exit without --tier" [ $rc -eq 0 -a -z "$(grep '^SLOW' <<<"$out")" ]
stub $WSROOT tools/tests/test_slow_f.zsh 2.5 0 $'tier: fast\n# quarantine: 2026-12-04 slow'
run2 $WSROOT env TC_FAST_STRICT=1 zsh $ALL --tier fast
# mutation: let a quarantined job's time gate → rc 1
check "slow quarantined job: SLOW line, but it does not gate even under strict" [ $rc -eq 0 -a -n "$(grep '^SLOW: zsh/test_slow_f' <<<"$out")" ]
rm -rf $SCR/tc-all.*(N)

# --- engine files, run by the real node: // headers; engine-fast over the fast files; quarantined files as their own jobs
ENGROOT="$SCR/engroot"; mkdir -p $ENGROOT/engine/test; print -r -- '{}' > $ENGROOT/engine/package.json
jstub() {   # jstub <root> <file> <sleep ms> <ok 0|1> [header lines]
  { [[ -n $5 ]] && print -r -- "$5"
    print -r -- "const test = require('node:test'), fs = require('fs')"
    print -r -- "test('t', async () => { fs.appendFileSync(process.env.STUB_LOG, 'S $2\\n'); await new Promise(r => setTimeout(r, $3)); if (!$4) throw new Error('red') })"
  } > "$1/engine/test/$2"
}
jstub $ENGROOT a.test.js 10 1 '// tier: fast'
jstub $ENGROOT b.test.js 10 0 $'// tier: fast\n// quarantine: 2026-12-04 flaky'
jstub $ENGROOT c.test.js 10 1
jstub $ENGROOT d.test.js 10 0 '// quarantine: 2026-12-04 flaky'
run2 $ENGROOT zsh $ALL
# mutation: leave the quarantined files in the engine job → FAIL engine
check "engine full: engine + one job per quarantined file, exit 0" [ $rc -eq 0 -a "$(tail -1 <<<"$out" | cut -c1-15)" = "ALL PASS 3 jobs" ]
check "engine full: QUARANTINED engine/b.test.js and engine/d.test.js" [ "$(grep '^QUARANTINED' <<<"$out" | tr '\n' ' ')" = "QUARANTINED engine/b.test.js rc=1 QUARANTINED engine/d.test.js rc=1 " ]
check "engine full: each file ran exactly once" [ "$(names)" = "a.test.js b.test.js c.test.js d.test.js " ]
run2 $ENGROOT zsh $ALL --tier fast
check "engine fast: engine-fast + the quarantined fast file; c and d not run" [ $rc -eq 0 -a "$(names)" = "a.test.js b.test.js " -a "$(tail -1 <<<"$out" | cut -c1-15)" = "ALL PASS 2 jobs" ]
run2 $ENGROOT zsh $ALL --list --tier fast
check "engine fast --list: engine-fast runs only a.test.js" grep -qx "engine-fast	cd engine && node --test --test-timeout=600000 test/a.test.js" <<<"$out"
run2 $ENGROOT zsh $ALL --list
# mutation: drop --test-timeout from a job command → a stuck engine file is never failed and named
check "engine full --list: engine and quarantined jobs carry the test timeout" [ "$(grep -c $'^engine.*\tcd engine && node --test --test-timeout=600000 ' <<<"$out")" = 3 ]
# engine-fast limit is 2 s per file: one 2.5 s file among two (limit 4 s) is not slow; alone (limit 2 s) it is
E2ROOT="$SCR/e2root"; mkdir -p $E2ROOT/engine/test; print -r -- '{}' > $E2ROOT/engine/package.json
jstub $E2ROOT a.test.js 2500 1 '// tier: fast'
jstub $E2ROOT b.test.js 10 1 '// tier: fast'
run2 $E2ROOT env TC_FAST_STRICT=1 zsh $ALL --tier fast
# mutation: a flat 2 s limit for engine-fast → SLOW, rc 1
check "engine-fast limit: 2 files, 2.5 s is within 4 s" [ $rc -eq 0 -a -z "$(grep '^SLOW' <<<"$out")" ]
rm $E2ROOT/engine/test/b.test.js
run2 $E2ROOT env TC_FAST_STRICT=1 zsh $ALL --tier fast
check "engine-fast limit: 1 file, 2.5 s is over 2 s" [ $rc -eq 1 -a -n "$(grep -E '^SLOW: engine-fast [0-9.]+s over 2s$' <<<"$out")" ]
rm -rf $SCR/tc-all.*(N)

tt_done
