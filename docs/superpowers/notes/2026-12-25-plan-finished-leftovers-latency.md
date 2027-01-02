# plan-finished-leftovers: overview latency

Measured on 2027-01-01: `python3 board/tests/bench_overview.py db5467b8`, base `db5467b8` against this branch at `b2101404`.

What was measured: uncached GETs of the overview on ephemeral boards, one per side, against a scratch tmux server with 5 scratch projects, Discord off. The feed tick's own lead lookups are not in the number.

Unedited output:

```
load average before: 5.82 6.38 5.65
load average after:  5.80 6.34 5.66
base:    median 335 ms, quartiles 317-353 (40 uncached GETs)
changed: median 323 ms, quartiles 302-350 (40 uncached GETs)
verdict: not measurably slower (median of the pairs -23 ms, 35% of the pairs slower)
```
