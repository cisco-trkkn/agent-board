# Shared-context sources, handoffs from state, observer rules Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every new shared-context entry carries a `src:<id>` whose evidence is kept in `<project>.sources.jsonl` and printed by `tmux-ctl context recall <id>`; the nightly condense keeps and cites ids; the injected copy omits them; `tmux-ctl handoff-state` prints a handoff doc's factual sections from live state; and agent reports follow written observer rules.

**Architecture:** A new `board/context_sources.py` parses a `--source` ref, captures and redacts its excerpt, and owns the sources file; `board/context.py` uses it for `add --source`, `recall`, `show --unsourced` and `lint`. The redactor that spec `2026-12-04-run-watch-bg-windows` adds to `board/overview.py` moves into a small `board/redact.py` (re-exported by `overview`) and gains three patterns plus a multi-line form. `board/dream_check.py` learns the `· src:` grammar and rejects lost or invented ids; `board/dream.py` captures a source for each entry the model adds. A new `board/handoff_state.py` reads the lead's task list (through `planview`), `tmux-ctl engine/awake status`, SDD ledgers and tmux windows.

**Tech Stack:** Python 3.9 stdlib (board), zsh (`bin/tmux-ctl`, `tools/tests/*.zsh` on a scratch tmux server), bash (the SessionStart hook), Markdown rules files.

**Spec:** docs/superpowers/specs/2026-12-04-context-provenance-design.md

**Dependency (hard, merged):** spec `docs/superpowers/specs/2026-12-04-run-watch-bg-windows-design.md` is on `main` (commits ff771aa5, 4c318cbb). This plan builds on its redactor in `board/overview.py` (lines 323-340 at the manifest base): the comment block, the value pattern `_VALUE`, the pattern list `_REDACT` (pairs of compiled regex and replacement, applied in order; four entries: `--token|password|secret=<value>`, `Bearer <value>`, a `…TOKEN|KEY|SECRET|PASS…=<value>` word, and URL userinfo `://user:***@`), and `redact(cmd) -> str`, which applies `_REDACT` to one command line. `overview.redact(…)` is called inside `overview.py` itself and by `board/server.py`, `board/discord_feed.py`, `board/discover_tests.py` and `board/tests/test_watch_runs_fixes.py`.

**Refreshed 2026-12-11** against `main` a0e23416: rebased; `claude/orchestrator.md`'s "Shared project context" is now one paragraph (Task 7 Step 2 rewritten for it); the redactor dependency is merged (Task 1 names its four entries); `tools/tests/all.zsh` has `--tier fast` and `docs/superpowers/engine.json` runs it, so the two new pure-Python test files carry the `# tier: fast` header (A9).

```json:manifest
{"spec": "docs/superpowers/specs/2026-12-04-context-provenance-design.md", "base": "a0e23416f132200e0d40548693098bc5d423aca2",
 "refreshed_from": {"base": "2d481e934f5cfa1a4cc6757af55c6c4b4af0914b", "stale_paths": ["bin/tmux-ctl", "claude/orchestrator.md", "claude/plugin/skills/handoff/SKILL.md", "claude/worker.md", "engine/lib/engine/cli.js", "tools/lib/awake.zsh", "tools/tests/all.zsh"]},
 "depends_on": [{"spec": "docs/superpowers/specs/2026-12-04-run-watch-bg-windows-design.md", "kind": "hard"}],
 "writes": [
  {"path": "board/redact.py", "mode": "create"}, {"path": "board/overview.py", "mode": "modify"},
  {"path": "board/tests/test_redact.py", "mode": "create"},
  {"path": "board/context_sources.py", "mode": "create"}, {"path": "board/tests/test_context_sources.py", "mode": "create"},
  {"path": "board/context.py", "mode": "modify"}, {"path": "board/tests/test_context.py", "mode": "modify"},
  {"path": "bin/tmux-ctl", "mode": "modify"}, {"path": "tools/tests/test_context_cli.zsh", "mode": "create"},
  {"path": "board/dream_check.py", "mode": "modify"}, {"path": "board/dream.py", "mode": "modify"},
  {"path": "claude/dream.md", "mode": "modify"}, {"path": "board/tests/test_dream_check.py", "mode": "modify"},
  {"path": "board/tests/test_dream.py", "mode": "modify"}, {"path": "board/tests/fixtures/dream/claude", "mode": "modify"},
  {"path": "claude/plugin/scripts/context-inject.sh", "mode": "modify"}, {"path": "claude/plugin/scripts/context-recall.sh", "mode": "modify"},
  {"path": "tools/tests/test_context_inject.zsh", "mode": "modify"},
  {"path": "board/handoff_state.py", "mode": "create"}, {"path": "tools/tests/test_handoff_state.zsh", "mode": "create"},
  {"path": "claude/worker.md", "mode": "modify"}, {"path": "claude/orchestrator.md", "mode": "modify"},
  {"path": "claude/plugin/skills/handoff/SKILL.md", "mode": "modify"}],
 "reads": ["board/planview.py", "board/paneclass.py", "board/tests/test_watch_runs_fixes.py", "board/dream_actions.py",
  "tools/tests/lib.zsh", "tools/tests/all.zsh", "engine/lib/engine/cli.js", "tools/lib/awake.zsh"],
 "produces": ["redact.redact_text", "context_sources", "context add --source", "context recall", "context show --unsourced",
  "context lint", "dream report sources", "handoff-state"],
 "consumes": ["overview.redact", "overview._REDACT", "overview._VALUE"],
 "tests": ["board/tests/test_redact.py", "board/tests/test_context_sources.py", "board/tests/test_context.py",
  "tools/tests/test_context_cli.zsh", "board/tests/test_dream_check.py", "board/tests/test_dream.py",
  "tools/tests/test_context_inject.zsh", "tools/tests/test_handoff_state.zsh"]}
```

## Global Constraints

- **Entry grammar** (spec "Decisions"): `- <fact> (files: …) · YYYY-MM-DD[ · src:<id>[,<id>…]][ · archived YYYY-MM-DD][ · stale: <path> gone]`. The `src:` group follows the date and precedes the archive suffixes. An entry with or without it parses everywhere (`context.DATED_RE`, `dream_check.ENTRY_RE`, `claude/dream.md`); every existing entry stays valid.
- **Id:** 6 characters of lowercase RFC 4648 base32 (`a-z2-7`), regex `[a-z2-7]{6}`. Group regex: `src:[a-z2-7]{6}(?:,[a-z2-7]{6})*`.
- **Sources file:** `<context dir>/<project>.sources.jsonl` beside `<project>.md`; one JSON object per line `{"id", "kind", "ref", "excerpt", "added_at"}`; `kind` ∈ `commit|report|session|user`; `added_at` ISO-8601 UTC `YYYY-MM-DDTHH:MM:SSZ`; `excerpt` at most 40 lines, redacted. Append-only: nothing in this plan prunes or rewrites it. It is written only while `context.locked(project)` is held, by code already inside that lock (never a nested `locked`: lockf is per process, and an inner exit drops the outer lock).
- **Ref forms** (spec goal 1), the refusal text lists exactly these: `commit:<sha>`, `report:<path>[:<line>]`, `session:<session id>:<line>`, `user:<YYYY-MM-DD>` (with `--words "<the user's words>"`).
- **Ids never enter the injected copy** (spec goal 5): both plugin hooks strip `· src:…` before measuring the cap, so a file with ids injects byte-identical text to the same file without them.
- **No made-up source** (anti-goal): a ref that cannot be read at `add` time is refused (exit 2), never recorded with an empty excerpt; existing entries are never given ids.
- **Redaction:** every excerpt goes through `redact.redact_text` before it is written. No new code writes an unredacted excerpt.
- **Backward compatibility (main is the live install):** `context.add(...)`'s Python signature stays callable as today (`source` is a new keyword, default `None`); only the CLI requires `--source`. The handoff skill, `claude/orchestrator.md` and `claude/dream.md` go live at the merge together with the code that reads them.
- Tests that touch tmux use `tools/tests/lib.zsh` (`tt_setup`, scratch server with `-f /dev/null`). Python tests set `TC_CONTEXT_DIR` and `HOME` to temp dirs; none reads `~/.local/state`.
- Commits: conventional with scope (`feat(board): …`, `feat(tmux-ctl): …`, `docs(claude): …`), each ending with the attribution trailer your harness specifies.

**User decisions (already made):**
- Approach A, deterministic: sources, recall, handoff from state, observer rules; the background observer is a later spec (user, 2026-12-04).
- This spec runs after run-watch-bg-windows and reuses its redactor (lead, 2026-12-04).
- Keep the handoff skill and `orchestrator.md` edits backward compatible: old entries without `src:` stay valid (lead, 2026-12-04).

**Planner assumptions (left to the builder by the spec; listed for the lead):**
- A1 (id scheme): `id = base32(sha1(kind \0 ref \0 excerpt \0 n)).lower()[:6]`, `n` = 0, 1, … until the id is not taken by a record with different evidence. A second `add` citing the same kind, ref and excerpt reuses the existing id and writes no new record.
- A2 (user words): `user:<date>` takes the words through a separate `--words "<text>"` option; the ref stays `user:<date>`.
- A3 (session excerpt): `session:<id>:<line>` reads `<CLAUDE_CONFIG_DIR or ~/.claude>/projects/*/<id>.jsonl`, 1-based JSONL line; the excerpt is the message's text blocks (else its `tool_result` text). A line with no text is refused.
- A4 (report excerpt): with `:<line>`, the cited line plus the indented continuation lines under it; without a line, the file's first 40 lines. The ref stores the resolved absolute path.
- A5 (nightly condense): the model declares each added entry's source in a new optional report key `sources` (`[{"entry": "<first 60 chars>", "ref": "inputs/ledgers/<n>/progress.md:<line>" | "inputs/reports/<f>.md:<line>"}]`). An added entry with no declared source, or a ref that does not resolve to a non-blank line of the run's inputs, **fails the night** (same as any other check failure: nothing changes). The script maps the ref back to `report:<root>/docs/superpowers/…:<line>`.
- A6 (lint in the condense): `dream_check` fails a run that drops an id present in its input or that contains an id it did not have (an invented id). Orphan records and dangling ids (`context lint`) are reported in the run's result (`lint` key, printed by `render`), never a failure: a lead's manual delete makes orphans legitimately.
- A7 (redactor home): the run-watch redactor moves from `board/overview.py` to `board/redact.py` unchanged, and `overview` re-exports `redact`, `_REDACT` and `_VALUE`, so `context.py` (run by the lead and by launchd's dream) does not import the board server's module graph. The three new patterns join the shared list, so the run watch gets them too.
- A8 (`context-recall.sh`): the UserPromptSubmit archive hook also strips ids; it injects archive entries, the same "injected copy" goal 5 covers.
- A9 (fast tier, refresh 2026-12-11): `docs/superpowers/engine.json`'s `test` is `zsh tools/tests/all.zsh --tier fast`, which runs only files with a `# tier: fast` line in their first 5 lines. The two new pure-Python, no-tmux test files `board/tests/test_redact.py` and `board/tests/test_context_sources.py` start with `# tier: fast` (as `board/tests/test_watch.py` does); the scratch-tmux zsh tests do not. Existing test files keep their headers. CI (`.github/workflows/test.yml`) runs `TC_FAST_STRICT=1 zsh tools/tests/all.zsh --tier fast`, where a fast job over 2 s fails: if `python3 -m unittest board.tests.test_context_sources` takes over 2 s on this machine (it shells out to git), leave its header off and say so in the task report.

## Review Focus

1. **A context file written by hand with an id typo or uppercase id** (`src:ABC234`, `src:abc23`): `dream_check.parse` would call the line invalid and fail every night. Expected: the line is still a valid entry only when the id matches the grammar; `context lint` names the bad line. Pinned by `test_dream_check.py::SourceIdsTest::test_malformed_src_is_invalid_and_lint_names_it`.
2. **The lead re-adds a fact that is already there with a source** (same report line): no duplicate record. Pinned by `test_context_sources.py::RecordTest::test_same_evidence_reuses_the_id`.
3. **A report path that later disappears** (scratchpad cleared): `recall` still prints the excerpt, then `live: gone`. Pinned by `test_context.py::RecallTest::test_gone_report_still_prints_excerpt`.
4. **A secret inside cited evidence** (a report line quoting `GH_TOKEN=…`, a transcript with `"password": "…"`, a PEM block over several lines): `sources.jsonl` holds `***`. Pinned by `test_context_sources.py::CaptureTest::test_excerpt_is_redacted` and `test_redact.py`.
5. **`handoff-state` run when the engine was never started and no task list exists** (a fresh session): it prints every section with `none`, exits 0, and never fails the handoff. Pinned by `test_handoff_state.zsh` check `empty state: all sections, exit 0`.

---

### Task 1: Shared redactor module with prose, JSON and Authorization patterns

**Goal:** `board/redact.py` holds the run watch's redactor (moved from `board/overview.py`, re-exported there) plus three patterns (JSON secret values, `Authorization:` headers, a secret word followed by a token-like value) and `redact_text()` for multi-line excerpts.

**Files:**
- Create: `board/redact.py`
- Modify: `board/overview.py:323-340` (the run watch's comment block, `_VALUE`, `_REDACT` and `redact`)
- Test: `board/tests/test_redact.py`

**Acceptance Criteria:**
- [ ] `overview.redact is redact.redact`, `overview._REDACT is redact._REDACT`, `overview._VALUE == redact._VALUE`.
- [ ] Every row of `RedactTextTest.test_table` gives exactly its expected output; every row of `test_not_secrets_are_untouched` comes back unchanged.
- [ ] The run-watch redaction tests stay green: `python3 -m unittest discover -s board/tests -p 'test_watch_runs_fixes.py'` → `OK`.

**Verify:** `python3 -m unittest discover -s board/tests -p 'test_redact.py' -v && python3 -m unittest discover -s board/tests -p 'test_watch_runs_fixes.py'` → both end `OK`

**Steps:**

- [ ] **Step 1: Write the failing test** `board/tests/test_redact.py`:

```python
# tier: fast
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import overview  # noqa: E402
import redact  # noqa: E402


class ReexportTest(unittest.TestCase):
    def test_overview_reexports_the_one_redactor(self):
        self.assertIs(overview.redact, redact.redact)
        self.assertIs(overview._REDACT, redact._REDACT)
        self.assertEqual(overview._VALUE, redact._VALUE)


class RedactTextTest(unittest.TestCase):
    def test_table(self):
        cases = {
            '{"token": "abc def", "name": "x"}': '{"token": "***", "name": "x"}',
            '{"GITHUB_TOKEN":"q\\"w","n":1}': '{"GITHUB_TOKEN":"***","n":1}',
            '{"Authorization": "Basic Zm9v"}': '{"Authorization": "***"}',
            '{"api_key": "k9"}': '{"api_key": "***"}',
            'curl -H "Authorization: Bearer abc.def" x': 'curl -H "Authorization: ***" x',
            "Authorization: Basic Zm9vOmJhcg==": "Authorization: ***",
            "the token is 9f8e7d6c5b4a39281706f5e4": "the token is ***",
            "password: hunter2hunter2hunter2x9": "password: ***",
            "api key = AbCdEf0123456789xyz": "api key = ***",
            "a\n-----BEGIN RSA PRIVATE KEY-----\nMIIx\nabc\n-----END RSA PRIVATE KEY-----\nb": "a\n***\nb",
            "line one GH_TOKEN=abc123\nline two": "line one GH_TOKEN=***\nline two",
        }
        # mutation: drop the JSON pattern -> the four '{' rows keep their values
        # mutation: drop the Authorization pattern -> the two Authorization: rows keep 'Basic …' / end '*** x' without the quote
        # mutation: drop the prose pattern -> the 'token is' / 'password:' / 'api key =' rows keep their values
        # mutation: make redact_text call redact() on the whole text instead of per line after the PEM pass -> the PEM row keeps 'MIIx'
        for raw, want in cases.items():
            self.assertEqual(redact.redact_text(raw), want, raw)

    def test_not_secrets_are_untouched(self):
        for raw in ("the token is stale after a restart", "the token-file option", "app --token --verbose",
                    "node --test test/", "zsh tools/tests/all.zsh", '{"name": "token"}'):
            # mutation: drop the 16-char/digit lookahead of the prose pattern -> 'the token is stale…' becomes 'the token is ***…'
            self.assertEqual(redact.redact_text(raw), raw)
```

- [ ] **Step 2: Run it to see it fail.** `python3 -m unittest discover -s board/tests -p 'test_redact.py' -v` → `ModuleNotFoundError: No module named 'redact'`.

- [ ] **Step 3: Create `board/redact.py`.** Move the comment block, `_VALUE`, `_REDACT` and `def redact(cmd)` from `board/overview.py` into it **unchanged** (on `main` a0e23416: the four entries `--token|password|secret=`, `Bearer`, the `…TOKEN|KEY|SECRET|PASS…=` word and the URL userinfo one, in that order). Then insert the three new entries at the **front** of `_REDACT` (before run-watch's entries: the `Authorization:` pattern must run before the `Bearer` one, or `Authorization: Bearer x` becomes `Authorization: *** ***`), and add `redact_text`:

```python
"""redact: hide secrets in text before it is shown or stored (run watch command lines, shared-context source excerpts).

redact(cmd)       one line: every _REDACT pattern in order
redact_text(text) many lines: PEM private-key blocks first (they span lines), then redact() on each line
"""
import re

# … the run watch's comment block, _VALUE and its entries, moved verbatim from overview.py …

_REDACT = [
    # JSON string values whose key names a secret: "token": "…" -> "token": "***"
    (re.compile(r'("[A-Za-z0-9_-]*(?:token|secret|password|passwd|authorization|api[_-]?key)[A-Za-z0-9_-]*"\s*:\s*)'
                r'"(?:\\.|[^"\\])*"', re.I), r'\1"***"'),
    # an Authorization: header, whatever its scheme
    (re.compile(r"(authorization:\s*)(?:(?:bearer|basic|token|digest)\s+)?[^\s\"']+", re.I), r"\1***"),
    # prose: a secret word, then is/=/:, then a token-like value (16+ chars with a digit), e.g. "the token is 9f8e…"
    (re.compile(r"\b((?:token|secret|password|passwd|api[ _-]?key)\s*(?:is|=|:)\s*)(?=[A-Za-z0-9_./+=-]*\d)"
                r"[A-Za-z0-9_./+=-]{16,}", re.I), r"\1***"),
    # … run-watch's entries follow here, unchanged …
]


def redact(cmd):   # moved unchanged
    ...


_PEM = re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----.*?(?:-----END [A-Z ]*PRIVATE KEY-----|\Z)", re.S)


def redact_text(text):
    s = _PEM.sub("***", str(text or ""))
    return "\n".join(redact(line) for line in s.split("\n"))
```

In `board/overview.py`, where the block was, put `from redact import _REDACT, _VALUE, redact  # noqa: E402,F401  (moved to board/redact.py; re-exported for overview's own callers, server.py, discord_feed.py, discover_tests.py and the run-watch tests)`; the file's `sys.path.insert(0, …parent)` (line 25) runs before it, so the sibling import resolves under `python3 -I`.

- [ ] **Step 4: Run both test files.** `python3 -m unittest discover -s board/tests -p 'test_redact.py' -v && python3 -m unittest discover -s board/tests -p 'test_watch_runs_fixes.py'` → both `OK`. (The planner ran these three patterns plus the PEM pass, placed before `main` a0e23416's `overview._REDACT`, against all 17 rows above on 2026-12-11: `checked 17 bad 0`.)

- [ ] **Step 5: Commit.** `git add board/redact.py board/overview.py board/tests/test_redact.py && git commit -m "feat(board): shared redact module with JSON, Authorization and prose patterns"` (end with your harness's attribution trailer).

```json:metadata
{"files": ["board/redact.py", "board/overview.py", "board/tests/test_redact.py"], "verifyCommand": "python3 -m unittest discover -s board/tests -p 'test_redact.py' -v && python3 -m unittest discover -s board/tests -p 'test_watch_runs_fixes.py'", "acceptanceCriteria": ["overview re-exports redact, _REDACT, _VALUE from board/redact.py", "RedactTextTest table rows give exactly the expected output; not-secret rows unchanged", "test_watch_runs_fixes.py stays OK"], "modelTier": "mechanical"}
```

---

### Task 2: `context_sources`: refs, capture, ids, the sources file, recall

**Goal:** `board/context_sources.py` turns a `--source` ref into a redacted excerpt, assigns a 6-character id, appends a record to `<project>.sources.jsonl`, and formats `recall` output with a live check.

**Files:**
- Create: `board/context_sources.py`
- Test: `board/tests/test_context_sources.py`

**Acceptance Criteria:**
- [ ] `parse_ref` accepts the four forms of Global Constraints and raises `ValueError` whose text contains `REF_FORMS` for anything else (`foo:x`, `commit:`, `commit:zz`, `session:abc`, `user:2026-13-40`, `report:`).
- [ ] `capture` returns `(kind, normalised ref, excerpt)`: commit → `commit:<full 40-hex sha>`, excerpt starts `<sha> <subject>` and holds the `--stat`; report → `report:<absolute path>[:<line>]`, excerpt is the cited bullet with its indented continuation lines; session → the message's text; user → the words. Excerpts are at most 40 lines and redacted.
- [ ] `capture` raises `ValueError` for an unknown commit, a missing report file, a line past the end or on a blank line, a missing transcript, a transcript line with no text, and `user:` without words.
- [ ] Ids match `^[a-z2-7]{6}$`; the same kind, ref and excerpt reuse the existing id with no new record; a forced collision gets a different id.
- [ ] `recall_text(project, id)` returns `(text, 0)` with kind, ref, capture date, excerpt and (for commit, report and session) a `live:` line; `("", 1)` for an unknown id.

**Verify:** `python3 -m unittest discover -s board/tests -p 'test_context_sources.py' -v` → `OK`

**Steps:**

- [ ] **Step 1: Write the failing tests** in `board/tests/test_context_sources.py` (first line `# tier: fast`, A9; setUp: temp dir as `TC_CONTEXT_DIR`, `HOME` and `CLAUDE_CONFIG_DIR`; a scratch git repo made with `git init -q`, one commit `"first: add a"` touching `a.txt`). Classes and assertions:
  - `ParseRefTest.test_accepted_forms`: `parse_ref("commit:abc1234") == ("commit", {"sha": "abc1234"})`; `parse_ref("report:/tmp/r.md:12") == ("report", {"path": "/tmp/r.md", "line": 12})`; `parse_ref("report:/tmp/r.md") == ("report", {"path": "/tmp/r.md", "line": None})`; `parse_ref("session:0a1b-2c:7") == ("session", {"sid": "0a1b-2c", "line": 7})`; `parse_ref("user:2026-12-04") == ("user", {"date": "2026-12-04"})`.
  - `ParseRefTest.test_refused_forms_list_the_accepted_ones`: for each bad ref above, `assertRaises(ValueError)` and `REF_FORMS in str(err)`.
  - `CaptureTest.test_commit`: `kind, ref, ex = capture("commit:" + short_sha, cwd=repo)`; `ref == "commit:" + full_sha`; `ex.splitlines()[0] == f"{full_sha} first: add a"`; `"a.txt" in ex`.
  - `CaptureTest.test_report_bullet_with_continuation`: report text `"# R\n- one\n- two: the cause\n  was the lock\n- three\n"`; `capture(f"report:{p}:3")[2] == "- two: the cause\n  was the lock"`; ref is `f"report:{p.resolve()}:3"`. Mutation: stop at the cited line → the continuation assertion fails.
  - `CaptureTest.test_report_without_line_is_first_40_lines`: a 50-line file → 40 lines.
  - `CaptureTest.test_session_line`: transcript `$CLAUDE_CONFIG_DIR/projects/-x/sid1.jsonl` with line 1 `{"type":"user","message":{"content":"run the suite"}}`, line 2 `{"type":"assistant","message":{"content":[{"type":"thinking","thinking":"t"},{"type":"text","text":"ran it: 3 FAIL"}]}}`; `capture("session:sid1:2")[2] == "ran it: 3 FAIL"`, `capture("session:sid1:1")[2] == "run the suite"`.
  - `CaptureTest.test_user_words`: `capture("user:2026-12-04", words="keep \"main\" working")[2] == 'keep "main" working'`.
  - `CaptureTest.test_unreachable_refs_raise`: unknown sha `commit:deadbeef`, missing file, `report:<p>:99`, `report:<p>:1` on a blank first line, `session:nosuch:1`, `session:sid1:3` (past the end), `user:2026-12-04` with no words — each `assertRaises(ValueError)`. Mutation: return an empty excerpt for a missing file → that row fails.
  - `CaptureTest.test_excerpt_is_redacted`: report line `- GH_TOKEN=abc123 leaked` → excerpt `- GH_TOKEN=*** leaked`; a transcript text `{"password": "pw"}` → `{"password": "***"}`. Mutation: skip `redact_text` → both fail.
  - `CaptureTest.test_excerpt_capped_at_40_lines`: a bullet with 60 continuation lines → 40 lines.
  - `RecordTest.test_new_record_shape`: `rid, rec = make_record([], "user", "user:2026-12-04", "w", now=T0)`; `re.fullmatch(r"[a-z2-7]{6}", rid)`; `rec == {"id": rid, "kind": "user", "ref": "user:2026-12-04", "excerpt": "w", "added_at": "<T0 as %Y-%m-%dT%H:%M:%SZ UTC>"}`.
  - `RecordTest.test_same_evidence_reuses_the_id`: `make_record([rec], same kind, ref, excerpt)` returns `(rec["id"], None)`. Mutation: always mint → the `None` assertion fails.
  - `RecordTest.test_collision_gets_another_id`: a record with the id `new_id(kind, ref, ex, set())` would produce but a different excerpt → `make_record` returns a different id.
  - `RecordTest.test_append_and_load_round_trip`: `append("p", [rec1, rec2])`, then `load("p") == [rec1, rec2]`; a garbage line in the file is skipped by `load`.
  - `RecallTest.test_live_report` / `test_gone_report` / `test_commit_live` / `test_user_has_no_live_line` / `test_unknown_id_is_1`: text lines are exactly `src:<id>  <kind>  <ref>`, `captured: <added_at>`, the excerpt, then `live: file present` / `live: file gone` / `live: commit present` / (none for user); unknown id → `("", 1)`.

- [ ] **Step 2: Run to see them fail.** `python3 -m unittest discover -s board/tests -p 'test_context_sources.py' -v` → `ModuleNotFoundError: No module named 'context_sources'`.

- [ ] **Step 3: Implement `board/context_sources.py`** (imports `context` and `redact` from the same dir; `sys.path.insert(0, str(Path(__file__).resolve().parent))` first, as `planview.py` does):

```python
MAX_LINES = 40
ID_RE = re.compile(r"[a-z2-7]{6}")
REF_FORMS = ('commit:<sha> | report:<path>[:<line>] | session:<session id>:<line> | '
             'user:<YYYY-MM-DD> (with --words "<the user\'s words>")')

def sources_path(project) -> Path            # context.context_path(project).with_name(f"{project}.sources.jsonl")
def parse_ref(ref: str) -> tuple[str, dict]  # shapes above; sha [0-9a-f]{4,40}; sid [A-Za-z0-9_-]+; line int >= 1; date via time.strptime
def capture(ref, words=None, cwd=None, home=None) -> tuple[str, str, str]   # (kind, normalised ref, redacted excerpt)
def excerpt_at(text: str, line: int) -> str  # the cited line + following lines that start with whitespace and are not blank
def load(project) -> list[dict]              # every parseable line that is a dict with an "id"
def new_id(kind, ref, excerpt, taken: set, n=0) -> str
def make_record(records, kind, ref, excerpt, now=None) -> tuple[str, dict | None]
def append(project, recs) -> None            # caller holds context.locked(project); one json.dumps(..., ensure_ascii=False) per line
def live(rec, cwd=None, home=None) -> str | None
def recall_text(project, rid, cwd=None, home=None) -> tuple[str, int]
```

Bodies the signatures do not determine:

```python
def new_id(kind, ref, excerpt, taken, n=0):
    while True:
        h = hashlib.sha1(f"{kind}\0{ref}\0{excerpt}\0{n}".encode()).digest()
        rid = base64.b32encode(h).decode().lower()[:6]
        if rid not in taken:
            return rid
        n += 1


def make_record(records, kind, ref, excerpt, now=None):
    for r in records:
        if (r.get("kind"), r.get("ref"), r.get("excerpt")) == (kind, ref, excerpt):
            return r["id"], None
    rid = new_id(kind, ref, excerpt, {r.get("id") for r in records})
    at = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() if now is None else now))
    return rid, {"id": rid, "kind": kind, "ref": ref, "excerpt": excerpt, "added_at": at}
```

Capture per kind: commit runs `git -C <cwd or .> rev-parse --verify --quiet <sha>^{commit}` (non-zero → `ValueError("commit <sha> not found in <repo>")`), then `git show -s --format='%H %s' <full>` and `git show --stat --format= <full>`, joined. Report reads the path resolved against `cwd`. Session globs `<home or CLAUDE_CONFIG_DIR or ~/.claude>/projects/*/<sid>.jsonl`, takes the first match, reads line `line`, and joins the `text` of `{"type":"text"}` blocks (a string `content` is the text itself; with no text block, the `content` of `tool_result` blocks, string or text blocks). Every excerpt: `redact.redact_text(...)`, then the first `MAX_LINES` lines, stripped of trailing whitespace; an empty result raises. `live`: commit → `git cat-file -e <sha>^{commit}` → `live: commit present` / `live: commit not in this repo`; report → `live: file present` / `live: file gone`; session → `live: transcript present` / `live: transcript gone`; user → `None`.

- [ ] **Step 4: Run to see them pass.** `python3 -m unittest discover -s board/tests -p 'test_context_sources.py' -v` → `OK`.

- [ ] **Step 5: Commit.** `git add board/context_sources.py board/tests/test_context_sources.py && git commit -m "feat(board): context sources: refs, captured excerpts, ids, recall"` (end with your harness's attribution trailer).

```json:metadata
{"files": ["board/context_sources.py", "board/tests/test_context_sources.py"], "verifyCommand": "python3 -m unittest discover -s board/tests -p 'test_context_sources.py' -v", "acceptanceCriteria": ["parse_ref accepts the four ref forms and refuses others with REF_FORMS in the message", "capture returns normalised ref and a redacted excerpt of at most 40 lines per kind", "unreachable refs raise ValueError", "ids are 6 lowercase base32 chars; same evidence reuses the id; collisions get another id", "recall_text prints kind, ref, capture date, excerpt and a live line; unknown id gives rc 1"], "modelTier": "standard"}
```

---

### Task 3: `context add --source`, `recall`, `show --unsourced`, `lint` (Python CLI and `tmux-ctl`)

**Goal:** The lead's `tmux-ctl context add` requires `--source` and appends `· src:<id>` to the entry; `tmux-ctl context recall <id>`, `context show --unsourced` and `context lint` exist; entries with `src:` parse everywhere `context.py` reads them.

**Files:**
- Modify: `board/context.py`
- Modify: `bin/tmux-ctl` (the `context)` case, line 676 at the manifest base, and the header help line 29 `tmux-ctl context show|path|add …`)
- Test: `board/tests/test_context.py`, `tools/tests/test_context_cli.zsh` (create)

**Acceptance Criteria:**
- [ ] `context.py add --project p --section Map -- "fact (files: a)"` without `--source` exits 2, prints `context: --source is required; one of: <REF_FORMS>` on stderr and leaves the file unchanged; with `--internal` it adds as today.
- [ ] `add … --source user:2026-12-04 --words "keep it"` writes `- fact (files: a) · <today> · src:<id>` and one record; an entry that already ends `· YYYY-MM-DD` gets ` · src:<id>` after that date; an entry that already carries `· src:x` gets `,<id>` appended to its group (no duplicate id).
- [ ] An unreachable source exits 2 with the capture error and writes neither file.
- [ ] `recall <id>` prints `recall_text` and exits 0; an unknown id exits 1 with `context: no source <id>` on stderr.
- [ ] `show --unsourced` prints `<n> unsourced entries` then `[core|archive] <Section>: <line>` per entry without `src:`.
- [ ] `lint` prints `orphan record <id> (<kind> <ref>)` for a record no entry cites and `no record for src:<id>: <first 60 chars>` for a cited id with no record, exit 1; clean → `context lint: ok (<n> ids cited, <m> records)`, exit 0.
- [ ] `tmux-ctl context add Map "x" --source user:2026-12-04 --words "w"` works on a scratch server, `tmux-ctl context add Map "x"` is refused, `tmux-ctl context recall`/`show --unsourced`/`lint` pass through; `zsh tools/tests/test_context_cli.zsh` → `ALL PASS`.

**Verify:** `python3 -m unittest discover -s board/tests -p 'test_context.py' -v && zsh tools/tests/test_context_cli.zsh` → `OK`, then last line `ALL PASS`

**Steps:**

- [ ] **Step 1: Write the failing Python tests** in `board/tests/test_context.py` (new classes, reusing `ContextAddTest`'s setUp pattern; run `context.main([...])` and capture stdout/stderr with `contextlib.redirect_stdout/redirect_stderr`):
  - `SourcedAddTest.test_cli_requires_source`: rc 2, stderr contains `--source is required` and `context_sources.REF_FORMS`, file absent. Mutation: drop the check → rc 0.
  - `SourcedAddTest.test_internal_flag_adds_unsourced`: `main(["add", "--project", "p", "--section", "Map", "--internal", "--", "m1"])` → rc 0, line `- m1 · <today>`.
  - `SourcedAddTest.test_user_source_appends_id_and_record`: line matches `^- fact \(files: a\) · \d{4}-\d{2}-\d{2} · src:[a-z2-7]{6}$`; `context_sources.load("p")` has one record whose id is that id and excerpt `keep it`.
  - `SourcedAddTest.test_dated_entry_gets_id_after_date`: `add("p", "Map", "x · 2026-01-02", source="user:2026-12-04", words="w")` → `- x · 2026-01-02 · src:<id>`.
  - `SourcedAddTest.test_existing_group_gets_the_new_id`: `add("p", "Map", "x · 2026-01-02 · src:aaaaaa", source=…)` → `- x · 2026-01-02 · src:aaaaaa,<id>`.
  - `SourcedAddTest.test_unreachable_source_writes_nothing`: `report:/nonexistent:1` → rc 2, neither `p.md` nor `p.sources.jsonl` exists. Mutation: write the entry before capture → the file exists.
  - `SourcedAddTest.test_python_api_without_source_still_works`: `context.add("p", "Map", "m1", now=T0) == "- m1 · 2026-10-28"` (backward compatibility).
  - `RecallTest.test_recall_prints_and_unknown_is_1` and `test_gone_report_still_prints_excerpt` (a report source whose file is deleted after `add`: the output contains the excerpt and `live: file gone`, rc 0).
  - `UnsourcedTest.test_counts_core_and_archive`: core with one sourced and two unsourced entries, archive with one unsourced (`· archived` suffix) → first line `3 unsourced entries`, then three `[core] …`/`[archive] …` lines.
  - `LintTest.test_orphan_and_dangling`, `test_clean_prints_counts`: as in the acceptance criteria. Mutation: skip the archive when collecting cited ids → an id cited only in the archive is reported as orphan.
  - `SearchTest.test_search_prints_ids`: a sourced entry found by `search` prints its line with `src:`.

- [ ] **Step 2: Run to see them fail.** `python3 -m unittest discover -s board/tests -p 'test_context.py' -v` → the new tests fail (`unrecognized arguments: --source`, missing `recall` subcommand).

- [ ] **Step 3: Implement in `board/context.py`.**
  - Grammar: `SRC_GROUP = r" · src:[a-z2-7]{6}(?:,[a-z2-7]{6})*"`; `DATED_RE = re.compile(r" · \d{4}-\d{2}-\d{2}(?:" + SRC_GROUP + r")?$")`; `SRC_RE = re.compile(r" · src:([a-z2-7]{6}(?:,[a-z2-7]{6})*)")`.
  - `def ids_of(line) -> list[str]` (ids in order, from `SRC_RE`) and `def with_id(line, rid) -> str`: when the line has a group, append `,<rid>` unless present; else insert ` · src:<rid>` right after the entry's date (`re.search(r" · \d{4}-\d{2}-\d{2}", line).end()`).
  - `add(project, section, entry, now=None, source=None, words=None, cwd=None, home=None)`: when `source` is given, `kind, ref, ex = context_sources.capture(source, words, cwd, home)` **before** taking the lock (a failure raises `ValueError` and writes nothing); inside `locked`, `rid, rec = context_sources.make_record(context_sources.load(project), kind, ref, ex, now)`, `if rec: context_sources.append(project, [rec])`, then `line = with_id(line, rid)` and insert as today.
  - `main`: `add` gains `--source`, `--words`, `--internal` (`help=argparse.SUPPRESS`); without `--source` and without `--internal` → stderr `context: --source is required; one of: {REF_FORMS}`, rc 2. New subcommands: `recall --project P ID`, `lint --project P`; `show` gains `--unsourced`. `def unsourced(project) -> list[(source, section, line)]`; `def lint(project) -> (orphans, dangling)` using the core and the archive texts and `context_sources.load`.
  - Update the module docstring's usage block with the new forms.

- [ ] **Step 4: Wire `bin/tmux-ctl`.** In the `context)` case: `show` passes `"$@"` (`show) python3 -I "${0:A:h:h}/board/context.py" show --project "$FEEDKEY" "$@" ;;`, `path` unchanged); `add` collects options and text:

```zsh
      add)
        [[ -n "$1" && -n "$2" ]] || die 'usage: tmux-ctl context add <Map|How to run|Gotchas|Decisions> "<entry>" --source <ref> [--words "<text>"]'
        sec="$1"; shift
        copt=(); ctext=()
        while (( $# )); do
          case "$1" in
            --source|--words) [[ $# -ge 2 ]] || die "tmux-ctl context add: $1 needs a value"; copt+=("$1" "$2"); shift 2 ;;
            *) ctext+=("$1"); shift ;;
          esac
        done
        python3 -I "${0:A:h:h}/board/context.py" add --project "$FEEDKEY" --section "$sec" "${copt[@]}" -- "${ctext[*]}" ;;
      recall)
        [[ -n "$1" ]] || die 'usage: tmux-ctl context recall <id>'
        python3 -I "${0:A:h:h}/board/context.py" recall --project "$FEEDKEY" "$1" ;;
      lint) python3 -I "${0:A:h:h}/board/context.py" lint --project "$FEEDKEY" ;;
```

  (The `context)` case is at file scope in `tmux-ctl`'s top-level `case`, so no `local`.) Update the `*)` usage line and the header help lines (`tmux-ctl context show|path|add …`) to list `add <section> "<entry>" --source <ref> [--words "<text>"]`, `recall <id>`, `show --unsourced`, `lint`. `--internal` is not exposed through `tmux-ctl`.

- [ ] **Step 5: Write `tools/tests/test_context_cli.zsh`**, on a scratch server:

```zsh
source "${0:A:h}/lib.zsh"
tt_setup claude
export TC_CONTEXT_DIR="$TT_DIR/ctx"; mkdir -p "$TC_CONTEXT_DIR"
C="$TT_REPO/bin/tmux-ctl"
$C context add Map "unsourced fact" >/dev/null 2>"$TT_DIR/e"; rc=$?
check "add without --source is refused (rc 2)"      test $rc -eq 2
check "refusal lists the ref forms"                  grep -q 'commit:<sha>' "$TT_DIR/e"
check "refusal writes no file"                       test ! -e "$TC_CONTEXT_DIR/tt.md"
out="$($C context add Map "sourced fact (files: a)" --source user:2026-12-04 --words "keep main working")"; rc=$?
check "add with a user source exits 0"               test $rc -eq 0
id="$(grep -o 'src:[a-z2-7]\{6\}' "$TC_CONTEXT_DIR/tt.md" | head -1)"; id="${id#src:}"
check "entry carries src:<id>"                       test -n "$id"
check "recall prints the words"                      sh -c "'$C' context recall $id | grep -qx 'keep main working'"
$C context recall zzzzzz >/dev/null 2>&1; rc=$?
check "recall of an unknown id exits 1"              test $rc -eq 1
check "show --unsourced counts 0"                    sh -c "'$C' context show --unsourced | head -1 | grep -qx '0 unsourced entries'"
check "lint is clean"                                sh -c "'$C' context lint | grep -q '^context lint: ok (1 ids cited, 1 records)'"
tt_done
```

- [ ] **Step 6: Run both.** `python3 -m unittest discover -s board/tests -p 'test_context.py' -v && zsh tools/tests/test_context_cli.zsh` → `OK`, `ALL PASS`. (`all.zsh` and `run-all.zsh` pick up `tools/tests/test_*.zsh` by glob; no registration needed.)

- [ ] **Step 7: Commit.** `git add board/context.py board/tests/test_context.py bin/tmux-ctl tools/tests/test_context_cli.zsh && git commit -m "feat(tmux-ctl): context add --source, recall, show --unsourced, lint"` (end with your harness's attribution trailer).

```json:metadata
{"files": ["board/context.py", "board/tests/test_context.py", "bin/tmux-ctl", "tools/tests/test_context_cli.zsh"], "verifyCommand": "python3 -m unittest discover -s board/tests -p 'test_context.py' -v && zsh tools/tests/test_context_cli.zsh", "acceptanceCriteria": ["CLI add without --source exits 2 listing REF_FORMS and writes nothing; --internal adds unsourced", "add --source appends src:<id> after the date (or to an existing group) and writes one record", "unreachable source exits 2 and writes neither file", "recall prints the record (rc 0) or rc 1 for unknown id", "show --unsourced prints the count then [core|archive] lines", "lint reports orphans and dangling ids (rc 1) or 'context lint: ok (<n> ids cited, <m> records)'", "tmux-ctl passes add/recall/show --unsourced/lint through; test_context_cli.zsh ALL PASS"], "modelTier": "standard"}
```

---

### Task 4: The nightly condense keeps ids and cites what it adds

**Goal:** `dream_check` accepts the `src:` grammar, fails a run that loses or invents an id or adds an entry with no declared source, and `dream.py` captures each added entry's source from the run's inputs, stamps its id and writes its record in the same locked commit; `claude/dream.md` tells the model the rules.

**Files:**
- Modify: `board/dream_check.py`, `board/dream.py`, `claude/dream.md`
- Modify: `board/tests/fixtures/dream/claude` (new fake modes)
- Test: `board/tests/test_dream_check.py`, `board/tests/test_dream.py`

**Acceptance Criteria:**
- [ ] `dream_check.ENTRY_RE` matches `- a · 2026-12-04`, `- a · 2026-12-04 · src:abc234`, `- a · 2026-12-04 · src:abc234,zzzzzz · archived 2026-12-05 · stale: x gone`, and not `- a · 2026-12-04 · src:ABC234` or `· src:abc23`; `base()` keeps the `src:` group.
- [ ] `check()` returns `src id lost: <id>` when an id of the old core or archive is in neither new file; `src id unknown: <id>` when a new file has an id the old files did not; a declared merge whose `into` line lacks an id of a `from` line is `entry lost: …`.
- [ ] `report_problem` accepts a report without `sources` (old shape) and with a valid `sources` list; refuses a malformed one (`sources item needs entry and ref (inputs/ledgers/<n>/progress.md:<line> or inputs/reports/<f>.md:<line>)`).
- [ ] `check()` returns `added entry has no source: <first 60>` for an added entry with no `sources` item whose `entry` equals its first 60 characters.
- [ ] A good run whose model adds one entry with a source: the committed line carries `· src:<id>` (in the archive, before `· archived`), `<project>.sources.jsonl` holds one record `kind: report`, `ref: report:<root>/docs/superpowers/ledgers/<n>/progress.md:<line>`, excerpt = that ledger line; a dry run writes no record.
- [ ] A source ref past the input file's end fails the night with `source unreadable: <ref>`, and no file changes.
- [ ] `run.json`/`render` carry `lint` (orphans and dangling ids after the commit) without failing the run.
- [ ] `python3 -m unittest discover -s board/tests -p 'test_dream*.py'` → `OK`.

**Verify:** `python3 -m unittest discover -s board/tests -p 'test_dream*.py' -v` → last line `OK`

**Steps:**

- [ ] **Step 1: Write the failing `dream_check` tests** (new class `SourceIdsTest` in `board/tests/test_dream_check.py`, using that file's existing core/archive builders):
  - `test_grammar`: the four ENTRY_RE rows of the acceptance criteria.
  - `test_malformed_src_is_invalid_and_lint_names_it`: `parse()` of a core with `- a · 2026-12-04 · src:ABC234` reports `line N: not a valid entry`; `lint_ids([text], set())` returns that line in its `bad` list.
  - `test_kept_ids_pass`: old core `- a · 2026-12-01 · src:aaaaaa`, new archive has it with `· archived <d>` after the id → `check(...) is None`.
  - `test_dropped_id_fails`: the new archive line has the id removed (and the run declares a merge of it into a line without the id) → `src id lost: aaaaaa` or `entry lost: …` (assert `startswith(("src id lost", "entry lost"))`); with only the id stripped and no merge, `entry lost`. Mutation: remove the `ids_of(t) >= ids_of(o)` condition in `lost()` and the id-set check → the merge row passes.
  - `test_invented_id_fails`: new core gains `· src:bbbbbb` on an existing entry → `src id unknown: bbbbbb`.
  - `test_merge_keeps_union`: two old entries `src:aaaaaa` and `src:cccccc` merged into one line `… · src:aaaaaa,cccccc` → `None`.
  - `test_added_entry_needs_source` and `test_added_entry_with_source_passes`: an added core line, report without/with `sources: [{"entry": line[:60], "ref": "inputs/ledgers/s1/progress.md:3"}]`.
  - `test_report_sources_shape`: a report with no `sources` key is valid; `sources: [{"entry": 1}]` and `ref: "../etc/passwd:1"` are refused.

- [ ] **Step 2: Write the failing `dream` tests** (new class `SourcedAddTest(DreamBase)` in `board/tests/test_dream.py`) with new fake modes in `board/tests/fixtures/dream/claude`:
  - mode `add_sourced`: does `consolidate()`'s good path, plus appends to `## Gotchas` of `core.md` the line `- the lock is per process (files: board/context.py) · <today>` and writes `report.json` with `added: 1` and `sources: [{"entry": <that line>[:60], "ref": "inputs/ledgers/s1/progress.md:2"}]`. The test's repo fixture writes `docs/superpowers/ledgers/s1/progress.md` with line 2 `- Ruling: lockf is per process, never nest locked()`.
  - mode `add_unsourced`: the same entry, no `sources` key → run fails `added entry has no source: …`.
  - mode `add_bad_line`: ref `inputs/ledgers/s1/progress.md:99` → run fails `source unreadable: inputs/ledgers/s1/progress.md:99`.
  - mode `drop_id`: copies the core but strips `· src:…` from the first entry that has one → run fails `entry lost: …`.
  - Tests: `test_added_entry_is_stamped_and_recorded` (the committed core line matches `· <today> · src:[a-z2-7]{6}$`, the record's `ref` equals `report:<root>/docs/superpowers/ledgers/s1/progress.md:2` and its excerpt the Ruling line), `test_dry_run_writes_no_record`, `test_unsourced_add_fails_and_changes_nothing`, `test_bad_line_fails_and_changes_nothing`, `test_dropping_an_id_fails`, `test_lint_is_reported_not_failed` (a record in `p.sources.jsonl` no entry cites → outcome `ok`, `res["lint"]["orphans"] == [<id>]`, `render(res)` contains `lint: 1 orphan record`).

- [ ] **Step 3: Run to see them fail.** `python3 -m unittest discover -s board/tests -p 'test_dream*.py' -v` → the new tests fail.

- [ ] **Step 4: Implement `board/dream_check.py`** (it still imports nothing from the board):
  - `ENTRY_RE = re.compile(r"^- .+ · (\d{4}-\d{2}-\d{2})( · src:[a-z2-7]{6}(?:,[a-z2-7]{6})*)?( · archived \d{4}-\d{2}-\d{2})?( · stale: .+ gone)?$")`; `SUFFIX_RE` unchanged (it strips only archive suffixes, so `base()` keeps ids); `SRC_RE` and `ids_of(line) -> set`.
  - `lost()`: a merge target must also satisfy `ids_of(t) >= ids_of(o)`.
  - `check()`: after the `lost` check, `old_ids = ⋃ ids_of(old)`, `new_ids = ⋃ ids_of(new)`; first of `sorted(old_ids - new_ids)` → `src id lost: <id>`; first of `sorted(new_ids - old_ids)` → `src id unknown: <id>`. Then the added entries (the `added` rule of `counts()`: base not in old bases and `l[:60]` not a merge `into`) each need a `report["sources"]` item with `entry == l[:60]` → else `added entry has no source: <l[:60]>`.
  - `report_problem`: optional `sources`, a list of dicts with string `entry` and `ref` matching `^inputs/(?:ledgers/[^/]+/progress\.md|reports/[^/]+\.md):[1-9]\d*$`.
  - `def lint_ids(texts, record_ids) -> dict`: `{"orphans": sorted(record_ids - cited), "dangling": [(id, line[:60]) …], "bad": [lines starting "- " that contain " · src:" but fail ENTRY_RE]}`.

- [ ] **Step 5: Implement `board/dream.py`.**
  - `def stamp_sources(run_dir, root, report, old_core, old_arch, new_core, new_arch, records, now) -> (failure | None, core, arch, new_records)`: for each added line (same rule as above) in either new file, find its `sources` item, read `Path(run_dir) / ref_path`, take `context_sources.excerpt_at(text, line)` (a `ValueError` or missing file → `source unreadable: <ref>`), redact it with `redact.redact_text`, map `inputs/ledgers/<n>/progress.md` → `<root>/docs/superpowers/ledgers/<n>/progress.md` and `inputs/reports/<f>` → `<root>/docs/superpowers/reports/<f>`, `rid, rec = context_sources.make_record(records + new_records, "report", f"report:{mapped}:{line}", excerpt, now)`, and replace the line with `context.with_id(line, rid)` in its file (for an archive line, `with_id` inserts after the date, before `· archived`).
  - In `_attempt`, after `dream_check.check` passes: `records = context_sources.load(project)`; call `stamp_sources`; on failure return it; `res["diff"]` uses the stamped texts; pass `new_records` to `commit(...)` (new keyword `records=()`), which calls `context_sources.append(project, records)` inside its lock, after the backups and before the file writes. A dry run never calls `append`.
  - After a successful commit: `res["lint"] = dream_check.lint_ids([final core, archive], {r["id"] for r in context_sources.load(project)})`; add `"lint"` to `_write_run_json`'s keys and to `res`'s initial dict (`None`); `render` adds `lint: <n> orphan record(s), <m> dangling id(s)` when either is non-empty.

- [ ] **Step 6: Update `claude/dream.md`.**
  - "The file format": the entry form becomes `- <the fact> (files: <path>, <path>) · <YYYY-MM-DD>` with an optional source group after the date, `· src:<id>[,<id>…]` (6 lowercase letters or digits 2-7 per id), and the archive suffixes come after it: `- <fact> (files: <path>) · <date> · src:<id> · archived <date>`. Copy the group exactly as it is, like the rest of the line.
  - Step 3 (merge): the merged entry carries every id of every original, in one group, ids separated by `,`. Add to the failure list at the top: "an entry's `src:` id is in neither file, or an id appears that was not in the files before".
  - "New entries": write a new entry without a `src:` group (the script adds it) and declare its source in the report: one `sources` item per new entry, `{"entry": "<first 60 characters of the new line>", "ref": "inputs/ledgers/<name>/progress.md:<line>"}` (or `inputs/reports/<file>.md:<line>`), the line number Grep gave for the line that states the fact. A new entry with no source item, or a ref whose line is blank or missing, fails the night: add only entries you can cite.
  - Step 8's JSON example gains `"sources": []` and the key list says it is `[]` when nothing was added.

- [ ] **Step 7: Run.** `python3 -m unittest discover -s board/tests -p 'test_dream*.py' -v` → `OK`.

- [ ] **Step 8: Commit.** `git add board/dream_check.py board/dream.py claude/dream.md board/tests/test_dream_check.py board/tests/test_dream.py board/tests/fixtures/dream/claude && git commit -m "feat(board): nightly condense keeps src ids and cites the entries it adds"` (end with your harness's attribution trailer).

```json:metadata
{"files": ["board/dream_check.py", "board/dream.py", "claude/dream.md", "board/tests/test_dream_check.py", "board/tests/test_dream.py", "board/tests/fixtures/dream/claude"], "verifyCommand": "python3 -m unittest discover -s board/tests -p 'test_dream*.py' -v", "acceptanceCriteria": ["ENTRY_RE accepts the src group after the date and before archive suffixes; base() keeps it", "check fails 'src id lost' / 'src id unknown' / merge without the union", "report sources optional, validated when present", "added entry without a sources item fails 'added entry has no source'", "a sourced added entry is stamped with src:<id> and its record written inside the commit lock; dry run writes none", "unreadable source ref fails the night with no file change", "lint orphans/dangling reported in run.json and render, never a failure"], "modelTier": "standard"}
```

---

### Task 5: The injected copies drop `src:` ids

**Goal:** `context-inject.sh` (SessionStart) and `context-recall.sh` (UserPromptSubmit) strip `· src:…` from every line before measuring their caps, so ids cost nothing in the injected text.

**Files:**
- Modify: `claude/plugin/scripts/context-inject.sh`, `claude/plugin/scripts/context-recall.sh`
- Test: `tools/tests/test_context_inject.zsh`

**Acceptance Criteria:**
- [ ] A context file whose entries carry `· src:<id>` groups injects exactly the `additionalContext` of the same file without them.
- [ ] Over the cap, the cut is computed on the stripped text: a file that fits at 8 KB only without its ids is injected whole, with no truncation note.
- [ ] The existing checks of `test_context_inject.zsh` stay green; the file ends `ALL PASS`.

**Verify:** `zsh tools/tests/test_context_inject.zsh` → last line `ALL PASS`

**Steps:**

- [ ] **Step 1: Add the failing checks** at the end of `tools/tests/test_context_inject.zsh`, before `tt_done`:

```zsh
# spec 2026-12-04-context-provenance goal 5: src ids never reach the injected copy, and cost nothing against the cap
plain=$'# tt: shared agent context\nLast curated: 2026-12-04\n\n## Map\n- a fact (files: a) · 2026-12-04\n- b fact (files: b) · 2026-12-03 · archived 2026-12-04\n\n## How to run\n\n## Gotchas\n\n## Decisions\n'
withids=$'# tt: shared agent context\nLast curated: 2026-12-04\n\n## Map\n- a fact (files: a) · 2026-12-04 · src:abc234\n- b fact (files: b) · 2026-12-03 · src:abc234,zz2345 · archived 2026-12-04\n\n## How to run\n\n## Gotchas\n\n## Decisions\n'
print -rn -- "$plain" > "$f"; run_hook; want="$(ctx)"
print -rn -- "$withids" > "$f"; run_hook
check "src ids: injected copy equals the copy without ids"   test "$(ctx)" = "$want"
# mutation: drop the strip -> the line above fails (the ids appear in additionalContext)
python3 - "$f" <<'PY'
import sys
head = "# tt: shared agent context\nLast curated: 2026-12-04\n\n## Map\n"
tail = "\n## How to run\n\n## Gotchas\n\n## Decisions\n"
line = "- " + "x" * 80 + " (files: a) · 2026-12-04"
body, n = "", 0
while len((head + body + line + "\n" + tail).encode()) <= 8192:
    body += line + "\n"; n += 1
open(sys.argv[1], "w").write(head + body.replace(" · 2026-12-04\n", " · 2026-12-04 · src:abc234\n") + tail)
PY
run_hook
notrunc() { [[ "$(ctx)" != *'truncated, full file at'* ]] }
check "src ids: a file that fits without ids is not truncated"  notrunc
# mutation: strip after measuring instead of before -> the file is over 8 KB with ids and gets the truncation note
```

- [ ] **Step 2: Run to see them fail.** `zsh tools/tests/test_context_inject.zsh` → `FAIL - src ids: injected copy equals the copy without ids` and `FAIL - src ids: a file that fits without ids is not truncated`.

- [ ] **Step 3: Implement.** In `context-inject.sh`'s Python, right after `body = data.decode("utf-8", "replace")`:

```python
    body = re.sub(r" · src:[a-z2-7]{6}(?:,[a-z2-7]{6})*(?= · |$)", "", body, flags=re.M)
    data = body.encode()
```

and change its `import json, sys` to `import json, re, sys`. In `context-recall.sh`'s Python, apply the same `re.sub` to each archive entry line before it is measured and emitted (it already imports `re`). Note the hook's comment block: "src: ids are stripped before the cap (spec 2026-12-04-context-provenance goal 5)".

- [ ] **Step 4: Run.** `zsh tools/tests/test_context_inject.zsh` → `ALL PASS`.

- [ ] **Step 5: Commit.** `git add claude/plugin/scripts/context-inject.sh claude/plugin/scripts/context-recall.sh tools/tests/test_context_inject.zsh && git commit -m "feat(plugin): injected context copies drop src ids"` (end with your harness's attribution trailer).

```json:metadata
{"files": ["claude/plugin/scripts/context-inject.sh", "claude/plugin/scripts/context-recall.sh", "tools/tests/test_context_inject.zsh"], "verifyCommand": "zsh tools/tests/test_context_inject.zsh", "acceptanceCriteria": ["a file with src ids injects the same additionalContext as without them", "the cap is measured on the stripped text (no truncation note for a file that fits without ids)", "test_context_inject.zsh ends ALL PASS"], "modelTier": "mechanical"}
```

---

### Task 6: `tmux-ctl handoff-state` prints a handoff doc's factual sections

**Goal:** `tmux-ctl handoff-state` prints, as Markdown, the factual part of a full handoff doc (`## State of the work`: queue lines, open tasks, engine, ledgers, live teammates), and `--boundary` prints the boundary doc's `## Queue state` and `## Live state`, from the lead's task list, `tmux-ctl engine status`, `tmux-ctl awake status`, SDD ledgers, git and tmux.

**Files:**
- Create: `board/handoff_state.py`
- Modify: `bin/tmux-ctl` (new `handoff-state)` case beside `handoff-mark)`, line 734 at the manifest base, and a header help line after line 54's `handoff-mark` entry)
- Test: `tools/tests/test_handoff_state.zsh` (create)

**Acceptance Criteria:**
- [ ] Default output starts `## State of the work` and has, in order, the lines `Queue mode: on` (only when a task carries `metadata.queue`), `Awake: <first line of tmux-ctl awake status>` (queue mode only), `Engine: running` plus the `tmux-ctl engine status` output in a ```` ```text ```` fence when `engine status --unfinished` exits 0, else `Engine: not running`; then `### Queue`, `### Open tasks`, `### Ledgers`, `### Live teammates`, each with `none` when empty.
- [ ] A `Plan & run:` task line is `- #<id> <subject>: <status>; queue <compact JSON of metadata.queue>; worktree <w>; branch <b>; plan <p>; outcome <o>` with `-` for a missing value; an open task line is `- #<id> [<status>] <subject> (owner <owner or ->, tier <tier or ->)`; completed non-queue tasks are left out.
- [ ] `### Ledgers` shows, for each in-progress `Plan & run:` task with `metadata.plan`, `#### <plan basename>` and the last 10 lines of `<root>/<worktree>/.superpowers/sdd/<plan basename>/progress.md` (else `<root>/.superpowers/sdd/…`) in a text fence, or `no ledger at <path>`.
- [ ] `### Live teammates` lists each `✦ <name>` window of the session.
- [ ] `--boundary` prints `## Queue state` (queue mode, awake, engine lines, `Batch: <ids>`, `Next spec: <spec path of the first pending Plan & run task or none>`, the queue lines) and `## Live state` (`Uncommitted files (main checkout):` from `git status --short`, `Worktrees:` from `git worktree list`, `Waiting on the user:` with `tmux-ctl engine status --waiting` in a fence, `Live teammates:`).
- [ ] With no task list, no engine db and no teammates, every section prints with `none` and the exit code is 0; a failing `tmux-ctl` sub-call never fails the command.
- [ ] `zsh tools/tests/test_handoff_state.zsh` → `ALL PASS`.

**Verify:** `zsh tools/tests/test_handoff_state.zsh` → last line `ALL PASS`

**Steps:**

- [ ] **Step 1: Write the failing test** `tools/tests/test_handoff_state.zsh`. Setup: `tt_setup claude`; a `✦ impl1` window (`tt new-window -d -t '=tt:' -n '✦ impl1'`); a repo `$TT_DIR/repo` (`git init -q`, one commit) with `.claude/worktrees/ctx/.superpowers/sdd/2026-12-04-ctx/progress.md` holding 12 lines `L1`…`L12`, and an untracked file `dirty.txt`; a fake `TC_TMUX_CTL` script in `$TT_DIR/fakectl`:

```zsh
#!/bin/zsh
case "$*" in
  "engine status --unfinished") [[ -n "$FAKE_ENGINE" ]] && { print -r -- spec-a; exit 0 }; exit 1 ;;
  "engine status --waiting") print -r -- "nothing is waiting" ;;
  "engine status") print -r -- "spec-a  running  -  lead" ;;
  "awake status") print -r -- "on since 2026-12-04T01:00:00Z (queue, lid)" ;;
  *) exit 2 ;;
esac
```

  A lead session record and task list under `$CLAUDE_CONFIG_DIR` (tt_setup exports it): `sessions/1.json` = `{"sessionId":"abcdef12-0000","pid":1,"startedAt":0,"updatedAt":1,"tmux":"<#{window_id}.#{pane_id} of =tt:claude>"}`, and `tasks/session-abcdef12/` with `1.json` (`Plan & run: docs/superpowers/specs/a-design.md`, `in_progress`, `metadata: {"queue": {"batch": "b1", "position": 1}, "worktree": ".claude/worktrees/ctx", "branch": "ctx", "plan": "docs/superpowers/plans/2026-12-04-ctx.md"}`), `2.json` (`Plan & run: docs/superpowers/specs/b-design.md`, `pending`, `metadata: {"queue": {"batch": "b1", "position": 2}}`), `3.json` (`Task 1: redact`, `in_progress`, `owner: impl1`, description ending in a `json:metadata` fence with `"modelTier": "mechanical"`), `4.json` (`Task 0: done`, `completed`). Run as `(cd "$TT_DIR/repo" && TC_TMUX_CTL="$TT_DIR/fakectl" FAKE_ENGINE=1 "$TT_REPO/bin/tmux-ctl" handoff-state)`. Checks (each a `grep -qxF` on the output unless noted):
  - `## State of the work`, `Queue mode: on`, `Awake: on since 2026-12-04T01:00:00Z (queue, lid)`, `Engine: running`, `spec-a  running  -  lead`;
  - `- #1 Plan & run: docs/superpowers/specs/a-design.md: in_progress; queue {"batch":"b1","position":1}; worktree .claude/worktrees/ctx; branch ctx; plan docs/superpowers/plans/2026-12-04-ctx.md; outcome -`;
  - `- #3 [in_progress] Task 1: redact (owner impl1, tier mechanical)`; no line containing `Task 0: done` (mutation: list completed tasks → fails);
  - `#### 2026-12-04-ctx`, `L12`, `L3`, and no line `L2` (last 10 lines; mutation: last 11 → `L2` appears);
  - `- impl1` under `### Live teammates`;
  - section order: the line numbers of `### Queue`, `### Open tasks`, `### Ledgers`, `### Live teammates` increase;
  - without `FAKE_ENGINE`: `Engine: not running` and no `spec-a  running` line;
  - `--boundary`: `## Queue state`, `## Live state`, `Batch: b1`, `Next spec: docs/superpowers/specs/b-design.md`, a line `- ?? dirty.txt`, `nothing is waiting`, and no `## State of the work`;
  - empty state: `CLAUDE_CONFIG_DIR="$TT_DIR/empty"` and `TC_TMUX_CTL=/usr/bin/false` → exit 0, `Engine: not running`, and `### Queue`, `### Open tasks`, `### Ledgers` each followed by `none` (check `empty state: all sections, exit 0`).

- [ ] **Step 2: Run to see it fail.** `zsh tools/tests/test_handoff_state.zsh` → every check FAILs (`tmux-ctl: unknown command handoff-state` or the usage error).

- [ ] **Step 3: Implement `board/handoff_state.py`.**

```python
def ctl(args, timeout=30) -> tuple[int, str]          # [TC_TMUX_CTL or REPO/bin/tmux-ctl] + args; any error -> (1, "")
def main_root(cwd) -> Path                              # parent of `git rev-parse --path-format=absolute --git-common-dir`, else cwd
def lead_tasks(session, home, tmux) -> list[dict]       # planview.lead_entry + planview.raw_live_list; [] on any error
def gather(session, root, home, tmux) -> dict           # tasks, awake, engine (rc, status), waiting, ledgers, teammates, dirty, worktrees
def render_full(g) -> str
def render_boundary(g) -> str
def main(argv=None) -> int                              # --session S --root DIR [--boundary]; always exit 0 after printing
```

`home` is `Path(os.environ.get("CLAUDE_CONFIG_DIR") or Path.home() / ".claude")`; `tmux` is `paneclass.tmux_runner()`. A `Plan & run:` task is one whose subject starts with `Plan & run:`; "queue mode" is any task with a `metadata.queue` dict; its spec path is the subject after the prefix, stripped. Tasks sort with `planview._id_key`. Tier: `planview._tier(t)`. Teammates: `tmux list-windows -t =<session> -F '#{window_name}'`, names starting `✦ `. JSON in queue lines: `json.dumps(q, separators=(",", ":"), sort_keys=True)`. Everything is wrapped so a failing source becomes `none`/`not running`; the exit code is 0. On `main` a0e23416, `tmux-ctl awake status` can print further lines after its first (`queue: on`, one `lead: <pid>` per Discord-lead hold) and `engine status` can show a parked spec as `answered (<answer>), waits for <spec>`: take only the awake status's first line, and paste the engine status output verbatim.

- [ ] **Step 4: Wire `bin/tmux-ctl`.** A new case beside `handoff-mark)`:

```zsh
  handoff-state)   # spec 2026-12-04-context-provenance goal 6: the handoff doc's factual sections, from live state
    [[ $# -eq 0 || ( $# -eq 1 && "$1" == --boundary ) ]] || die "usage: tmux-ctl handoff-state [--boundary]"
    python3 -I "${0:A:h:h}/board/handoff_state.py" --session "$SESSION" --root "$PWD" "$@" ;;
```

  and a header help line: `#   tmux-ctl handoff-state [--boundary]     the handoff doc's factual sections (queue, tasks, engine, ledgers, teammates) as Markdown`.

- [ ] **Step 5: Run.** `zsh tools/tests/test_handoff_state.zsh` → `ALL PASS`. Then once against real state, read-only, from the lead's tmux session (or any session of this repo): `tmux-ctl handoff-state; echo rc=$?` → prints every section and `rc=0`; paste its first 20 lines into the task report.

- [ ] **Step 6: Commit.** `git add board/handoff_state.py bin/tmux-ctl tools/tests/test_handoff_state.zsh && git commit -m "feat(tmux-ctl): handoff-state prints a handoff doc's factual sections"` (end with your harness's attribution trailer).

```json:metadata
{"files": ["board/handoff_state.py", "bin/tmux-ctl", "tools/tests/test_handoff_state.zsh"], "verifyCommand": "zsh tools/tests/test_handoff_state.zsh", "acceptanceCriteria": ["default output: State of the work with queue mode, awake, engine lines, then Queue, Open tasks, Ledgers, Live teammates in order", "queue and open-task line formats exact; completed non-queue tasks omitted", "ledger: last 10 lines of the worktree's SDD progress.md", "--boundary prints Queue state (batch, next spec) and Live state (uncommitted, worktrees, waiting, teammates)", "empty state prints every section with none and exits 0", "test_handoff_state.zsh ALL PASS", "one read-only run against real state exits 0"], "modelTier": "standard"}
```

---

### Task 7: Observer rules, the lead's source workflow, and the handoff skill

**Goal:** `claude/worker.md` carries the observer rules; `claude/orchestrator.md`'s "Shared project context" section tells the lead to pass `--source`, keep ids when editing, run `lint`, use `recall` before risky steps, and follow the observer rules in its own notes; the handoff skill pastes `tmux-ctl handoff-state` output and its `context add` calls carry `--source`.

**Files:**
- Modify: `claude/worker.md`, `claude/orchestrator.md`, `claude/plugin/skills/handoff/SKILL.md`

**Acceptance Criteria:**
- [ ] `claude/worker.md` has a `## Observer rules` section, placed directly before `## If you are a teammate`, with exactly the four bullets of Step 1; the teammate section's bullet on `Context learned:` ends with "Follow the Observer rules above in each item."
- [ ] `claude/orchestrator.md`'s "Shared project context" section shows the entry form with `· src:<id>`, the `--source` forms, the keep-ids rule, `context lint`, `context recall` before a risky step, `show --unsourced`, and points at worker.md's Observer rules for the lead's own notes, all inside the section's one paragraph; its teammate rules 1-5 (section "Teammates and workers don't talk to the user") are unchanged (`git diff` shows no change outside that section).
- [ ] `claude/plugin/skills/handoff/SKILL.md`: the State of the work bullet and the boundary Shape tell the lead to run `tmux-ctl handoff-state` (`--boundary` at a spec boundary) as the last step before writing the doc, paste its output and write only judgment; both `context add` mentions carry `--source <ref>`; outside tmux the skill says to skip `handoff-state`.
- [ ] `grep -c -- '--source' claude/plugin/skills/handoff/SKILL.md` → at least `2`; `grep -c 'handoff-state' claude/plugin/skills/handoff/SKILL.md` → at least `2`; `grep -c '^## Observer rules$' claude/worker.md` → `1`.

**Verify:** `test "$(grep -c '^## Observer rules$' claude/worker.md)" -eq 1 && test "$(grep -c -- '--source' claude/plugin/skills/handoff/SKILL.md)" -ge 2 && test "$(grep -c 'handoff-state' claude/plugin/skills/handoff/SKILL.md)" -ge 2 && grep -q 'context recall' claude/orchestrator.md && echo OK` → `OK`

**Steps:**

- [ ] **Step 1: `claude/worker.md`.** Insert before `## If you are a teammate`:

```markdown
## Observer rules

For reports and `Context learned` items (and for the lead's own notes):

- Keep the user's assertions verbatim, in quotes, with when they said it: `the user (2026-12-04): "keep main working"`. Do not paraphrase them.
- Mark a question as a question: "the user asked whether X", never "the user decided X". Something is a decision only when someone said they decided it.
- Quote unusual terms, names, flags and error text exactly as they appeared, in backticks or quotes.
- Use precise verbs: "ran", "read", "saw in the output", "assumed", "did not check", not "handled", "dealt with" or "looked into".
```

  In the teammate section's `Context learned:` bullet, append the sentence `Follow the Observer rules above in each item.`

- [ ] **Step 2: `claude/orchestrator.md`, section `## Shared project context` only** (on `main` a0e23416 it is one compact paragraph, lines 75-83; keep it a paragraph, not bullets, and as terse as its neighbours). Three edits:
  - In `` `- <fact> (files: …) · YYYY-MM-DD` `` change the form to `` `- <fact> (files: …) · YYYY-MM-DD · src:<id>` `` and follow it with `(older entries have no `src:`; they stay valid)`.
  - Replace `` merge durable `Context learned` items with `tmux-ctl context add <section> "<entry>"`; `` with `` merge durable `Context learned` items with `tmux-ctl context add <section> "<entry>" --source <ref>` (`report:<path>:<line>` of the teammate's report, `commit:<sha>`, `session:<id>:<line>`, or `user:<YYYY-MM-DD> --words "<the user's words>"`; `add` refuses an entry without one); ``.
  - After `re-date, reword or delete with Edit after `tmux-ctl context path`.` insert: `A hand edit keeps every `src:` id (a merge keeps the union); run `tmux-ctl context lint` after it. Before a risky step that rests on an entry (deleting, force-moving, changing shared state because the context says so), run `tmux-ctl context recall <id>` and read the evidence; `tmux-ctl context show --unsourced` lists the entries with none. Your own notes (handoff docs, rulings, reports) follow the Observer rules in `claude/worker.md`.`

- [ ] **Step 3: `claude/plugin/skills/handoff/SKILL.md`.** In section 2's **State of the work** bullet, add after its first sentence: `Inside tmux, run `tmux-ctl handoff-state` as the last step before writing the doc and paste its output as this section's facts (queue lines, open tasks, engine, ledgers, live teammates); write only the judgment yourself: what is done and next, decisions, open questions, risks. Outside tmux, skip it.` In **Shared context**, change the command to `tmux-ctl context add <section> "<entry>" --source <ref>` (the teammate's report path and line, or its checkpoint's session line). In the boundary **Shape**, item 1 and item 2 read: `## Queue state` / `## Live state`: `paste the output of `tmux-ctl handoff-state --boundary` (run last, just before writing), then add what it cannot know: …` keeping the current item text as the "what it cannot know" part. In the Include rule's "Durable knowledge" line, change the command to `tmux-ctl context add … --source <ref>`.

- [ ] **Step 4: Verify.** Run the Verify line → `OK`; `git diff --stat` lists only the three files.

- [ ] **Step 5: Commit.** `git add claude/worker.md claude/orchestrator.md claude/plugin/skills/handoff/SKILL.md && git commit -m "docs(claude): observer rules, context sources for the lead, handoff-state in the handoff skill"` (end with your harness's attribution trailer).

```json:metadata
{"files": ["claude/worker.md", "claude/orchestrator.md", "claude/plugin/skills/handoff/SKILL.md"], "verifyCommand": "test \"$(grep -c '^## Observer rules$' claude/worker.md)\" -eq 1 && test \"$(grep -c -- '--source' claude/plugin/skills/handoff/SKILL.md)\" -ge 2 && test \"$(grep -c 'handoff-state' claude/plugin/skills/handoff/SKILL.md)\" -ge 2 && grep -q 'context recall' claude/orchestrator.md && echo OK", "acceptanceCriteria": ["worker.md has '## Observer rules' with the four bullets before the teammate section", "orchestrator.md Shared project context: src form, --source forms, keep ids, lint, recall before risky steps, observer rules for own notes; rules 1-5 unchanged", "handoff SKILL.md runs handoff-state (and --boundary) last and pastes it; context add calls carry --source; outside tmux skips it"], "modelTier": "mechanical"}
```

---

### Task 8: Real-state check and full suites

**Goal:** Prove the change against the user's live context files (read-only copies) and run every affected suite.

**Files:**
- Test only (no file changes expected; a fix found here goes back to the owning task's files)

**Acceptance Criteria:**
- [ ] On a copy of the live context dir (`cp ~/.local/state/agent-board/context/agent-board.md agent-board.archive.md <scratch>/ctx/`, never the originals): `dream_check.parse` of the core and the archive reports no problems (the new grammar accepts every existing entry); `TC_CONTEXT_DIR=<scratch>/ctx python3 board/context.py show --project agent-board --unsourced | head -1` prints a count equal to `grep -c '^- '` over both copies; `context.py lint --project agent-board` → `context lint: ok (0 ids cited, 0 records)`.
- [ ] On the same copy, the SessionStart hook's output is byte-identical before and after this branch (run `claude/plugin/scripts/context-inject.sh` from `main` and from the branch with `TC_CONTEXT_DIR=<scratch>/ctx` on a scratch tmux session named `agent-board`, and `cmp` the two outputs).
- [ ] `tmux-ctl run -t 2400 tests "python3 -m unittest discover -s board/tests 2>&1 | tail -3; echo rc=\$?"` ends `OK` (or the only failures also fail on `main` alone, named in the report).
- [ ] `zsh tools/tests/all.zsh` verdict line shows ALL PASS (rc 0, or rc 4 = all passed over budget, accepted on this machine).
- [ ] `TC_FAST_STRICT=1 zsh tools/tests/all.zsh --tier fast; echo rc=$?` (the CI fast gate and `docs/superpowers/engine.json`'s `test`) shows ALL PASS, no `SLOW:` line, and `rc=0`.

**Verify:** `zsh tools/tests/all.zsh; echo rc=$?` → `rc=0` or `rc=4` with ALL PASS in its verdict line

**Steps:**

- [ ] **Step 1: Real-state grammar and lint check.** `S=$(mktemp -d); mkdir -p "$S/ctx"; cp ~/.local/state/agent-board/context/agent-board.md ~/.local/state/agent-board/context/agent-board.archive.md "$S/ctx/"`; then `python3 -I -c 'import sys; sys.path.insert(0,"board"); import dream_check as d; import pathlib as p; [print(f, d.parse(p.Path(sys.argv[1],f).read_text())[1][:3]) for f in ("agent-board.md","agent-board.archive.md")]' "$S/ctx"` → both lists `[]` (the archive may need `d._archive(...)` if empty). Then `TC_CONTEXT_DIR="$S/ctx" python3 -I board/context.py show --project agent-board --unsourced | head -1` and compare with `cat "$S/ctx/"*.md | grep -c '^- '`; and `TC_CONTEXT_DIR="$S/ctx" python3 -I board/context.py lint --project agent-board`.
- [ ] **Step 2: Hook byte-identity on real state.** Start a scratch server with `~/.local/bin/tmux -L cpchk -f /dev/null new-session -d -s agent-board`, and run each hook copy with `TMUX="$(~/.local/bin/tmux -L cpchk display -p '#{socket_path}'),0,0" TMUX_PANE="$(~/.local/bin/tmux -L cpchk display -p -t '=agent-board:' '#{pane_id}')" TC_CONTEXT_DIR="$S/ctx"`, stdin `echo '{}'`: once with `git show main:claude/plugin/scripts/context-inject.sh > "$S/inject-main.sh"` (bash), once with the branch file. `cmp` the outputs → identical. Kill the scratch server by name (`~/.local/bin/tmux -L cpchk kill-server`) and `rm -rf "$S"`.
- [ ] **Step 3: Board suite.** `tmux-ctl run -t 2400 tests "python3 -m unittest discover -s board/tests 2>&1 | tail -3; echo rc=\$?"` (shared context: ~35 min under load). A failure: rerun that file alone on this branch and on `main` before blaming the branch.
- [ ] **Step 4: All suites.** `zsh tools/tests/all.zsh; echo rc=$?` through `tmux-ctl run -t 1800 tests`, reading its verdict line and `rc=`.
- [ ] **Step 4b: Fast tier.** `TC_FAST_STRICT=1 zsh tools/tests/all.zsh --tier fast; echo rc=$?` through `tmux-ctl run -t 600 tests`; read its verdict line, any `SLOW:` line and `rc=`.
- [ ] **Step 5: Report** the five results with their output lines; no commit unless a fix was needed (then commit it with the owning task's message scope).

```json:metadata
{"files": [], "verifyCommand": "zsh tools/tests/all.zsh; echo rc=$?", "acceptanceCriteria": ["live core and archive copies parse with no problems under the new grammar", "show --unsourced count equals the entry count of both copies; lint ok with 0 ids", "SessionStart hook output on the live copy is byte-identical between main and the branch", "board suite OK (or failures also red on main, named)", "all.zsh ALL PASS (rc 0 or 4)", "TC_FAST_STRICT=1 all.zsh --tier fast ALL PASS, no SLOW line, rc 0"], "modelTier": "standard"}
```
