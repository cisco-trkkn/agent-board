# Nightly jobs use the right repo root

Date: 2026-12-11 · Status: approved (user, Discord 2026-12-11) · Size: small change · From the 2026-12-11 regroup, group 1 (idea 252) and a bug found by context-provenance Task 8.

## Intent

The nightly jobs (dream condense and discover) must read the project they belong to. Today `board/dream.py`'s `live_session_root()` can pick a `_web-*` tmux session that is grouped with the project. One such session's path is `/Users/francisco.ruiz/interiors`, so the jobs read the wrong repo. Seen effects: the usbank-infra condense on 2026-12-09 archived 2 gotchas as stale (`mkdocs.yml gone`, `terraform/.gitlab-ci-tf.yml gone`) although both files exist; the agent-board condense on 2026-12-05 saw 237 cited paths as missing and an empty git log; discover posted 6 interiors findings under agent-board. The stored fallback root (`<project>.dream.json`, `discover/<project>.json`) then keeps the wrong value.

Idea 252 ("discover fails with model timeout") turned out to be two old nights (11-24, 11-25): the first API request stalled ~602 s against a 600 s cap (`RANK_TIMEOUT`, `board/discover.py:24`). Every night since then succeeded. Good calls take 3–29 s. Evidence: `.claude/reports/disc-recon.disc.md`.

## Goals

1. `live_session_root()` skips sessions whose name starts with `_web-` (both jobs use it: `dream.py:73`, `discover.py:330`). Covered by a test with a grouped `_web-*` session that sorts first.
2. Every stored root that points at a repo other than the project's own is corrected: at least `usbank-infra.dream.json` and `discover/usbank-infra.json`; scan all projects' dream and discover state.
3. discover's model timeout goes from 600 s to 900 s, and a timeout keeps whatever partial output exists so the night is not lost entirely.
4. Repair: list every entry a wrong-root run archived as stale or missing, across projects. Restore only entries whose cited files exist in the right root. agent-board can be repaired as part of the run. **Another project's context (usbank-infra) is changed only after the user sees the list and says yes.**

## Non-goals

- S1's lead-only tasks (idea 250) go into the S1 split, not here.
- No change to how discover ranks or files findings (the yield was the wrong root, not the ranking).
- The agent-board 2026-12-05 condense archived 27 entries but marked none stale. Those were size-condensing, so they are not restored unless one was archived for a "missing" path.

## Anti-goals

- A fix that makes a job silently fall back to the stored root when the live root looks wrong. A bad stored root must be corrected, not trusted.
- Touching another project's context or state files without the user's yes (goal 4).

## Approaches

- **A (chosen): skip `_web-*` in `live_session_root()`.** One shared function, one rule, both jobs fixed. `_web-*` sessions are the board's web terminals, never a project's own session.
- B: Require the session name to equal the project name exactly. Stricter, but it breaks projects whose session name differs from the ideas/context name. Rejected.
- C: Drop live detection and use only the stored root. That repeats today's bad stored value. Rejected.

## Left to the builder

The exact scan for wrong stored roots (compare each stored root's git toplevel with the project's registered path), how partial discover output is saved on timeout, and the shape of the repair list (one Markdown table per project: entry, archived date, cited path, exists now).
