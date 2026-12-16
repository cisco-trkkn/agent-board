# Nightly observer: the condense reads lead transcripts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each night the condense (`board/dream.py`) also reads this project's lead sessions since its last run, lets the model add entries from them that cite `src:<id>` with a `session:<session id>:<line>` record, and lists those entries in the run's result, its `render` output and the nightly Discord post, where the user can answer `drop <id>`.

**Architecture:** A new pure module `board/dream_sessions.py` selects the lead transcripts (a scan of the project's transcript dir, plus the lineage and live-lead ids, minus teammates and `claude -p` runs), keeps only the lead's and the user's words, redacts them and writes `inputs/sessions/<session id>.md` (one `L<jsonl line>: <role>: <text>` line per message, newest first under a 200 KB cap). `board/dream.py` calls it from `prepare`, adds the transcripts to the skip digest, keeps a per-session watermark in `dream.json`, and maps a model's `inputs/sessions/<id>.md:<n>` ref back to a `session:` record through `context_sources.capture`, which learns to read `queued_command` rows. `board/dream_check.py` accepts the new ref and checks quotes; `board/dream_discord.py` lists the entries; `claude/dream.md` and the `remote-discord` skill get the new rules.

**Tech Stack:** Python 3 stdlib (board), Markdown rules files. Tests: `python3 -m unittest` against a fake `claude -p` (`board/tests/fixtures/dream/claude`).

**Spec:** docs/superpowers/specs/2026-12-11-nightly-transcript-observer-design.md

**Dependency (hard, merged):** `docs/superpowers/specs/2026-12-04-context-provenance-design.md` is on `main` (PR #34, 4363b368). This plan builds on what it added: `context_sources.capture/make_record/append` and the `session:<sid>:<line>` ref form, `dream.stamp_sources` and the report's `sources` key, `dream_check.REF_RE`, `redact.mask_pem_lines/redact_text`.

```json:manifest
{"spec": "docs/superpowers/specs/2026-12-11-nightly-transcript-observer-design.md", "base": "8a39b5234c42f92914cf4eabc9fb4ffbad68a201",
 "depends_on": [{"spec": "docs/superpowers/specs/2026-12-04-context-provenance-design.md", "kind": "hard"}],
 "writes": [
  {"path": "board/context_sources.py", "mode": "modify"}, {"path": "board/tests/test_context_sources.py", "mode": "modify"},
  {"path": "board/dream_sessions.py", "mode": "create"}, {"path": "board/tests/test_dream_sessions.py", "mode": "create"},
  {"path": "board/dream_check.py", "mode": "modify"}, {"path": "board/tests/test_dream_check.py", "mode": "modify"},
  {"path": "board/dream.py", "mode": "modify"}, {"path": "board/tests/test_dream.py", "mode": "modify"},
  {"path": "board/tests/fixtures/dream/claude", "mode": "modify"},
  {"path": "board/dream_discord.py", "mode": "modify"}, {"path": "board/tests/test_dream_discord.py", "mode": "create"},
  {"path": "claude/dream.md", "mode": "modify"}, {"path": "claude/plugin/skills/remote-discord/SKILL.md", "mode": "modify"}],
 "reads": ["board/metrics_lead.py", "board/planview.py", "board/metrics.py", "board/usage.py", "board/redact.py", "board/tc_env.py",
  "board/paneclass.py", "board/discord_feed.py", "tools/tests/test_lead_rules.zsh", "tools/tests/all.zsh"],
 "produces": ["dream_sessions", "inputs/sessions", "dream.json session_lines", "run.json from_sessions", "drop <id> rule"],
 "consumes": ["context_sources.capture", "context_sources.make_record", "dream.stamp_sources", "dream_check.REF_RE",
  "metrics_lead.lead_session_ids", "planview.lead_entry", "redact.redact_text", "redact.mask_pem_lines"],
 "tests": ["board/tests/test_context_sources.py", "board/tests/test_dream_sessions.py", "board/tests/test_dream_check.py",
  "board/tests/test_dream.py", "board/tests/test_dream_discord.py", "tools/tests/test_lead_rules.zsh"]}
```

## Global Constraints

- **Which sessions** (spec Decisions): lead sessions of this project whose transcript changed since the last run: every top-level `*.jsonl` in `usage.root() / metrics.slug_of(root)` (`~/.claude/projects/<slug of the main checkout>/`), plus the ids of `metrics_lead.lead_session_ids` (lineage) and `planview.lead_entry` (live lead), each kept only when its first 50 rows carry no `agentName` (a teammate) and no `"entrypoint": "sdk-cli"` (a headless `claude -p` run). First night with sessions (no `session_lines` in `dream.json`): the last 3 days.
- **What is kept** (spec Decisions): assistant `text` blocks (not `<synthetic>`, not sidechain); user rows whose `origin.kind` is `human` (not `isMeta`) or `channel` (Discord); `queued_command` attachments with the same origins (messages sent while the lead was busy); AskUserQuestion answers (user rows whose `toolUseResult` has `answers`). Dropped: tool calls and results, thinking, hook and system rows, teammate and task notifications, `[Engine]` / `[Watch]` lines. Each kept text goes through `redact.mask_pem_lines` (whole message) then `redact.redact_text`.
- **File format** `inputs/sessions/<session id>.md`: `# session <id>`, then `## <YYYY-MM-DD>` (UTC day of the row's timestamp) before each day's messages, then one line per message `L<jsonl line>: <role>: <text>`, role ∈ `assistant`, `user`, `user (Discord)`, `user (answer)`; line breaks inside a message become ` ⏎ `. A session that lost older messages to the cap ends with `[cut: <n> older message(s) left out, over the nightly cap of 204800 bytes]`.
- **Cap:** 200 KB = 204800 bytes of `L…` message lines a night, all sessions together, newest first by row timestamp (headings and cut lines are extra, ~2 KB on real data).
- **Citing:** the model's `sources` ref `inputs/sessions/<id>.md:<n>` maps line `n` to its `L<jsonl line>` and becomes `context_sources.capture("session:<id>:<jsonl line>")`, kind `session`; a ref to a heading, the cut line, a blank or missing line, or a transcript that is gone fails the night (`source unreadable: <ref>`), as every check failure does: nothing changes.
- **Quote check:** for an entry cited from a session, every double-quoted span of 8 or more characters (`"…"` or `“…”`, opened at the start or after a space or `(`, closed before a space, `.,;:)!?` or the end) must appear in the cited excerpt, whitespace and ` ⏎ ` folded to single spaces on both sides; otherwise the night fails with `quote not in source: <first 60 chars of the span>`.
- **Watermark:** `dream.json` key `session_lines` = `{session id: last JSONL line read}`, merged into the old map and saved only on an `ok` or `unchanged` night; a failed night leaves it, so the next night reads the same lines again.
- **Skip digest:** `dream.digest(project, root, since)` also hashes `(file name, size, mtime_ns)` of each selected transcript changed after `since`; the check before a run uses `dream_sessions.since_of(state, now)`, the digest stored after a run uses that run's `at`.
- **Review list:** `res["from_sessions"]` = `[{"entry": <entry line[2:82]>, "id": <src id>}]`; written to `run.json` (`from_sessions` key), printed by `render` as `  + <entry> · src:<id>` lines, and posted in the nightly Discord post under `from lead transcripts (reply `drop <id>` to remove one):` as `+ <entry> · src:<id>`, before the summary.
- **Unchanged:** model, flags and timeout (`claude -p --model sonnet --effort medium`, 900 s); the `WEEKLY_MAX` gate; the 8 KB core cap; at most five added entries a night, ledger and session ones together.
- Tests point `HOME`, `TC_CONTEXT_DIR`, `TC_STATE` at temp dirs (`DreamBase` does); no test reads `~/.claude` or `~/.local/state`. Only Task 9 reads the real transcripts, read-only, writing to a `mktemp -d` dir.
- Commits: conventional with scope (`feat(board): …`, `docs(claude): …`), path-scoped (`git add <paths>` then `git commit -m … -- <paths>`), each ending with the attribution trailer your harness specifies.

**User decisions (already made):**
- Nightly approach, inside the condense (user, 2026-12-11, option 1 of 3).
- Added entries follow the condense's placement rules: archive unless they earn a core slot (user, 2026-12-11, A1).
- Review after the fact: the nightly Discord post lists each added entry with its `src:` id; the user replies `drop <id>` and the lead deletes that entry with Edit, then runs `tmux-ctl context lint` (user, 2026-12-11, B1).
- Per-night cap shared with the existing five; watermark per session; quote check fails the night; sessions without a handoff are covered (lead's calls, in the spec).

**Planner assumptions (left to the builder by the spec; listed for the lead):**
- A1 (selection): the scan of the transcript dir already holds the lineage and live-lead transcripts (same dir, same mtime rule); they are passed as `extra_ids` anyway, as the spec names them. Probe 2026-12-11, read-only: 24 transcripts of `agent-board` selected for the last 3 days in 0.11 s, none with `agentName` or `sdk-cli`; the planner's own teammate transcript (rows carry `agentName`) was left out. Across all projects the head rows' `entrypoint` values were `cli` (1566 transcripts), `sdk-cli` (42), `claude-desktop` (6).
- A2 (row shapes, probed on real transcripts 2026-12-11): a Discord message is a `user` row with `isMeta: true` and `origin: {"kind": "channel", "server": "plugin:discord:discord"}`, content `<channel source="plugin:discord:discord" … ts="…">\n<text>\n</channel>`; one that arrives mid-turn is only an `attachment` row of type `queued_command` (`prompt` holds the same tag, `origin` the same kind; seen with origin `human` too: 23 `[Engine]` lines and ~15 typed messages in the last 300 transcripts). A teammate message is a `user` row without `origin` starting `Another Claude session sent a message:`. An AskUserQuestion answer is a `user` row with a `tool_result` block and `toolUseResult` keys `['questions', 'answers', 'annotations']` (transcript `6bcacb4c…`, 2026-12-07). The `[Discord] missed while offline` line arrives typed (`origin.kind` `human`) and is labelled `user (Discord)`.
- A3 (dates): the day headings carry the date the model quotes the user with; the role carries no date.
- A4 (cap and watermark): the watermark advances to the last line of the transcript even when the cap cut older messages, so cut text is not read again (the spec's "old text does not use up the 200 KB"). Rows older than the night's `since` are skipped also for a session seen for the first time (no backfill).
- A5 (quote check scope): only entries cited from `inputs/sessions/`; ledger-cited entries are unchanged (they quote code and rulings, and the spec's check is about the user's words).
- A6 (capture home): `context_sources.capture(..., home=usage.root().parent)`, so the record reads the same `projects/` tree the extractor read.
- A7 (protected file): `claude/plugin/skills/remote-discord/**` is in `docs/superpowers/improve/protected.txt`; under the engine, Task 8's single Edit raises one approval hold for the lead. Its metadata says `protectedWrite`.
- A8 (real check cost): Task 9 runs the extractor on real transcripts and the suites; it does not run a real nightly model call (the fake model covers the pipeline). The first real night after the merge is the live test; the lead reads its `out/run.json` (`from_sessions`) the next morning.

## Review Focus

1. **A Discord message the user sent while the lead was busy** (only a `queued_command` attachment row, no `user` row): it must reach `inputs/sessions/` and its `session:` record must capture it. Pinned by `test_dream_sessions.py::ExtractTest::test_keeps_lead_and_user_words_only` (row 9) and `test_context_sources.py::CaptureTest::test_session_queued_command_attachment`.
2. **A secret in the lead's session** (a token in a tool result, a password typed by the user, a PEM block in a message): never in `inputs/sessions/` nor in `<project>.sources.jsonl`. Pinned by `ExtractTest::test_keeps_lead_and_user_words_only` (`password: ***`, tool result dropped), `ExtractTest::test_multi_line_message_is_folded_and_a_key_is_masked`, `SessionInputTest::test_lead_session_is_an_input_teammate_and_headless_are_not` and `SessionSourceTest::test_entry_cited_from_a_session_gets_a_session_record` (`GH_TOKEN=***` in the excerpt).
3. **The model cites a heading, the cut line or a line past the end**, or Claude Code deleted the transcript between `prepare` and the commit: the night fails and changes nothing. Pinned by `SessionSourceTest::test_citing_a_heading_line_fails_the_night`, `SessionSourceTest::test_a_gone_transcript_fails_the_night` and `WriteInputsTest::test_one_line_per_message_with_day_headings`.
4. **A night with only new chat** (no ledger, report or commit since the last run) still runs, and a night with nothing new still skips. Pinned by `SessionInputTest::test_new_chat_alone_makes_an_unchanged_night_run`.
5. **A failed night** (model error, a lost entry) must not advance the watermark, or that night's words are never read. Pinned by `SessionInputTest::test_failed_night_keeps_the_watermark`; the success path by `SessionInputTest::test_watermark_saved_and_next_night_reads_only_new_lines`.

---

### Task 1: `session:` capture reads `queued_command` rows

**Goal:** `context_sources.capture("session:<id>:<line>")` returns the prompt of a `queued_command` attachment row (a message typed or sent from Discord while the lead was busy), so such a message can be a source.

**Files:**
- Modify: `board/context_sources.py`
- Modify: `board/tests/test_context_sources.py`

**Acceptance Criteria:**
- [ ] `capture("session:sid1:1")` on a `queued_command` attachment row returns its `prompt` text as the excerpt (redacted like every excerpt).
- [ ] Any other attachment row (for example `hook_success`) still raises `ValueError`.
- [ ] Every existing test in `test_context_sources.py` stays green.

**Verify:** `python3 -m unittest discover -s board/tests -p 'test_context_sources.py'` → last line `OK`

**Steps:**

- [ ] **Step 1:** Apply the edits below (the test first).

Edit `board/context_sources.py`: replace this block (it occurs once)

````python
            raise ValueError(f"line {line} is past the end of {p}")
    try:
        content = json.loads(raw)["message"]["content"]
    except (ValueError, KeyError, TypeError):
        raise ValueError(f"no message on line {line} of {p}")
    return _message_text(content)
````

with

````python
            raise ValueError(f"line {line} is past the end of {p}")
    try:
        row = json.loads(raw)
    except ValueError:
        raise ValueError(f"no message on line {line} of {p}")
    att = row.get("attachment") if isinstance(row, dict) else None
    if isinstance(att, dict) and att.get("type") == "queued_command" and isinstance(att.get("prompt"), str):
        return att["prompt"]   # a message typed or sent from Discord while the lead was busy
    try:
        content = row["message"]["content"]
    except (KeyError, TypeError):
        raise ValueError(f"no message on line {line} of {p}")
    return _message_text(content)
````

Edit `board/tests/test_context_sources.py`: replace this block (it occurs once)

````python
        self.assertEqual(capture("session:sid1:2")[2], "second")

    def test_home_argument_wins_over_config_dir(self):
        self.transcript([{"message": {"content": "from home"}}], config=self.tmp / "other")
````

with

````python
        self.assertEqual(capture("session:sid1:2")[2], "second")

    def test_session_queued_command_attachment(self):
        self.transcript([
            {"type": "attachment", "attachment": {"type": "queued_command", "origin": {"kind": "channel"}, "prompt":
                '<channel source="plugin:discord:discord" ts="2026-12-11T16:10:36Z">\nkeep the hold on\n</channel>'}},
            {"type": "attachment", "attachment": {"type": "hook_success", "content": "x"}}])
        self.assertEqual(capture("session:sid1:1")[2],
                         '<channel source="plugin:discord:discord" ts="2026-12-11T16:10:36Z">\nkeep the hold on\n</channel>')
        with self.assertRaises(ValueError):
            capture("session:sid1:2")

    def test_home_argument_wins_over_config_dir(self):
        self.transcript([{"message": {"content": "from home"}}], config=self.tmp / "other")
````


- [ ] **Step 2:** RED: with only the test edit applied, run `python3 -m unittest discover -s board/tests -p 'test_context_sources.py'` → `test_session_queued_command_attachment` errors with `ValueError: no message on line 1`. (Mutation: with the code edit applied, change `"queued_command"` to `"NOPE"` → the test errors again; checked by the planner.)

- [ ] **Step 3:** GREEN: with both edits, the same command ends `OK`.

- [ ] **Step 4:** Commit, path-scoped: `git add board/context_sources.py board/tests/test_context_sources.py` then `git commit -m "feat(board): session capture reads queued_command rows" -- board/context_sources.py board/tests/test_context_sources.py`, the message ending with the attribution trailer your harness specifies.

```json:metadata
{"files": ["board/context_sources.py", "board/tests/test_context_sources.py"], "verifyCommand": "python3 -m unittest discover -s board/tests -p 'test_context_sources.py'", "acceptanceCriteria": ["queued_command attachment row captures its prompt", "other attachment rows raise ValueError", "test_context_sources.py OK"], "modelTier": "mechanical"}
```

---

### Task 2: `board/dream_sessions.py`: pick lead transcripts and write `inputs/sessions/`

**Goal:** A pure module that selects this project's lead transcripts changed since a time, keeps the lead's and the user's words (redacted, one line each) after a per-session watermark, and writes them as `inputs/sessions/<id>.md` under the 200 KB cap.

**Files:**
- Create: `board/dream_sessions.py`
- Create: `board/tests/test_dream_sessions.py`

**Acceptance Criteria:**
- [ ] `select()` keeps only top-level transcripts modified after `since` whose first 50 rows have no `agentName` and no `entrypoint` `sdk-cli`; `extra_ids` that do not exist are ignored.
- [ ] `extract()` keeps exactly: assistant text, typed user text, Discord channel text (tag stripped), `queued_command` prompts, AskUserQuestion answers, `[Discord] missed while offline` lines; drops tool calls and results, thinking, `[Engine]`/`[Watch]`, teammate messages, `isMeta` human rows and `<synthetic>` rows; skips lines up to `after` and rows older than `not_before`.
- [ ] Every kept text is redacted (`mask_pem_lines` then `redact_text`) and folded onto one line with ` ⏎ `.
- [ ] `write_inputs()` writes `# session <id>`, `## <day>` headings and `L<n>: <role>: <text>` lines, keeps the newest messages across sessions up to `cap` bytes of message lines and ends a cut session with the `[cut: …]` line; `jsonl_line()` maps a message line back and raises `ValueError` for any other line.
- [ ] `gather()` reads 3 days on a state without `session_lines`, else from `last_run`, and returns `{sid: last line}` for every selected session.
- [ ] `board/tests/test_dream_sessions.py` starts with `# tier: fast` and runs in well under 2 s.

**Verify:** `python3 -m unittest discover -s board/tests -p 'test_dream_sessions.py' -v` → `Ran 14 tests`, `OK`

**Steps:**

- [ ] **Step 1:** Create the test file and the module below, test first.

Create `board/dream_sessions.py` with exactly this content:

````python
#!/usr/bin/env python3
"""dream_sessions: the lead transcripts the nightly condense reads (spec 2026-12-11-nightly-transcript-observer-design.md).

select() picks this project's lead sessions whose transcript changed since `since`; extract() keeps the messages that
carry the lead's and the user's words; write_inputs() writes them as inputs/sessions/<session id>.md, one line per
message, `L<jsonl line>: <role>: <text>`, newest first under a byte cap. Pure file reads: no model, no network."""
import calendar
import json
import re
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import redact  # noqa: E402

CAP = 200 * 1024        # bytes of message lines (`L…`) a night, all sessions together; headings and cut lines are extra
FIRST_RUN_DAYS = 3      # how far back the first night with transcripts reads
HEAD_LINES = 50         # rows read to classify a transcript
LINE_RE = re.compile(r"^L(\d+): ")
_CHANNEL = re.compile(r"<channel\b[^>]*>\n?(.*?)\n?</channel>", re.S)
_DROP = ("[Engine]", "[Watch]")


def is_lead(path):
    """False for a teammate's transcript (any head row carries agentName) or a headless `claude -p` run
    (entrypoint sdk-cli); True otherwise, also for an unreadable head (the extractor then finds nothing)."""
    try:
        with open(path, "rb") as f:
            for i, raw in enumerate(f):
                if i >= HEAD_LINES:
                    break
                try:
                    d = json.loads(raw)
                except ValueError:
                    continue
                if isinstance(d, dict) and ("agentName" in d or d.get("entrypoint") == "sdk-cli"):
                    return False
    except OSError:
        return False
    return True


def select(tdir, since, extra_ids=()):
    """Paths of lead transcripts in tdir (top level only) modified after `since` (epoch seconds): every *.jsonl
    there, plus `extra_ids` (lineage and live-lead session ids), each kept only when is_lead()."""
    tdir = Path(tdir)
    if not tdir.is_dir():
        return []
    cands = set(tdir.glob("*.jsonl")) | {tdir / f"{sid}.jsonl" for sid in extra_ids if sid}
    out = []
    for p in sorted(cands):
        try:
            if p.stat().st_mtime <= since:
                continue
        except OSError:
            continue
        if is_lead(p):
            out.append(p)
    return out


def _origin(d):
    o = d.get("origin")
    if not isinstance(o, dict) and isinstance(d.get("attachment"), dict):
        o = d["attachment"].get("origin")
    return o.get("kind") if isinstance(o, dict) else None


def _user_text(kind, text):
    """(role, text) for a message from the user, or None."""
    if kind == "channel":
        inner = "\n".join(m.strip() for m in _CHANNEL.findall(text)) or text
        return "user (Discord)", inner
    if kind == "human":
        if text.startswith(_DROP):
            return None
        if text.startswith("[Discord] missed while offline"):
            return "user (Discord)", text
        return "user", text
    return None


def kept(d):
    """(role, raw text) of a transcript row worth reading, else None. Kept: the lead's text blocks; what the user typed
    or sent from Discord (user rows and queued_command attachments); AskUserQuestion answers."""
    if not isinstance(d, dict) or d.get("isSidechain"):
        return None
    t = d.get("type")
    m = d.get("message") if isinstance(d.get("message"), dict) else {}
    c = m.get("content")
    if t == "assistant":
        if m.get("model") == "<synthetic>" or not isinstance(c, list):
            return None
        text = "\n".join(b["text"] for b in c if isinstance(b, dict) and b.get("type") == "text"
                         and isinstance(b.get("text"), str))
        return ("assistant", text) if text.strip() else None
    if t == "user":
        r = d.get("toolUseResult")
        if isinstance(r, dict) and "answers" in r and isinstance(c, list):
            parts = []
            for b in c:
                if isinstance(b, dict) and b.get("type") == "tool_result":
                    v = b.get("content")
                    parts += [v] if isinstance(v, str) else [x.get("text", "") for x in v if isinstance(x, dict)] \
                        if isinstance(v, list) else []
            text = "\n".join(parts)
            return ("user (answer)", text) if text.strip() else None
        if isinstance(c, list):
            if any(isinstance(b, dict) and b.get("type") == "tool_result" for b in c):
                return None
            c = "\n".join(b["text"] for b in c if isinstance(b, dict) and b.get("type") == "text"
                          and isinstance(b.get("text"), str))
        if not isinstance(c, str) or not c.strip():
            return None
        kind = _origin(d)
        if kind == "human" and d.get("isMeta"):
            return None
        return _user_text(kind, c)
    if t == "attachment":
        a = d.get("attachment")
        if isinstance(a, dict) and a.get("type") == "queued_command" and isinstance(a.get("prompt"), str) \
                and a["prompt"].strip():
            return _user_text(_origin(d), a["prompt"])
    return None


def clean(text):
    """Redacted (PEM lines masked over the whole message first, then redact_text) and folded onto one line."""
    text = redact.redact_text(redact.mask_pem_lines(text))
    return " ⏎ ".join(l.strip() for l in text.split("\n") if l.strip())


def extract(path, after=0, not_before=""):
    """([(jsonl line, timestamp, role, one-line text)], last line number). Only lines after `after`, and only rows whose
    timestamp is not before `not_before` (an ISO string; "" keeps all)."""
    msgs, n = [], 0
    try:
        with open(path, "rb") as f:
            for n, raw in enumerate(f, 1):
                if n <= after:
                    continue
                try:
                    d = json.loads(raw.decode("utf-8", "replace"))
                except ValueError:
                    continue
                k = kept(d)
                if not k:
                    continue
                ts = d.get("timestamp") if isinstance(d.get("timestamp"), str) else ""
                if not ts and isinstance(d.get("attachment"), dict):
                    ts = str(d["attachment"].get("timestamp") or "")
                if not_before and ts and ts < not_before:
                    continue
                text = clean(k[1])
                if text:
                    msgs.append((n, ts, k[0], text))
    except OSError:
        return [], after
    return msgs, max(n, after)


def write_inputs(out_dir, sessions, cap=CAP):
    """Write <out_dir>/<sid>.md for each sid in `sessions` ({sid: [(line, ts, role, text)]}) that keeps a message.
    The newest messages across all sessions are kept until `cap` bytes; a session that lost older messages ends with a
    `[cut: …]` line. A `## <YYYY-MM-DD>` line goes before the first message of each day. -> {sid: kept count}."""
    rows = sorted(((ts, sid, ln, role, text) for sid, ms in sessions.items() for ln, ts, role, text in ms), reverse=True)
    keep, used, cut = {}, 0, {}
    for ts, sid, ln, role, text in rows:
        line = f"L{ln}: {role}: {text}\n"
        size = len(line.encode("utf-8"))
        if used + size > cap:
            cut[sid] = cut.get(sid, 0) + 1
            continue
        used += size
        keep.setdefault(sid, []).append((ln, ts, line))
    out_dir = Path(out_dir)
    for sid, items in keep.items():
        items.sort()
        out, day = [f"# session {sid}\n"], None
        for ln, ts, line in items:
            if ts[:10] != day:
                day = ts[:10]
                out.append(f"## {day or 'undated'}\n")
            out.append(line)
        if cut.get(sid):
            out.append(f"[cut: {cut[sid]} older message(s) left out, over the nightly cap of {cap} bytes]\n")
        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / f"{sid}.md").write_text("".join(out), encoding="utf-8")
    return {sid: len(v) for sid, v in keep.items()}


def jsonl_line(md_path, n):
    """The JSONL line number that line `n` of an inputs/sessions file stands for; ValueError for a line that is not
    a message line (a heading, the cut line, blank, past the end)."""
    lines = Path(md_path).read_text(encoding="utf-8", errors="replace").split("\n")
    if not 1 <= n <= len(lines):
        raise ValueError(f"line {n} is past the end")
    m = LINE_RE.match(lines[n - 1])
    if not m:
        raise ValueError(f"line {n} is not a message line")
    return int(m.group(1))


def since_of(state, now):
    """Epoch seconds the night reads from: dream.json's last_run once a night has read sessions (`session_lines`
    is there), else FIRST_RUN_DAYS back."""
    if isinstance(state.get("session_lines"), dict):
        try:
            return calendar.timegm(time.strptime(state.get("last_run"), "%Y-%m-%dT%H:%M:%SZ"))
        except (TypeError, ValueError):
            pass
    return now - FIRST_RUN_DAYS * 86400


def signature(tdir, since):
    """[(file name, size, mtime_ns)] of the transcripts select() picks: the skip digest's share of the sessions."""
    out = []
    for p in select(tdir, since):
        try:
            st = p.stat()
        except OSError:
            continue
        out.append((p.name, st.st_size, st.st_mtime_ns))
    return out


def gather(tdir, state, now, extra_ids=()):
    """Read the sessions for one night. state is dream.json (`last_run`, `session_lines`: {sid: last JSONL line read}).
    -> ({sid: messages}, {sid: last line now}) for every selected session, also those that kept nothing."""
    since = since_of(state, now)
    lines = state.get("session_lines") if isinstance(state.get("session_lines"), dict) else {}
    not_before = time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(since))
    msgs, marks = {}, {}
    for p in select(tdir, since, extra_ids):
        sid = p.name[:-6]
        after = lines.get(sid, 0)
        ms, end = extract(p, after if isinstance(after, int) and not isinstance(after, bool) else 0, not_before)
        marks[sid] = end
        if ms:
            msgs[sid] = ms
    return msgs, marks
````

Create `board/tests/test_dream_sessions.py` with exactly this content:

````python
# tier: fast
"""dream_sessions: which lead transcripts the nightly condense reads and what it keeps of them."""
import calendar
import json
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import dream_sessions as S  # noqa: E402

TS = "2026-12-11T15:31:58.374Z"
NOW = calendar.timegm((2026, 12, 11, 20, 0, 0))
DISCORD = ('<channel source="plugin:discord:discord" chat_id="1" message_id="2" user="u" ts="2026-12-11T15:31:58Z">\n'
           'Keep the awake hold on despite the pause\n</channel>')


def lead_rows(ts=TS):
    return [
        {"type": "user", "origin": {"kind": "human"}, "entrypoint": "cli", "timestamp": ts,
         "message": {"content": "Read the handoff and continue"}},
        {"type": "assistant", "timestamp": ts, "message": {"model": "claude-opus-5-5", "content": [
            {"type": "thinking", "thinking": "THINKING WORDS"}, {"type": "text", "text": "The engine holds the queue."}]}},
        {"type": "assistant", "timestamp": ts, "message": {"content": [
            {"type": "tool_use", "name": "Bash", "input": {"command": "TOOL CALL WORDS"}}]}},
        {"type": "user", "timestamp": ts, "message": {"content": [
            {"type": "tool_result", "content": "TOOL RESULT GH_TOKEN=ghp_FAKEFAKE1234567890"}]}},
        {"type": "user", "isMeta": True, "origin": {"kind": "channel", "server": "plugin:discord:discord"},
         "timestamp": ts, "message": {"content": DISCORD}},
        {"type": "user", "origin": {"kind": "human"}, "timestamp": ts,
         "message": {"content": "[Engine] awaiting you: ENGINE WORDS"}},
        {"type": "user", "timestamp": ts, "toolUseResult": {"questions": [], "answers": {"Merge?": "Push and open a PR"}},
         "message": {"content": [{"type": "tool_result", "content": 'Your questions have been answered: "Merge?"="Push and open a PR".'}]}},
        {"type": "user", "timestamp": ts,
         "message": {"content": "Another Claude session sent a message:\n<teammate-message>TEAMMATE MESSAGE</teammate-message>"}},
        {"type": "attachment", "timestamp": ts, "attachment": {"type": "queued_command", "origin": {"kind": "human"},
                                                               "prompt": "use password: hunter2hunter2hunter22 for the db"}},
        {"type": "user", "isMeta": True, "origin": {"kind": "human"}, "timestamp": ts,
         "message": {"content": "<system-reminder>REMINDER WORDS</system-reminder>"}},
        {"type": "assistant", "timestamp": ts, "message": {"model": "<synthetic>", "content": [
            {"type": "text", "text": "SYNTHETIC WORDS"}]}},
        {"type": "user", "origin": {"kind": "human"}, "timestamp": ts,
         "message": {"content": "[Discord] missed while offline (15:00Z): merge it"}},
    ]


class Base(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tdir = Path(tmp.name) / "projects" / "-repo"
        self.tdir.mkdir(parents=True)

    def write(self, sid, rows, mtime=NOW - 3600):
        p = self.tdir / f"{sid}.jsonl"
        p.write_text("".join((r if isinstance(r, str) else json.dumps(r)) + "\n" for r in rows))
        os.utime(p, (mtime, mtime))
        return p


class ExtractTest(Base):
    def test_keeps_lead_and_user_words_only(self):
        msgs, last = S.extract(self.write("lead1", lead_rows()))
        self.assertEqual(last, 12)
        self.assertEqual([(n, role, text) for n, _, role, text in msgs], [
            (1, "user", "Read the handoff and continue"),
            (2, "assistant", "The engine holds the queue."),
            (5, "user (Discord)", "Keep the awake hold on despite the pause"),
            (7, "user (answer)", 'Your questions have been answered: "Merge?"="Push and open a PR".'),
            (9, "user", "use password: *** for the db"),
            (12, "user (Discord)", "[Discord] missed while offline (15:00Z): merge it"),
        ])

    def test_after_skips_lines_already_read(self):   # mutation: drop the `n <= after` check -> line 1 comes back
        msgs, last = S.extract(self.write("lead1", lead_rows()), after=5)
        self.assertEqual([m[0] for m in msgs], [7, 9, 12])
        self.assertEqual(last, 12)

    def test_not_before_drops_older_rows(self):
        rows = lead_rows("2026-12-01T00:00:00.000Z")[:2] + lead_rows()[:2]
        msgs, _ = S.extract(self.write("lead1", rows), not_before="2026-12-10T00:00:00")
        self.assertEqual([m[0] for m in msgs], [3, 4])

    def test_multi_line_message_is_folded_and_a_key_is_masked(self):
        text = "first\n\n  second\n-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASC\n-----END PRIVATE KEY-----\nlast"
        msgs, _ = S.extract(self.write("lead1", [{"type": "assistant", "timestamp": TS,
                                                   "message": {"content": [{"type": "text", "text": text}]}}]))
        self.assertEqual(msgs[0][3], "first ⏎ second ⏎ *** ⏎ *** ⏎ *** ⏎ last")
        self.assertNotIn("MIIEvQ", msgs[0][3])

    def test_unreadable_and_bad_lines(self):
        p = self.write("lead1", ["not json", "[1]", {"type": "summary"}] + lead_rows()[:1])
        self.assertEqual([m[0] for m in S.extract(p)[0]], [4])
        self.assertEqual(S.extract(self.tdir / "gone.jsonl", after=7), ([], 7))


class SelectTest(Base):
    def test_teammates_headless_and_old_transcripts_are_left_out(self):
        self.write("lead1", lead_rows())
        self.write("old1", lead_rows(), mtime=NOW - 10 * 86400)
        self.write("mate1", [dict(r, agentName="pr34-fix") for r in lead_rows()])
        self.write("head1", [dict(r, entrypoint="sdk-cli") for r in lead_rows()])
        (self.tdir / "subagents").mkdir()
        self.write("subagents/sub1", lead_rows())
        self.assertEqual([p.name for p in S.select(self.tdir, NOW - 86400)], ["lead1.jsonl"])

    def test_extra_ids_that_do_not_exist_are_ignored(self):
        self.write("lead1", lead_rows())
        self.assertEqual([p.name for p in S.select(self.tdir, NOW - 86400, {"nosuch", ""})], ["lead1.jsonl"])

    def test_missing_dir(self):
        self.assertEqual(S.select(self.tdir / "nope", 0), [])

    def test_signature_lists_selected_files(self):
        p = self.write("lead1", lead_rows())
        self.write("mate1", [dict(r, agentName="x") for r in lead_rows()])
        st = p.stat()
        self.assertEqual(S.signature(self.tdir, NOW - 86400), [("lead1.jsonl", st.st_size, st.st_mtime_ns)])


class GatherTest(Base):
    def test_first_night_reads_three_days_then_from_last_run_and_watermark(self):
        self.write("lead1", lead_rows())
        msgs, marks = S.gather(self.tdir, {}, NOW)
        self.assertEqual((len(msgs["lead1"]), marks), (6, {"lead1": 12}))
        state = {"last_run": "2026-12-11T19:00:00Z", "session_lines": {"lead1": 12}}
        self.assertEqual(S.gather(self.tdir, state, NOW), ({}, {}))   # mtime 19:00 is not after last_run
        p = self.write("lead1", lead_rows() + [{"type": "assistant", "timestamp": "2026-12-11T19:30:00.000Z",
                                                "message": {"content": [{"type": "text", "text": "new text"}]}}],
                       mtime=NOW - 600)
        msgs, marks = S.gather(self.tdir, state, NOW)
        self.assertEqual(([m[3] for m in msgs["lead1"]], marks), (["new text"], {"lead1": 13}))
        self.assertTrue(p.exists())

    def test_since_of(self):
        self.assertEqual(S.since_of({}, NOW), NOW - 3 * 86400)
        self.assertEqual(S.since_of({"last_run": "2026-12-11T19:00:00Z"}, NOW), NOW - 3 * 86400)
        self.assertEqual(S.since_of({"last_run": "2026-12-11T19:00:00Z", "session_lines": {}}, NOW), NOW - 3600)
        self.assertEqual(S.since_of({"last_run": "junk", "session_lines": {}}, NOW), NOW - 3 * 86400)


class WriteInputsTest(Base):
    def test_one_line_per_message_with_day_headings(self):
        out = self.tdir.parent / "inputs" / "sessions"
        msgs = {"s1": [(3, "2026-12-10T10:00:00Z", "user", "a"), (9, "2026-12-11T10:00:00Z", "assistant", "b")]}
        self.assertEqual(S.write_inputs(out, msgs), {"s1": 2})
        self.assertEqual((out / "s1.md").read_text(),
                         "# session s1\n## 2026-12-10\nL3: user: a\n## 2026-12-11\nL9: assistant: b\n")
        self.assertEqual(S.jsonl_line(out / "s1.md", 3), 3)
        self.assertEqual(S.jsonl_line(out / "s1.md", 5), 9)
        for n in (0, 1, 2, 4, 6, 99):
            with self.subTest(n=n), self.assertRaises(ValueError):
                S.jsonl_line(out / "s1.md", n)

    def test_cap_keeps_newest_across_sessions_and_marks_the_cut(self):   # mutation: sort oldest first -> "old" is kept
        out = self.tdir.parent / "inputs" / "sessions"
        msgs = {"s1": [(1, "2026-12-10T00:00:00Z", "user", "old " + "x" * 50)],
                "s2": [(4, "2026-12-11T00:00:00Z", "assistant", "new " + "y" * 50)]}
        self.assertEqual(S.write_inputs(out, msgs, cap=100), {"s2": 1})
        self.assertFalse((out / "s1.md").exists())
        msgs["s2"].insert(0, (2, "2026-12-10T12:00:00Z", "user", "mid " + "z" * 50))
        S.write_inputs(out, msgs, cap=100)
        self.assertEqual((out / "s2.md").read_text().split("\n")[-2],
                         "[cut: 1 older message(s) left out, over the nightly cap of 100 bytes]")

    def test_default_cap_is_200_kb(self):
        self.assertEqual(S.CAP, 200 * 1024)


if __name__ == "__main__":
    unittest.main()
````


- [ ] **Step 2:** RED: with only the test file present, `python3 -m unittest discover -s board/tests -p 'test_dream_sessions.py'` fails with `ModuleNotFoundError: No module named 'dream_sessions'`.

- [ ] **Step 3:** GREEN: with the module, the Verify command runs 14 tests, `OK`.

- [ ] **Step 4:** Mutations (each must make the named test fail; revert after): in `extract`, `if n <= after:` → `if False:` fails `test_after_skips_lines_already_read`; in `write_inputs`, `reverse=True)` → `reverse=False)` fails `test_cap_keeps_newest_across_sessions_and_marks_the_cut`. (Both checked by the planner.)

- [ ] **Step 5:** Commit, path-scoped: `git add board/dream_sessions.py board/tests/test_dream_sessions.py` then `git commit -m "feat(board): dream_sessions extracts lead transcripts for the condense" -- board/dream_sessions.py board/tests/test_dream_sessions.py`, the message ending with the attribution trailer your harness specifies.

```json:metadata
{"files": ["board/dream_sessions.py", "board/tests/test_dream_sessions.py"], "verifyCommand": "python3 -m unittest discover -s board/tests -p 'test_dream_sessions.py' -v", "acceptanceCriteria": ["select drops teammates, headless, old and subdir transcripts", "extract keeps exactly the listed rows, after watermark and not_before", "texts redacted and folded with ⏎", "write_inputs format, cap newest-first, cut line; jsonl_line maps and refuses non-message lines", "gather window: 3 days first, then last_run; marks for every selected session", "test file fast tier, 14 tests OK"], "modelTier": "mechanical", "oneDeliverable": "one new module and its test file"}
```

---

### Task 3: `dream_check`: accept `inputs/sessions/` refs and check quotes

**Goal:** The report's `sources` may cite `inputs/sessions/<id>.md:<line>`, and `dream_check.unquoted(line, excerpt)` names the first double-quoted span of an entry that its excerpt does not hold.

**Files:**
- Modify: `board/dream_check.py`
- Modify: `board/tests/test_dream_check.py`

**Acceptance Criteria:**
- [ ] `report_problem` accepts `inputs/sessions/<id>.md:<n>` (id of `[A-Za-z0-9_-]`) and still refuses `inputs/sessions/a/b.md:1`, `…:0` and `….jsonl:3`; its refusal text names the three ref forms.
- [ ] `unquoted` returns None when each 8+ character quoted span (straight or curly quotes) is in the excerpt with whitespace and ` ⏎ ` folded, and returns the span otherwise; a quote pair split across words (`"a" and then the other "b"`) is not a span.
- [ ] Every existing `test_dream_check.py` test stays green.

**Verify:** `python3 -m unittest discover -s board/tests -p 'test_dream_check.py'` → last line `OK`

**Steps:**

- [ ] **Step 1:** Apply the edits below (tests first).

Edit `board/dream_check.py`: replace this block (it occurs once)

````python
                      r"( · archived \d{4}-\d{2}-\d{2})?( · stale: .+ gone)?$")
SRC_RE = re.compile(r" · src:([a-z2-7]{6}(?:,[a-z2-7]{6})*)")
REF_RE = re.compile(r"inputs/(?:ledgers/[^/]+/progress\.md|reports/[^/]+\.md):[1-9]\d*")
SUFFIX_RE = re.compile(r"( · archived \d{4}-\d{2}-\d{2})?( · stale: .+ gone)?$")
FILES_RE = re.compile(r"\(files: ([^)]*)\)")
````

with

````python
                      r"( · archived \d{4}-\d{2}-\d{2})?( · stale: .+ gone)?$")
SRC_RE = re.compile(r" · src:([a-z2-7]{6}(?:,[a-z2-7]{6})*)")
REF_RE = re.compile(r"inputs/(?:ledgers/[^/]+/progress\.md|reports/[^/]+\.md|sessions/[A-Za-z0-9_-]+\.md):[1-9]\d*")
# a double-quoted span of 8+ characters: opened at the start or after a space or (, closed before a space, punctuation or the end
QUOTE_RE = re.compile(r'(?:^|(?<=[\s(]))(?:"([^"\n]{8,}?)"|\u201c([^\u201d\n]{8,}?)\u201d)(?=[\s.,;:)!?]|$)')
SUFFIX_RE = re.compile(r"( · archived \d{4}-\d{2}-\d{2})?( · stale: .+ gone)?$")
FILES_RE = re.compile(r"\(files: ([^)]*)\)")
````

Edit `board/dream_check.py`: replace this block (it occurs once)

````python
        if not (isinstance(s, dict) and isinstance(s.get("entry"), str) and isinstance(s.get("ref"), str)
                and REF_RE.fullmatch(s["ref"])):
            return ("sources item needs entry and ref (inputs/ledgers/<n>/progress.md:<line> "
                    "or inputs/reports/<f>.md:<line>)")
    return None

````

with

````python
        if not (isinstance(s, dict) and isinstance(s.get("entry"), str) and isinstance(s.get("ref"), str)
                and REF_RE.fullmatch(s["ref"])):
            return ("sources item needs entry and ref (inputs/ledgers/<n>/progress.md:<line>, "
                    "inputs/reports/<f>.md:<line> or inputs/sessions/<id>.md:<line>)")
    return None


def unquoted(line, excerpt):
    """The first double-quoted span (8+ characters) of an entry line that its excerpt does not hold verbatim, runs of
    whitespace and the extractor's ⏎ folded to one space on both sides; None when every quote is there."""
    hay = " ".join(excerpt.replace("\u23ce", " ").split())
    for m in QUOTE_RE.finditer(line):
        q = " ".join((m.group(1) or m.group(2)).split())
        if q not in hay:
            return q
    return None

````

Edit `board/tests/test_dream_check.py`: replace this block (it occurs once)

````python
    def test_report_sources_shape(self):
        self.assertIsNone(dc.report_problem(REPORT))
        for ref in (self.REF, "inputs/reports/r1.md:12"):
            self.assertIsNone(dc.report_problem(rep(sources=[{"entry": "e", "ref": ref}])), ref)
        want = ("sources item needs entry and ref (inputs/ledgers/<n>/progress.md:<line> "
                "or inputs/reports/<f>.md:<line>)")
        for item in ({"entry": 1}, {"entry": 1, "ref": self.REF}, {"entry": "e", "ref": "../etc/passwd:1"},
                     {"entry": "e", "ref": "inputs/reports/a/b.md:1"}, {"entry": "e", "ref": "inputs/reports/r1.md:0"},
                     {"entry": "e", "ref": "inputs/reports/r1.md"}, {"entry": "e", "ref": self.REF + "\n"},
                     {"entry": "e", "ref": "inputs/gitlog.txt:1"}, "x"):
            self.assertEqual(dc.report_problem(rep(sources=[item])), want, item)
        self.assertEqual(dc.report_problem(rep(sources={})), "sources is not a list")


````

with

````python
    def test_report_sources_shape(self):
        self.assertIsNone(dc.report_problem(REPORT))
        for ref in (self.REF, "inputs/reports/r1.md:12", "inputs/sessions/2bd96284-501f-49cf.md:7"):
            self.assertIsNone(dc.report_problem(rep(sources=[{"entry": "e", "ref": ref}])), ref)
        want = ("sources item needs entry and ref (inputs/ledgers/<n>/progress.md:<line>, "
                "inputs/reports/<f>.md:<line> or inputs/sessions/<id>.md:<line>)")
        for item in ({"entry": 1}, {"entry": 1, "ref": self.REF}, {"entry": "e", "ref": "../etc/passwd:1"},
                     {"entry": "e", "ref": "inputs/reports/a/b.md:1"}, {"entry": "e", "ref": "inputs/reports/r1.md:0"},
                     {"entry": "e", "ref": "inputs/reports/r1.md"}, {"entry": "e", "ref": self.REF + "\n"},
                     {"entry": "e", "ref": "inputs/gitlog.txt:1"}, {"entry": "e", "ref": "inputs/sessions/a/b.md:1"},
                     {"entry": "e", "ref": "inputs/sessions/s1.md:0"}, {"entry": "e", "ref": "inputs/sessions/s1.jsonl:3"}, "x"):
            self.assertEqual(dc.report_problem(rep(sources=[item])), want, item)
        self.assertEqual(dc.report_problem(rep(sources={})), "sources is not a list")


class UnquotedTest(unittest.TestCase):
    EX = '<channel source="plugin:discord:discord" ts="2026-12-11T16:10:36Z">\nKeep the awake hold on\ndespite the pause\n</channel>'

    def test_quote_found_verbatim_passes(self):   # mutation: return the first span unconditionally -> this fails
        for line in ('- the user (2026-12-11): "Keep the awake hold on despite the pause" (files: none) · 2026-12-11',
                     '- the user said \u201cKeep the awake hold on\u201d, so it stays (files: none) · 2026-12-11',
                     '- no quotes here (files: none) · 2026-12-11',
                     '- short "on" quotes are not checked (files: none) · 2026-12-11'):
            self.assertIsNone(dc.unquoted(line, self.EX), line)

    def test_quote_missing_or_changed_is_returned(self):   # mutation: `return None` at the top -> this fails
        self.assertEqual(dc.unquoted('- the user (2026-12-11): "keep the awake hold off" (files: none) · 2026-12-11', self.EX),
                         "keep the awake hold off")
        self.assertEqual(dc.unquoted('- the user: "Keep the hold on, always" (files: none) · 2026-12-11', self.EX),
                         "Keep the hold on, always")

    def test_folded_message_text_matches(self):
        self.assertIsNone(dc.unquoted('- "hold on despite the pause" (files: none) · 2026-12-11',
                                      "L748: user (Discord): Keep the awake hold on \u23ce despite the pause"))

    def test_a_quote_inside_a_word_pair_is_not_a_span(self):
        self.assertIsNone(dc.unquoted('- set "a" and then the other "b" too (files: none) · 2026-12-11', self.EX))


````


- [ ] **Step 2:** RED: with only the test edits, the Verify command fails: `test_report_sources_shape` on the sessions ref and `UnquotedTest` with `AttributeError: … has no attribute 'unquoted'`.

- [ ] **Step 3:** GREEN: with the code edits, the Verify command ends `OK`. Mutation: insert `return None` as the first line of `unquoted`'s body → `test_quote_missing_or_changed_is_returned` fails (checked by the planner).

- [ ] **Step 4:** Commit, path-scoped: `git add board/dream_check.py board/tests/test_dream_check.py` then `git commit -m "feat(board): dream_check accepts session refs and checks quotes" -- board/dream_check.py board/tests/test_dream_check.py`, the message ending with the attribution trailer your harness specifies.

```json:metadata
{"files": ["board/dream_check.py", "board/tests/test_dream_check.py"], "verifyCommand": "python3 -m unittest discover -s board/tests -p 'test_dream_check.py'", "acceptanceCriteria": ["sessions ref accepted, bad forms refused, new refusal text", "unquoted: found → None, missing/changed → span, word pairs ignored", "test_dream_check.py OK"], "modelTier": "mechanical", "oneDeliverable": "the condense check's two rules for session sources, one module"}
```

---

### Task 4: The condense writes the session inputs, digests them and keeps a watermark

**Goal:** `dream.prepare` writes `inputs/sessions/` for the lead sessions since the last run, the skip digest covers those transcripts, and an `ok`/`unchanged` night saves `session_lines` in `dream.json` so the next night reads only new lines.

**Files:**
- Modify: `board/dream.py`
- Modify: `board/tests/test_dream.py`

**Acceptance Criteria:**
- [ ] A night writes `inputs/sessions/lead1.md` for the lead transcript only (not a teammate's or a `sdk-cli` one), byte-equal to the expected text, and no `ghp_` string anywhere under the run's `inputs/`.
- [ ] After an ok night `dream.json` has `session_lines` `{"lead1": 4}`; after one new message the next night's file holds only `L5: assistant: a new fact` and the mark becomes 5.
- [ ] A night with nothing new prints `dream: p skipped, unchanged sources`; one new message in the transcript alone makes the next night run.
- [ ] A failed night writes no `session_lines`; the next good night reads line 1 again.
- [ ] Every existing `test_dream.py` test stays green (`LaunchdLookupTest` needs a git checkout and a scratch tmux; it passes in a worktree).

**Verify:** `python3 -m unittest discover -s board/tests -p 'test_dream.py'` → last line `OK` (about 45-70 s)

**Steps:**

- [ ] **Step 1:** Apply the edits below. The test classes go in first; Task 2's `board/dream_sessions.py` must be present.

Edit `board/dream.py`: replace this block (it occurs once)

````python
import dream_discord  # noqa: E402
import dream_paths as P  # noqa: E402
import metrics  # noqa: E402
import paneclass  # noqa: E402
import redact  # noqa: E402
import relay  # noqa: E402
````

with

````python
import dream_discord  # noqa: E402
import dream_paths as P  # noqa: E402
import dream_sessions  # noqa: E402
import metrics  # noqa: E402
import metrics_lead  # noqa: E402
import paneclass  # noqa: E402
import planview  # noqa: E402
import redact  # noqa: E402
import relay  # noqa: E402
````

Edit `board/dream.py`: replace this block (it occurs once)

````python


def digest(project, root):
    """sha1 over the core, the archive, each ledger progress.md and top-level report (path and bytes, sorted), the byte
    total of the observer log dir and the repo's HEAD sha."""
    h = hashlib.sha1()
    h.update(_rd(context.context_path(project)) + b"\0" + _rd(context.archive_path(project)) + b"\0")
````

with

````python


def transcript_dir(root):
    """Where Claude Code keeps the transcripts of sessions started in `root` (the main checkout, not its worktrees)."""
    return usage.root() / metrics.slug_of(root)


def lead_ids(project, root, since, now):
    """Session ids the lineage file names for [since, now], plus the live lead's (tmux session `project`)."""
    ids = set(metrics_lead.lead_session_ids(transcript_dir(root), tc_env.lineage_dir() / f"{Path(root).name}.jsonl",
                                            since, now))

    def tmux(*args):
        r = subprocess.run(paneclass.tmux_cmd() + list(args), capture_output=True, text=True, timeout=10)
        if r.returncode:
            raise OSError(r.stderr.strip())
        return r.stdout
    sid = planview.lead_entry(project, usage.root().parent, tmux)[0]
    return ids | ({sid} if sid else set())


def digest(project, root, since=None):
    """sha1 over the core, the archive, each ledger progress.md and top-level report (path and bytes, sorted), the byte
    total of the observer log dir and the repo's HEAD sha; with `since`, also the name, size and mtime of each lead
    transcript changed after it (dream_sessions.signature)."""
    h = hashlib.sha1()
    h.update(_rd(context.context_path(project)) + b"\0" + _rd(context.archive_path(project)) + b"\0")
````

Edit `board/dream.py`: replace this block (it occurs once)

````python
    total = sum(f.stat().st_size for f in od.glob("*.md") if f.is_file()) if od.is_dir() else 0
    h.update(f"observer:{total}\0head:{_head(root)}".encode())
    return h.hexdigest()

````

with

````python
    total = sum(f.stat().st_size for f in od.glob("*.md") if f.is_file()) if od.is_dir() else 0
    h.update(f"observer:{total}\0head:{_head(root)}".encode())
    if since is not None:
        for name, size, mtime in dream_sessions.signature(transcript_dir(root), since):
            h.update(f"\0session:{name}:{size}:{mtime}".encode())
    return h.hexdigest()

````

Edit `board/dream.py`: replace this block (it occurs once)

````python

def prepare(run_dir, project, root, state, core, archive, now):
    """Build the run dir the prompt reads (the `inputs/ contract` of Task 3's report). core and archive are the texts."""
    run_dir = Path(run_dir)
    (run_dir / "out").mkdir(parents=True, exist_ok=True)
````

with

````python

def prepare(run_dir, project, root, state, core, archive, now):
    """Build the run dir the prompt reads (the `inputs/ contract` of Task 3's report). core and archive are the texts.
    -> {session id: last JSONL line read} for the lead sessions written under inputs/sessions/."""
    run_dir = Path(run_dir)
    (run_dir / "out").mkdir(parents=True, exist_ok=True)
````

Edit `board/dream.py`: replace this block (it occurs once)

````python
                     if p != "none" and not p.startswith(("~/", "/")) and not (Path(root) / p).exists())
    (inp / "missing-files.txt").write_text("".join(m + "\n" for m in missing))


````

with

````python
                     if p != "none" and not p.startswith(("~/", "/")) and not (Path(root) / p).exists())
    (inp / "missing-files.txt").write_text("".join(m + "\n" for m in missing))
    msgs, marks = dream_sessions.gather(transcript_dir(root), state, now,
                                        lead_ids(project, root, dream_sessions.since_of(state, now), now))
    dream_sessions.write_inputs(inp / "sessions", msgs)
    return marks


````

Edit `board/dream.py`: replace this block (it occurs once)

````python
    res = {"project": project, "run": run, "outcome": "skipped", "dry_run": dry_run, "failures": 0, "at": P.iso_utc(now),
           "check": None, "counts": None, "cost_usd": None, "tokens": None, "duration_s": 0, "proposals": [],
           "contradictions": [], "posted": False, "message": None, "diff": "", "notice": None, "summary": "", "lint": None}
    state = P.load(project)
    res["failures"] = state.get("failures", 0) if isinstance(state.get("failures"), int) else 0
````

with

````python
    res = {"project": project, "run": run, "outcome": "skipped", "dry_run": dry_run, "failures": 0, "at": P.iso_utc(now),
           "check": None, "counts": None, "cost_usd": None, "tokens": None, "duration_s": 0, "proposals": [],
           "contradictions": [], "posted": False, "message": None, "diff": "", "notice": None, "summary": "", "lint": None,
           "from_sessions": [], "session_lines": None}
    state = P.load(project)
    res["failures"] = state.get("failures", 0) if isinstance(state.get("failures"), int) else 0
````

Edit `board/dream.py`: replace this block (it occurs once)

````python
    run_dir = None
    try:
        before = digest(project, root)
        if not force and state.get("sources_digest") == before:
            res["message"] = f"dream: {project} skipped, unchanged sources"
````

with

````python
    run_dir = None
    try:
        before = digest(project, root, dream_sessions.since_of(state, now))
        if not force and state.get("sources_digest") == before:
            res["message"] = f"dream: {project} skipped, unchanged sources"
````

Edit `board/dream.py`: replace this block (it occurs once)

````python
        if problems:
            return f"{name} invalid: {problems[0]}"
    prepare(run_dir, project, root, state, old_core, arch_work, now)
    fail, info = run_model(run_dir, project, now)
    res.update({k: v for k, v in info.items() if k in ("cost_usd", "tokens")})
````

with

````python
        if problems:
            return f"{name} invalid: {problems[0]}"
    res["session_lines"] = prepare(run_dir, project, root, state, old_core, arch_work, now)
    fail, info = run_model(run_dir, project, now)
    res.update({k: v for k, v in info.items() if k in ("cost_usd", "tokens")})
````

Edit `board/dream.py`: replace this block (it occurs once)

````python
        out.mkdir(parents=True, exist_ok=True)
    ok = res["outcome"] in ("ok", "unchanged")
    sd = digest(project, root) if ok else None
    try:
        lock = context.locked(project, wait=30)
````

with

````python
        out.mkdir(parents=True, exist_ok=True)
    ok = res["outcome"] in ("ok", "unchanged")
    sd = digest(project, root, P.parse_iso(res["at"])) if ok else None
    try:
        lock = context.locked(project, wait=30)
````

Edit `board/dream.py`: replace this block (it occurs once)

````python
        if ok:
            d.update({"last_run": res["at"], "sources_digest": sd, "failures": 0})
            if res["outcome"] == "ok":   # `run`, `reverted` and `last_report` follow the last run that committed: an unchanged night keeps Revert possible
                d.update({"last_report": str(out / "report.json"), "run": run, "reverted": None})
````

with

````python
        if ok:
            d.update({"last_run": res["at"], "sources_digest": sd, "failures": 0})
            marks = d.get("session_lines") if isinstance(d.get("session_lines"), dict) else {}
            d["session_lines"] = dict(marks, **(res.get("session_lines") or {}))   # read up to here; never again
            if res["outcome"] == "ok":   # `run`, `reverted` and `last_report` follow the last run that committed: an unchanged night keeps Revert possible
                d.update({"last_report": str(out / "report.json"), "run": run, "reverted": None})
````

Edit `board/tests/test_dream.py`: replace this block (it occurs once)

````python
class ReportTest(DreamBase):
````

with

````python
class SessionBase(DreamBase):
    """A lead transcript lead1 (plus a teammate's and a headless one) where Claude Code keeps the repo's transcripts."""
    DISCORD = ('<channel source="plugin:discord:discord" chat_id="1" ts="2026-12-11T15:31:58Z">\n'
               'Keep the awake hold on despite the pause, GH_TOKEN=ghp_FAKEFAKE1234567890\n</channel>')

    def setUp(self):
        super().setUp()
        for k in ("USAGE_ROOT", "CLAUDE_CONFIG_DIR", "TC_LINEAGE", "XDG_STATE_HOME"):
            os.environ.pop(k, None)   # DreamBase's patch.dict puts them back
        self.tdir = self.tmp / "home" / ".claude" / "projects" / metrics.slug_of(str(self.repo.resolve()))
        self.tdir.mkdir(parents=True)
        self.ts = time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime())
        self.lead = self.write("lead1", self.rows())
        self.write("mate1", [dict(r, agentName="pr34-fix") for r in self.rows()])
        self.write("head1", [dict(r, entrypoint="sdk-cli") for r in self.rows()])

    def rows(self):
        return [{"type": "user", "origin": {"kind": "human"}, "timestamp": self.ts, "message": {"content": "Read the handoff and continue"}},
                {"type": "assistant", "timestamp": self.ts, "message": {"content": [{"type": "text", "text": "The engine holds the queue."}]}},
                {"type": "user", "timestamp": self.ts, "message": {"content": [{"type": "tool_result", "content": "TOOL RESULT"}]}},
                {"type": "user", "isMeta": True, "origin": {"kind": "channel"}, "timestamp": self.ts, "message": {"content": self.DISCORD}}]

    def write(self, sid, rows):
        p = self.tdir / f"{sid}.jsonl"
        p.write_text("".join(json.dumps(r) + "\n" for r in rows))
        return p

    def say(self, text, at):
        """Append an assistant message stamped `at` (epoch) and give the transcript that mtime."""
        row = {"type": "assistant", "timestamp": time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime(at)),
               "message": {"content": [{"type": "text", "text": text}]}}
        with open(self.lead, "a") as f:
            f.write(json.dumps(row) + "\n")
        os.utime(self.lead, (at, at))

    def last_rundir(self):
        return sorted(d for d in (self.D / "dream/p").iterdir() if d.is_dir())[-1]

    def session_file(self):
        return (self.last_rundir() / "inputs/sessions/lead1.md").read_text()


class SessionInputTest(SessionBase):
    def test_lead_session_is_an_input_teammate_and_headless_are_not(self):
        rc, out = self.run_dream()
        self.assertEqual(rc, 0, out)
        sessions = self.last_rundir() / "inputs/sessions"
        self.assertEqual(sorted(p.name for p in sessions.iterdir()), ["lead1.md"])
        self.assertEqual(self.session_file(),
                         f"# session lead1\n## {self.ts[:10]}\nL1: user: Read the handoff and continue\n"
                         "L2: assistant: The engine holds the queue.\n"
                         "L4: user (Discord): Keep the awake hold on despite the pause, GH_TOKEN=***\n")
        self.assertNotIn("ghp_", "".join(p.read_text() for p in (self.last_rundir() / "inputs").rglob("*") if p.is_file()))

    def test_watermark_saved_and_next_night_reads_only_new_lines(self):
        self.assertEqual(self.run_dream()[0], 0)
        self.assertEqual(self.dj()["session_lines"], {"lead1": 4})
        self.say("a new fact", self.now + 90)
        rc, out = self.run_dream()
        self.assertEqual(rc, 0, out)
        self.assertEqual(self.session_file().split("\n")[2:], ["L5: assistant: a new fact", ""])
        self.assertEqual(self.dj()["session_lines"], {"lead1": 5})

    def test_new_chat_alone_makes_an_unchanged_night_run(self):   # mutation: no signature in digest -> third run skips
        self.assertEqual(self.run_dream()[0], 0)
        self.assertEqual(self.run_dream()[1], "dream: p skipped, unchanged sources\n")
        self.say("a new fact", self.now + 90)
        rc, out = self.run_dream()
        self.assertTrue(out.startswith("dream: p ok"), out)

    def test_failed_night_keeps_the_watermark(self):   # mutation: save session_lines on failure too -> L1 not read again
        rc, out = self.run_dream(mode="lost")
        self.assertEqual(rc, 1, out)
        self.assertNotIn("session_lines", self.dj())
        self.assertEqual(self.run_dream()[0], 0)
        self.assertIn("L1: user: Read the handoff and continue", self.session_file())


class ReportTest(DreamBase):
````


- [ ] **Step 2:** RED: with only the test edit, `python3 -m unittest discover -s board/tests -p 'test_dream.py' -k Session` fails: no `inputs/sessions` dir, no `session_lines` key.

- [ ] **Step 3:** GREEN: with all edits, the Verify command ends `OK`.

- [ ] **Step 4:** Mutations (revert after each): in `digest`, make the session loop `continue` before `h.update` → `test_new_chat_alone_makes_an_unchanged_night_run` fails; in `_finish`, save `d["session_lines"]` before `if ok:` (also on a failed night) → `test_failed_night_keeps_the_watermark` fails. (Both checked by the planner.)

- [ ] **Step 5:** Commit, path-scoped: `git add board/dream.py board/tests/test_dream.py` then `git commit -m "feat(board): the condense reads lead sessions with a watermark" -- board/dream.py board/tests/test_dream.py`, the message ending with the attribution trailer your harness specifies.

```json:metadata
{"files": ["board/dream.py", "board/tests/test_dream.py"], "verifyCommand": "python3 -m unittest discover -s board/tests -p 'test_dream.py'", "acceptanceCriteria": ["inputs/sessions written for lead only, exact text, no secret", "session_lines saved, next night only new lines", "unchanged skips, new chat alone runs", "failed night keeps no watermark", "test_dream.py OK"], "modelTier": "mechanical", "oneDeliverable": "the condense's session input stage: prepare, digest and watermark are one data flow"}
```

---

### Task 5: Entries cited from a session get a `session:` record and a review list

**Goal:** An entry the model cites as `inputs/sessions/<id>.md:<n>` is stamped with the id of a `session:<id>:<jsonl line>` record, its quotes are checked against that excerpt, and the night's `from_sessions` list reaches `run.json` and `render`.

**Files:**
- Modify: `board/dream.py`
- Modify: `board/tests/fixtures/dream/claude`
- Modify: `board/tests/test_dream.py`

**Acceptance Criteria:**
- [ ] The fake model's `add_from_session` night ends ok; the core's new line ends ` · src:<id>`; the record is kind `session`, ref `session:lead1:4`, excerpt the Discord row with `GH_TOKEN=***`.
- [ ] `run.json` has `from_sessions` `[{"entry": line[2:82], "id": <id>}]` and stdout has `  + <entry> · src:<id>`.
- [ ] A quote the message does not hold fails the night with `quote not in source: Turn the awake hold off`; citing line 1 (`# session`) or a transcript deleted after `prepare` fails with `source unreadable: inputs/sessions/lead1.md:<n>`; each failure leaves the core unchanged and writes no sources file.
- [ ] Every existing `test_dream.py` test stays green.

**Verify:** `python3 -m unittest discover -s board/tests -p 'test_dream.py'` → last line `OK`

**Steps:**

- [ ] **Step 1:** Apply the edits below (fixture and tests first).

Edit `board/dream.py`: replace this block (it occurs once)

````python


def stamp_sources(run_dir, root, report, old_core, old_arch, new_core, new_arch, records, now):
    """Give each added entry the id of the input line its `sources` item names (dream_check.check saw there is one).
    -> (failure text or None, core, archive, records to append). Writes nothing."""
    old = [l for t in (old_core, old_arch) for _, l in dream_check.parse(t)[0]]
    refs = {s["entry"]: s["ref"] for s in report.get("sources", [])}
````

with

````python


def _session_source(run_dir, rel, line):
    """(normalised session ref, excerpt) for an inputs/sessions/<id>.md line: the JSONL line it stands for, read again
    from the transcript by context_sources.capture. OSError or ValueError when there is none."""
    jl = dream_sessions.jsonl_line(Path(run_dir) / rel, line)
    _, ref, excerpt = context_sources.capture(f"session:{Path(rel).name[:-3]}:{jl}", home=str(usage.root().parent))
    return ref, excerpt


def stamp_sources(run_dir, root, report, old_core, old_arch, new_core, new_arch, records, now, from_sessions=None):
    """Give each added entry the id of the input line its `sources` item names (dream_check.check saw there is one).
    An entry cited from inputs/sessions/ gets a `session:` record, and each quote in it must be in that excerpt; it is
    listed in `from_sessions` as {"entry", "id"}. -> (failure text or None, core, archive, records to append).
    Writes nothing."""
    old = [l for t in (old_core, old_arch) for _, l in dream_check.parse(t)[0]]
    refs = {s["entry"]: s["ref"] for s in report.get("sources", [])}
````

Edit `board/dream.py`: replace this block (it occurs once)

````python
            ref = refs[l[:60]]
            rel, line = ref.rsplit(":", 1)
            try:
                excerpt = _excerpt(Path(run_dir) / rel, int(line))
            except (OSError, ValueError):
                return f"source unreadable: {ref}", new_core, new_arch, []
            # inputs/ledgers/… and inputs/reports/… are copies of the same paths under the repo's docs/superpowers
            original = Path(root) / "docs" / "superpowers" / Path(rel).relative_to("inputs")
            rid, rec = context_sources.make_record(records + new_records, "report", f"report:{original}:{line}", excerpt, now)
            if rec:
                new_records.append(rec)
````

with

````python
            ref = refs[l[:60]]
            rel, line = ref.rsplit(":", 1)
            if rel.startswith("inputs/sessions/"):
                try:
                    sref, excerpt = _session_source(run_dir, rel, int(line))
                except (OSError, ValueError):
                    return f"source unreadable: {ref}", new_core, new_arch, []
                q = dream_check.unquoted(l, excerpt)
                if q:
                    return f"quote not in source: {q[:60]}", new_core, new_arch, []
                rid, rec = context_sources.make_record(records + new_records, "session", sref, excerpt, now)
                if from_sessions is not None:
                    from_sessions.append({"entry": l[2:82], "id": rid})
            else:
                try:
                    excerpt = _excerpt(Path(run_dir) / rel, int(line))
                except (OSError, ValueError):
                    return f"source unreadable: {ref}", new_core, new_arch, []
                # inputs/ledgers/… and inputs/reports/… are copies of the same paths under the repo's docs/superpowers
                original = Path(root) / "docs" / "superpowers" / Path(rel).relative_to("inputs")
                rid, rec = context_sources.make_record(records + new_records, "report", f"report:{original}:{line}",
                                                       excerpt, now)
            if rec:
                new_records.append(rec)
````

Edit `board/dream.py`: replace this block (it occurs once)

````python
        res["outcome"] = "unchanged"
        return None
    bad, new_core, new_arch, new_records = stamp_sources(run_dir, root, report, old_core, arch_work, new_core, new_arch,
                                                         context_sources.load(project), now)
    if bad:
        return bad
    res["outcome"] = "ok"
    res["diff"] = dream_check.diff(old_core, arch_work, new_core, new_arch, project)
````

with

````python
        res["outcome"] = "unchanged"
        return None
    from_sessions = []
    bad, new_core, new_arch, new_records = stamp_sources(run_dir, root, report, old_core, arch_work, new_core, new_arch,
                                                         context_sources.load(project), now, from_sessions)
    if bad:
        return bad
    res["from_sessions"] = from_sessions
    res["outcome"] = "ok"
    res["diff"] = dream_check.diff(old_core, arch_work, new_core, new_arch, project)
````

Edit `board/dream.py`: replace this block (it occurs once)

````python
def _write_run_json(out, res):
    keys = ("project", "run", "outcome", "check", "counts", "cost_usd", "tokens", "duration_s", "proposals", "contradictions", "posted",
            "lint")
    _json_safe_write(out / "run.json", {k: res[k] for k in keys})

````

with

````python
def _write_run_json(out, res):
    keys = ("project", "run", "outcome", "check", "counts", "cost_usd", "tokens", "duration_s", "proposals", "contradictions", "posted",
            "lint", "from_sessions")
    _json_safe_write(out / "run.json", {k: res[k] for k in keys})

````

Edit `board/dream.py`: replace this block (it occurs once)

````python
    if res.get("notice"):
        s += res["notice"] + "\n"
    lint = res.get("lint") or {}
    if lint.get("orphans") or lint.get("dangling"):
````

with

````python
    if res.get("notice"):
        s += res["notice"] + "\n"
    for item in res.get("from_sessions") or []:
        s += f"  + {item['entry']} · src:{item['id']}\n"
    lint = res.get("lint") or {}
    if lint.get("orphans") or lint.get("dangling"):
````

Edit `board/tests/fixtures/dream/claude`: replace this block (it occurs once)

````python


def drop_id():
    t = re.sub(r" · src:[a-z2-7,]+", "", open("core.md").read(), count=1)
````

with

````python


def add_from_session(quote="Keep the awake hold on", heading=False):
    """The good run plus one new Gotchas entry quoting the user, cited from the first inputs/sessions file: the line
    holding "awake hold", or its line 1 (the `# session` heading) with heading=True."""
    import glob
    consolidate()
    today = datetime.date.today().isoformat()
    f = sorted(glob.glob("inputs/sessions/*.md"))[0]
    lines = open(f).read().split("\n")
    n = 1 if heading else next(i for i, l in enumerate(lines, 1) if "awake hold" in l)
    line = f'- the user (2026-12-11): "{quote}" even when the queue pauses (files: none) · {today}'
    pre, secs = split(open("core.md").read())
    secs["## Gotchas"].append(line)
    open("core.md", "w").write(join(pre, secs))
    r = json.load(open("out/report.json"))
    r["changed"]["added"] = 1
    r["sources"] = [{"entry": line[:60], "ref": f"{f}:{n}"}]
    with open("out/report.json", "w") as fh:
        json.dump(r, fh)


def drop_id():
    t = re.sub(r" · src:[a-z2-7,]+", "", open("core.md").read(), count=1)
````

Edit `board/tests/fixtures/dream/claude`: replace this block (it occurs once)

````python
elif mode == "add_bad_line":
    add_entry(ref="inputs/ledgers/s1/progress.md:99")
elif mode == "drop_id":
    drop_id()
````

with

````python
elif mode == "add_bad_line":
    add_entry(ref="inputs/ledgers/s1/progress.md:99")
elif mode == "add_from_session":
    add_from_session()
elif mode == "add_from_session_badquote":
    add_from_session(quote="Turn the awake hold off")
elif mode == "add_from_session_heading":
    add_from_session(heading=True)
elif mode == "drop_id":
    drop_id()
````

Edit `board/tests/test_dream.py`: replace this block (it occurs once)

````python
class ReportTest(DreamBase):
````

with

````python
class SessionSourceTest(SessionBase):
    def setUp(self):
        super().setUp()
        self.sources = self.D / "p.sources.jsonl"

    def untouched(self, mode, text):
        before = self.core.read_bytes()
        rc, out = self.run_dream(mode=mode)
        self.assertEqual(rc, 1, out)
        self.assertTrue(out.startswith(f"dream: p failed — {text}"), out)
        self.assertEqual(self.core.read_bytes(), before)
        self.assertFalse(self.sources.exists())

    def test_entry_cited_from_a_session_gets_a_session_record(self):
        rc, out = self.run_dream(mode="add_from_session")
        self.assertEqual(rc, 0, out)
        line = next(l for l in self.core.read_text().split("\n") if l.startswith("- the user (2026-12-11)"))
        [rec] = [json.loads(l) for l in self.sources.read_text().splitlines()]
        self.assertTrue(line.endswith(f" · src:{rec['id']}"), line)
        self.assertEqual((rec["kind"], rec["ref"]), ("session", "session:lead1:4"))
        self.assertEqual(rec["excerpt"], self.DISCORD.replace("ghp_FAKEFAKE1234567890", "***"))
        run = json.loads((self.last_rundir() / "out/run.json").read_text())
        self.assertEqual(run["from_sessions"], [{"entry": line[2:82], "id": rec["id"]}])
        self.assertIn(f"  + {line[2:82]} · src:{rec['id']}\n", out)

    def test_a_quote_the_source_does_not_hold_fails_the_night(self):
        self.untouched("add_from_session_badquote", "quote not in source: Turn the awake hold off\n")

    def test_citing_a_heading_line_fails_the_night(self):
        self.untouched("add_from_session_heading", "source unreadable: inputs/sessions/lead1.md:1\n")

    def test_a_gone_transcript_fails_the_night(self):
        real = dream.prepare

        def prep_then_delete(*a, **kw):
            marks = real(*a, **kw)
            self.lead.unlink()
            return marks
        with mock.patch.object(dream, "prepare", prep_then_delete):
            self.untouched("add_from_session", "source unreadable: inputs/sessions/lead1.md:5\n")


class ReportTest(DreamBase):
````


- [ ] **Step 2:** RED: with only the fixture and test edits, `python3 -m unittest discover -s board/tests -p 'test_dream.py' -k SessionSource` fails (`source unreadable` from the ledger path, or no `from_sessions` key).

- [ ] **Step 3:** GREEN: with the `dream.py` edits, the Verify command ends `OK`. Mutation: replace `q = dream_check.unquoted(l, excerpt)` with `q = None` → `test_a_quote_the_source_does_not_hold_fails_the_night` fails (checked by the planner).

- [ ] **Step 4:** Commit, path-scoped: `git add board/dream.py board/tests/fixtures/dream/claude board/tests/test_dream.py` then `git commit -m "feat(board): the condense records session sources and lists them" -- board/dream.py board/tests/fixtures/dream/claude board/tests/test_dream.py`, the message ending with the attribution trailer your harness specifies.

```json:metadata
{"files": ["board/dream.py", "board/tests/fixtures/dream/claude", "board/tests/test_dream.py"], "verifyCommand": "python3 -m unittest discover -s board/tests -p 'test_dream.py'", "acceptanceCriteria": ["session-cited entry stamped; record kind session, ref session:lead1:4, redacted excerpt", "run.json from_sessions and render lines", "bad quote, heading ref, gone transcript each fail the night with nothing changed", "test_dream.py OK"], "modelTier": "mechanical", "oneDeliverable": "the stamp step for session refs, with the list it produces"}
```

---

### Task 6: The nightly Discord post lists the entries added from transcripts

**Goal:** `dream_discord.post_run` adds one line per transcript-derived entry, `+ <entry> · src:<id>`, under a header that tells the user to reply `drop <id>`, before the summary.

**Files:**
- Modify: `board/dream_discord.py`
- Create: `board/tests/test_dream_discord.py`

**Acceptance Criteria:**
- [ ] With one `from_sessions` item the post text is exactly the header line, `from lead transcripts (reply `drop <id>` to remove one):`, `+ <entry> · src:abc234`, then the summary.
- [ ] Without items the text is unchanged from today.
- [ ] A 3000-character summary is cut at `TEXT_MAX` and the list line survives.
- [ ] `board/tests/test_dream_discord.py` starts with `# tier: fast`.

**Verify:** `python3 -m unittest discover -s board/tests -p 'test_dream_discord.py'` → `Ran 3 tests`, `OK`

**Steps:**

- [ ] **Step 1:** Create the test file, then edit `board/dream_discord.py`.

Edit `board/dream_discord.py`: replace this block (it occurs once)

````python
    if not (any(c.get(x, 0) for x in ("merged", "archived", "stale", "added")) or k or n):
        return False
    text = (f"🌙 memory: merged {c.get('merged', 0)}, archived {c.get('archived', 0)}, stale {c.get('stale', 0)}, "
            f"added {c.get('added', 0)}; {k} proposals; {n} contradictions\n{res.get('summary') or ''}")
    extra = {}
    diff = Path(res["run_dir"]) / "out" / "diff.txt" if res.get("run_dir") else None
````

with

````python
    if not (any(c.get(x, 0) for x in ("merged", "archived", "stale", "added")) or k or n):
        return False
    learned = "".join(f"+ {i['entry']} · src:{i['id']}\n" for i in res.get("from_sessions") or [])
    if learned:   # before the summary, so a cut at TEXT_MAX takes the summary, not the list
        learned = "from lead transcripts (reply `drop <id>` to remove one):\n" + learned
    text = (f"🌙 memory: merged {c.get('merged', 0)}, archived {c.get('archived', 0)}, stale {c.get('stale', 0)}, "
            f"added {c.get('added', 0)}; {k} proposals; {n} contradictions\n{learned}{res.get('summary') or ''}")
    extra = {}
    diff = Path(res["run_dir"]) / "out" / "diff.txt" if res.get("run_dir") else None
````

Create `board/tests/test_dream_discord.py` with exactly this content:

````python
# tier: fast
"""dream_discord.post_run: the nightly post lists the entries added from lead transcripts. Scratch TC_STATE; nothing is posted."""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import dream_discord as DD  # noqa: E402
import tc_env  # noqa: E402

RUN = "20261211-0300"


class PostRunTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        p = mock.patch.dict(os.environ, {"TC_STATE": tmp.name + "/state", "TC_CONTEXT_DIR": tmp.name + "/ctx"})
        p.start()
        self.addCleanup(p.stop)
        self.d = tc_env.discord_dir("p")
        self.d.mkdir(parents=True)
        (self.d / "bridge.json").write_text(json.dumps({"channel": "C1"}))

    def res(self, **kw):
        r = {"project": "p", "run": RUN, "outcome": "ok", "dry_run": False, "counts": {"merged": 0, "archived": 0, "stale": 0,
             "added": 1}, "proposals": [], "contradictions": [], "summary": "fake summary", "from_sessions": []}
        r.update(kw)
        return r

    def text(self):
        [op] = [json.loads(f.read_text()) for f in sorted((self.d / "outbox").glob("*.json"))]
        return op["text"]

    def test_entries_from_transcripts_are_listed_with_their_ids(self):   # mutation: drop `learned` from text -> fails
        item = {"entry": "the user (2026-12-11): \"Keep the awake hold on\" even when the queue pauses (files", "id": "abc234"}
        self.assertTrue(DD.post_run(self.res(from_sessions=[item])))
        self.assertEqual(self.text(), "🌙 memory: merged 0, archived 0, stale 0, added 1; 0 proposals; 0 contradictions\n"
                                      "from lead transcripts (reply `drop <id>` to remove one):\n"
                                      f"+ {item['entry']} · src:abc234\nfake summary")

    def test_no_list_without_transcript_entries(self):
        self.assertTrue(DD.post_run(self.res()))
        self.assertEqual(self.text(), "🌙 memory: merged 0, archived 0, stale 0, added 1; 0 proposals; 0 contradictions\n"
                                      "fake summary")

    def test_a_long_summary_is_cut_before_the_list(self):
        item = {"entry": "x" * 80, "id": "abc234"}
        DD.post_run(self.res(from_sessions=[item], summary="s" * 3000))
        t = self.text()
        self.assertEqual(len(t), DD.TEXT_MAX)
        self.assertIn(f"+ {'x' * 80} · src:abc234\n", t)


if __name__ == "__main__":
    unittest.main()
````


- [ ] **Step 2:** RED: with only the test file, `test_entries_from_transcripts_are_listed_with_their_ids` fails (the list is missing). Mutation after GREEN: change `{learned}{res` back to `{res` → the same test fails (checked by the planner).

- [ ] **Step 3:** GREEN: the Verify command ends `OK`.

- [ ] **Step 4:** Commit, path-scoped: `git add board/dream_discord.py board/tests/test_dream_discord.py` then `git commit -m "feat(board): nightly memory post lists entries from lead transcripts" -- board/dream_discord.py board/tests/test_dream_discord.py`, the message ending with the attribution trailer your harness specifies.

```json:metadata
{"files": ["board/dream_discord.py", "board/tests/test_dream_discord.py"], "verifyCommand": "python3 -m unittest discover -s board/tests -p 'test_dream_discord.py'", "acceptanceCriteria": ["list lines with header before summary", "no items: text unchanged", "long summary cut, list kept", "test file fast tier, 3 tests OK"], "modelTier": "mechanical"}
```

---

### Task 7: The condense prompt reads the session inputs

**Goal:** `claude/dream.md` tells the nightly model what `inputs/sessions/` holds, how to find durable facts in it, how to quote the user and how to cite a session line.

**Files:**
- Modify: `claude/dream.md`

**Acceptance Criteria:**
- [ ] The inputs table has an `inputs/sessions/<session id>.md` row describing the heading, day and `L<n>: <who>: <text>` lines and the four roles.
- [ ] The failure list names the quote check; step 5 has a "New entries from lead sessions" item: Grep for decisions, causes and how-to-run facts, only facts that hold next week, the shared limit of five, the ref `inputs/sessions/<session id>.md:<line>` of an `L…` line, the user's words in double quotes copied exactly with the date, a question never recorded as a decision.
- [ ] The `sources` ref list names the sessions form; `grep -c 'inputs/sessions' claude/dream.md` prints `4`.
- [ ] `test_dream.py`'s `ModelStepTest` (it pipes the prompt to the model) stays green.

**Verify:** `grep -c 'inputs/sessions' claude/dream.md` → `4`

**Steps:**

- [ ] **Step 1:** Apply the edits below.

Edit `claude/dream.md`: replace this block (it occurs once)

````markdown
- an entry's `src:` id is in neither file, or an id appears that was not in the files before;
- a new entry has no source in the report, or its source line is blank or does not exist;
- `core.md` is over the cap in bytes;
- a line in either file is not a valid entry line, or a heading is missing or out of order;
````

with

````markdown
- an entry's `src:` id is in neither file, or an id appears that was not in the files before;
- a new entry has no source in the report, or its source line is blank or does not exist;
- a new entry cited from a lead session puts words in double quotes that the cited message does not hold word for
  word;
- `core.md` is over the cap in bytes;
- a line in either file is not a valid entry line, or a heading is missing or out of order;
````

Edit `claude/dream.md`: replace this block (it occurs once)

````markdown
| `inputs/reports/*.md` | Recent reports on the project's runs. |
| `inputs/observer/*.md` | Recent notes about how the agents' skills and rules behaved. |
| `inputs/gitlog.txt` | `git log --name-status` since the last consolidation: what changed in the repo. |
| `inputs/missing-files.txt` | One repo-relative path per line: every path cited by an entry that no longer exists in the repo. Empty when there are none. |
````

with

````markdown
| `inputs/reports/*.md` | Recent reports on the project's runs. |
| `inputs/observer/*.md` | Recent notes about how the agents' skills and rules behaved. |
| `inputs/sessions/<session id>.md` | What the project's lead agent and the user said since the last consolidation, one session per file: a `# session` line, a `## <YYYY-MM-DD>` line before each day's messages, then one line per message, `L<n>: <who>: <text>`. `<who>` is `assistant` (the lead), `user` (typed by the user), `user (Discord)` (the user's own message from their phone) or `user (answer)` (the user's answer to the lead's question). Line breaks inside a message show as ` ⏎ `. A last line starting `[cut:` means older messages were left out. |
| `inputs/gitlog.txt` | `git log --name-status` since the last consolidation: what changed in the repo. |
| `inputs/missing-files.txt` | One repo-relative path per line: every path cited by an entry that no longer exists in the repo. Empty when there are none. |
````

Edit `claude/dream.md`: replace this block (it occurs once)

````markdown
date.

Then look for two more things in the inputs. This part is required every night, and it is cheap: one Grep for
`Ruling:` across `inputs/ledgers` (content mode, with line numbers) returns every ruling of every spec in one
result. Do that Grep before you write any file, and read what it returns.
````

with

````markdown
date.

Then look for three more things in the inputs. This part is required every night, and it is cheap: one Grep for
`Ruling:` across `inputs/ledgers` (content mode, with line numbers) returns every ruling of every spec in one
result. Do that Grep before you write any file, and read what it returns.
````

Edit `claude/dream.md`: replace this block (it occurs once)

````markdown
  Write a new entry without a `src:` group (the script adds it) and declare its source in the report: one `sources`
  item per new entry, `{"entry": "<first 60 characters of the new line>", "ref":
  "inputs/ledgers/<name>/progress.md:<line>"}` (or `inputs/reports/<file>.md:<line>`), with the line number Grep gave
  for the line that states the fact. "First 60 characters" is counted as for a merge (step 3), on the line as it
  stands in the file. A new entry with no source item, or a ref whose line is blank or missing, fails the night: add
  only entries you can cite.
- **Proposals.** These are for the user, about the project's rules, skills and workflow, which you must not change
  yourself. In the `Ruling:` lines, and in problem lines if you Grep for them too (review findings, fix rounds,
````

with

````markdown
  Write a new entry without a `src:` group (the script adds it) and declare its source in the report: one `sources`
  item per new entry, `{"entry": "<first 60 characters of the new line>", "ref":
  "inputs/ledgers/<name>/progress.md:<line>"}` (or `inputs/reports/<file>.md:<line>`, or
  `inputs/sessions/<session id>.md:<line>`), with the line number Grep gave
  for the line that states the fact. "First 60 characters" is counted as for a merge (step 3), on the line as it
  stands in the file. A new entry with no source item, or a ref whose line is blank or missing, fails the night: add
  only entries you can cite.
- **New entries from lead sessions.** Grep `inputs/sessions` (content mode, with line numbers) for decisions,
  causes found and "how to run" facts: words like `decided`, `because`, `the cause`, `use `, `never`, `always`,
  `run `, and every `user` line. Read around the lines that matter. A fact may become a new entry when no existing
  entry covers it and it will still hold next week; a status update, a plan for today or a passing guess does not.
  These share the limit of five new entries a night with the ledger ones, and follow the same placement and the
  same `sources` item, with the ref `inputs/sessions/<session id>.md:<line>`: the line number of the `L…` message
  line that states the fact (never a `#` line or the `[cut:` line). Write the user's own words in double quotes,
  copied exactly from that message, with the date of its `##` line: `the user (2026-12-11): "keep main working"`;
  the script fails the night when a quoted span is not in the cited message word for word. A question the user
  asked is recorded as a question ("the user asked whether …"), never as a decision; something is a decision only
  when someone said they decided it.
- **Proposals.** These are for the user, about the project's rules, skills and workflow, which you must not change
  yourself. In the `Ruling:` lines, and in problem lines if you Grep for them too (review findings, fix rounds,
````


- [ ] **Step 2:** Run the Verify command → `4`, and `python3 -m unittest discover -s board/tests -p 'test_dream.py' -k ModelStep` → `OK`.

- [ ] **Step 3:** Commit, path-scoped: `git add claude/dream.md` then `git commit -m "docs(claude): the condense prompt reads lead sessions" -- claude/dream.md`, the message ending with the attribution trailer your harness specifies.

```json:metadata
{"files": ["claude/dream.md"], "verifyCommand": "grep -c 'inputs/sessions' claude/dream.md", "acceptanceCriteria": ["inputs table row for inputs/sessions", "failure list and step 5 item with the spec's rules", "sources ref form; grep count 4", "ModelStepTest OK"], "modelTier": "mechanical"}
```

---

### Task 8: The lead's `drop <id>` rule in the remote-discord skill

**Goal:** The lead knows what to do with a home-channel `drop <id>`: delete the one entry citing that id with Edit, keep its record, run `tmux-ctl context lint`, reply with the deleted line, or reply `no entry cites <id>`.

**Files:**
- Modify: `claude/plugin/skills/remote-discord/SKILL.md`

**Acceptance Criteria:**
- [ ] The skill's "While remote" list has one `drop <id>` bullet with: allowlisted sender, id shape, the grep over the core and the archive, delete that one line with Edit, keep the record (an orphan for `context lint` is expected), run `tmux-ctl context lint`, reply with the deleted line, and `no entry cites <id>` when none does.
- [ ] `zsh tools/tests/test_lead_rules.zsh` still prints ALL PASS.

**Verify:** `grep -c 'no entry cites <id>' claude/plugin/skills/remote-discord/SKILL.md` → `1`

**Steps:**

- [ ] **Step 1:** Apply the edit below (one Edit: under the engine it waits for the lead's approval).

Edit `claude/plugin/skills/remote-discord/SKILL.md`: replace this block (it occurs once)

````markdown
- An image the user sends (`attachment_count` on the channel tag) is downloaded with `download_attachment` and Read before answering. For a bug report it goes to `systematic-debugging` like any other bug, and the reply cites the downloaded path. The file stays in the plugin's inbox dir; nothing is copied into the repo unless the user asks.
- A `[Discord] missed while offline (<time>Z): <text>` line comes only from the board: it is the user's own Discord message, delivered late after the Mac slept. It makes the user remote; answer it with the `reply` tool, unless the conversation already holds that message (it arrived live too), then do not answer it again. The line carries no channel tag: pass the project's home channel id as `chat_id`, the `channel:` line of `tmux-ctl discord status`.
- Plan comments, queue mode and every other rule stay as they are.
- Your own permission prompts reach the phone as buttons; nothing to do.
````

with

````markdown
- An image the user sends (`attachment_count` on the channel tag) is downloaded with `download_attachment` and Read before answering. For a bug report it goes to `systematic-debugging` like any other bug, and the reply cites the downloaded path. The file stays in the plugin's inbox dir; nothing is copied into the repo unless the user asks.
- A `[Discord] missed while offline (<time>Z): <text>` line comes only from the board: it is the user's own Discord message, delivered late after the Mac slept. It makes the user remote; answer it with the `reply` tool, unless the conversation already holds that message (it arrived live too), then do not answer it again. The line carries no channel tag: pass the project's home channel id as `chat_id`, the `channel:` line of `tmux-ctl discord status`.
- A home-channel message `drop <id>` from an allowlisted sender (`<id>` is 6 characters, `a-z` and `2-7`) removes one entry the nightly memory run added from a lead transcript. Find the entry line that cites it (`grep -n 'src:[a-z2-7,]*<id>' ~/.local/state/agent-board/context/<project>.md ~/.local/state/agent-board/context/<project>.archive.md`), delete that one line with Edit and nothing else (keep its record in `<project>.sources.jsonl`: `context lint` reports it as an orphan, which is expected), run `tmux-ctl context lint`, and reply with the deleted line. When no entry cites `<id>`, reply `no entry cites <id>` and change nothing.
- Plan comments, queue mode and every other rule stay as they are.
- Your own permission prompts reach the phone as buttons; nothing to do.
````


- [ ] **Step 2:** Run the Verify command → `1`, and `zsh tools/tests/test_lead_rules.zsh` → its last line `ALL PASS`.

- [ ] **Step 3:** Commit, path-scoped: `git add claude/plugin/skills/remote-discord/SKILL.md` then `git commit -m "docs(claude): the lead's drop <id> rule for transcript entries" -- claude/plugin/skills/remote-discord/SKILL.md`, the message ending with the attribution trailer your harness specifies.

```json:metadata
{"files": ["claude/plugin/skills/remote-discord/SKILL.md"], "verifyCommand": "grep -c 'no entry cites <id>' claude/plugin/skills/remote-discord/SKILL.md", "acceptanceCriteria": ["drop <id> bullet with every listed part", "test_lead_rules.zsh ALL PASS"], "modelTier": "mechanical", "protectedWrite": "claude/plugin/skills/remote-discord/** is in docs/superpowers/improve/protected.txt: under the engine this one Edit raises one approval hold for the lead"}
```

---

### Task 9: Real-state check on the live lead transcripts, and the suites

**Goal:** Prove the extractor against this project's real lead transcripts (read-only, output in a scratch dir) and run the affected suites.

**Files:**
- Test only (no file changes expected; a fix found here goes to the owning task's files)

**Acceptance Criteria:**
- [ ] On the live transcripts of the main checkout (`~/.claude/projects/<slug>/`, read-only), the real-check script prints `teammate or headless among them: 0`, message lines at most 204800 bytes, `secret-looking strings: 0`, at least one Discord line when the last 3 days hold one, and `capture session:<id>:<n> holds the line's text: True`; exit 0.
- [ ] `python3 -m unittest discover -s board/tests -p 'test_dream*.py'` and `-p 'test_context_sources.py'` end `OK`.
- [ ] `TC_FAST_STRICT=1 zsh tools/tests/all.zsh --tier fast; echo rc=$?` shows ALL PASS, no `SLOW:` line, and `rc=0` (the two new fast files included).

**Verify:** `TC_FAST_STRICT=1 zsh tools/tests/all.zsh --tier fast; echo rc=$?` → ALL PASS verdict, `rc=0`

**Steps:**

- [ ] **Step 1:** Real state, read-only. From the worktree root: `S=$(mktemp -d)`, write this script to `$S/realcheck.py`, and run `python3 -I "$S/realcheck.py" "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")"; echo rc=$?` (the argument is the main checkout, whose slug holds the lead transcripts). It writes only under a new `mktemp` dir.

````python
"""Real-state check (read-only): the extractor on this project's live lead transcripts, written to a scratch dir."""
import json, sys, tempfile, time
from pathlib import Path
sys.path.insert(0, "board")
import context_sources, dream, dream_sessions as S
root = sys.argv[1]
tdir = dream.transcript_dir(root)
now = time.time()
sel = S.select(tdir, now - 3 * 86400)
bad = []
for p in sel:
    for raw in open(p, "rb"):
        d = json.loads(raw) if raw.strip().startswith(b"{") else {}
        if isinstance(d, dict) and ("agentName" in d or d.get("entrypoint") == "sdk-cli"):
            bad.append(p.name)
            break
msgs, marks = S.gather(tdir, {}, now)
out = Path(tempfile.mkdtemp(prefix="nto-real.")) / "sessions"
kept = S.write_inputs(out, msgs)
total = sum(len(l.encode()) + 1 for f in out.glob("*.md") for l in f.read_text().split("\n") if S.LINE_RE.match(l))
text = "".join(f.read_text() for f in out.glob("*.md"))
print(f"checked {len(sel)} selected transcripts in {tdir}; teammate or headless among them: {len(bad)} {bad[:3]}")
print(f"wrote {len(kept)} files, message lines {total} bytes (cap {S.CAP}); messages {sum(kept.values())}")
print("secret-looking strings:", sum(text.count(s) for s in ("ghp_", "BEGIN PRIVATE KEY", "Bearer ey")))
disc = [(f, n, l) for f in sorted(out.glob("*.md")) for n, l in enumerate(f.read_text().split("\n"), 1) if ": user (Discord): " in l]
print("discord lines:", len(disc))
if disc:
    f, n, l = disc[-1]
    _, ref, ex = context_sources.capture(f"session:{f.stem}:{S.jsonl_line(f, n)}", home=str(dream.usage.root().parent))
    inner = l.split(": user (Discord): ", 1)[1].split(" ⏎ ")[0]
    print("capture", ref, "holds the line's text:", inner in " ".join(ex.split()))
sys.exit(1 if bad or total > S.CAP or not kept else 0)
````

Planner's run on 2026-12-11 (scratch copy of this plan's code): 24 transcripts checked, 0 teammate or headless, 22 files, message lines 204789 bytes, 0 secret-looking strings, 47 Discord lines, capture `True`, `rc=0`.

- [ ] **Step 2:** Suites: `tmux-ctl run -t 600 tests "(cd <worktree> && python3 -m unittest discover -s board/tests -p 'test_dream*.py' 2>&1 | tail -3; python3 -m unittest discover -s board/tests -p 'test_context_sources.py' 2>&1 | tail -3); echo rc=\$?"`. A failure: rerun that file on `main` before blaming the branch.

- [ ] **Step 3:** Fast tier: `tmux-ctl run -t 600 tests "(cd <worktree> && TC_FAST_STRICT=1 zsh tools/tests/all.zsh --tier fast); echo rc=\$?"`; read the verdict line, any `SLOW:` line and `rc=`.

- [ ] **Step 4:** Report the three results with their output lines. No commit unless a fix was needed (then it goes to the owning task's files and scope).

```json:metadata
{"files": [], "verifyCommand": "TC_FAST_STRICT=1 zsh tools/tests/all.zsh --tier fast; echo rc=$?", "acceptanceCriteria": ["real-check script exit 0 with the listed lines", "dream and context_sources suites OK", "fast tier ALL PASS, no SLOW, rc=0"], "modelTier": "standard"}
```
