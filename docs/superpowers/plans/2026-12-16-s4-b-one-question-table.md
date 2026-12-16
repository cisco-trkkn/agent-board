# S4 b: One Question Table Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every decision question the user is asked (engine holds and parks, the lead's fixed-option questions, agents' permission prompts, merge requests, scout approvals) is one row of a `questions` table in the project's engine database; the desk draws each row's card, one pinned "Needs you" card lists every open row, a burst of new rows pings once, and a tap on a closed card says what happened.

**Architecture:** A new `questions` table (engine/lib/questions/store.js) is written by the engine (rows linked to its `waits`), by `engine ask` (the resident lead) and by the board through a new `engine question` CLI. The desk's question loop (engine/lib/desk/questions.js) runs in the engine's afterDrain and, when no engine runs, in a one-shot `engine question tick` that the board's feed tick calls for every desk-on project. Cards go out as feed `card` lines (as today); the pinned card and the ping go out as outbox ops (`needs_you`, `post`). Taps on table rows (`ab:desk:q<n>:opt:<i>`) go through the desk's tap path; the board applies permission, merge and scout answers and marks the row applied or withdrawn.

**Tech Stack:** Node 22 (node:sqlite, node:test), Python 3 (unittest), discord.js bridge, zsh.

**Spec:** `docs/superpowers/specs/2026-12-15-s4-b-one-question-table-design.md`

```json:manifest
{"spec": "docs/superpowers/specs/2026-12-15-s4-b-one-question-table-design.md",
 "base": "bfb57ccfa05f239cc1f4eb28b7765b1516c18577",
 "depends_on": [{"spec": "docs/superpowers/specs/2026-12-15-engine-desk-controls-design.md", "kind": "hard"},
                {"spec": "docs/superpowers/specs/2026-12-15-s4-a-discord-formatter-design.md", "kind": "soft", "interface": "S4 b's card texts move onto S4 a's shape.format once S4 a is merged; S4 b does not need it"}],
 "writes": [
  {"path": "engine/lib/questions/store.js", "mode": "create"},
  {"path": "engine/lib/questions/cli.js", "mode": "create"},
  {"path": "engine/lib/questions/text.js", "mode": "create"},
  {"path": "engine/lib/questions/outbox.js", "mode": "create"},
  {"path": "engine/lib/questions/tick.js", "mode": "create"},
  {"path": "engine/lib/desk/questions.js", "mode": "create"},
  {"path": "engine/lib/engine/db.js", "mode": "modify"},
  {"path": "engine/lib/engine/core.js", "mode": "modify"},
  {"path": "engine/lib/engine/cli.js", "mode": "modify"},
  {"path": "engine/lib/engine/inbox.js", "mode": "modify"},
  {"path": "engine/lib/desk/index.js", "mode": "modify"},
  {"path": "engine/test/questions_store.test.js", "mode": "create"},
  {"path": "engine/test/questions_cli.test.js", "mode": "create"},
  {"path": "engine/test/questions_text.test.js", "mode": "create"},
  {"path": "engine/test/questions_tick.test.js", "mode": "create"},
  {"path": "engine/test/desk_questions.test.js", "mode": "create"},
  {"path": "engine/test/desk_qtap.test.js", "mode": "create"},
  {"path": "engine/test/engine_cli.test.js", "mode": "modify"},
  {"path": "engine/test/desk_cli.test.js", "mode": "modify"},
  {"path": "engine/test/desk_core.test.js", "mode": "modify"},
  {"path": "engine/test/desk_hold.test.js", "mode": "modify"},
  {"path": "engine/test/desk_hold_answered.test.js", "mode": "modify"},
  {"path": "engine/test/desk_change_answer.test.js", "mode": "modify"},
  {"path": "tools/discord-bridge/lib/desk.js", "mode": "modify"},
  {"path": "tools/discord-bridge/bridge.js", "mode": "modify"},
  {"path": "tools/discord-bridge/test/desk.test.js", "mode": "modify"},
  {"path": "tools/discord-bridge/test/bridge.test.js", "mode": "modify"},
  {"path": "board/discord_feed.py", "mode": "modify"},
  {"path": "board/tests/test_discord_feed.py", "mode": "modify"},
  {"path": "board/questions.py", "mode": "create"},
  {"path": "board/tests/test_questions.py", "mode": "create"},
  {"path": "board/server.py", "mode": "modify"},
  {"path": "board/tests/test_discord_wiring.py", "mode": "modify"},
  {"path": "board/discord_dialogs.py", "mode": "modify"},
  {"path": "board/tests/test_discord_dialogs.py", "mode": "modify"},
  {"path": "board/discord_merge.py", "mode": "modify"},
  {"path": "board/tests/test_discord_merge.py", "mode": "modify"},
  {"path": "board/scout_post.py", "mode": "modify"},
  {"path": "board/scout_decisions.py", "mode": "modify"},
  {"path": "board/tests/test_scout_post.py", "mode": "modify"},
  {"path": "board/tests/test_scout_decisions.py", "mode": "modify"},
  {"path": "tools/tests/questions-real-db.zsh", "mode": "create"}],
 "reads": ["engine/lib/desk/actions.js", "engine/lib/desk/cards.js", "engine/lib/desk/lead.js", "engine/lib/engine/feed.js",
           "engine/lib/engine/lead.js", "engine/lib/engine/paths.js", "engine/lib/engine/rebuild.js", "engine/test/engine_helpers.js",
           "tools/discord-bridge/test/fake-client.js", "board/tc_env.py", "board/engine_lines.py", "board/discord_ops.py",
           "tools/lib/dialog.zsh", "tools/lib/approve.zsh"],
 "produces": ["questions table", "engine question CLI", "needs_you outbox op", "ab:desk:q tap"],
 "consumes": ["engine desk tap path", "waits table", "holdTag"],
 "tests": ["engine/test/questions_store.test.js", "engine/test/questions_cli.test.js", "engine/test/questions_text.test.js",
           "engine/test/questions_tick.test.js", "engine/test/desk_questions.test.js", "engine/test/desk_qtap.test.js",
           "tools/discord-bridge/test/desk.test.js", "tools/discord-bridge/test/bridge.test.js", "board/tests/test_questions.py",
           "board/tests/test_discord_dialogs.py", "board/tests/test_discord_merge.py", "board/tests/test_scout_post.py",
           "board/tests/test_scout_decisions.py", "board/tests/test_discord_feed.py", "board/tests/test_discord_wiring.py"]}
```

## Global Constraints

- **Base:** the branch is off `origin/main` at `bfb57ccf` (it has engine-desk-controls, PR #41). S4 a (the formatter) is not merged: card texts here are plain strings built in `engine/lib/questions/text.js`, never in `engine/lib/desk/cards.js` (S4 a rewrites that file).
- **The table** (`questions`, in the project's engine database `<project>.sqlite`, created by `db.open` on demand): columns exactly `id INTEGER PRIMARY KEY, source, subject, spec, wait, key, question, options, evidence, ref, card, asked_at, answered_at, answer, answered_by, applied_at, applied, withdrawn_at, withdrawn_reason, pinged_at, closed_at`. A row is shown as `q<id>`. `options` is `|`-joined. Every write of a row comes with an event carrying the whole row (so `engine rebuild --check` replays it); the event's `spec` column is null.
- **Sources:** `hold`, `park`, `lead`, `permission`, `merge`, `scout`, `prompt`. `hold` and `park` rows are made only by the desk's `linkWaits` (one per open wait). `engine question open` accepts only `permission|merge|scout|prompt`; `engine ask` without `--lead` makes `lead` rows. No CLI makes or withdraws a `hold` or `park` row.
- **Option words:** `^[A-Za-z0-9._-]{1,40}$`, 2 to 10 per question, all different (the engine's existing ask rule).
- **Tap ids:** a table row's button is `ab:desk:q<id>:opt:<i>`; the engine's `QTAP` and the bridge's `QTAP_RE` are both `/^ab:desk:q([0-9]{1,9}):opt:([0-9]{1,2})$/` (same source string). A hold's or park's buttons on the pinned card are the custom ids of its own full card (`ab:desk:c<n>:hold:approve|deny:<holdTag>`, `ab:desk:c<n>:opt:<i>`), so hold safety is the existing path, unchanged.
- **Texts (exact):** closing line `answered <answer> at <HH:MM>Z by <who>` (UTC) or `withdrawn: <reason>`; lead answer line `[Desk] answer: q<id>: <option>`; pinned card header `Needs you (<n>)`, empty state `Nothing needs you`; ping `<n> new questions (see Needs you, pinned)` or `new question: <subject>: <question> (see Needs you, pinned)`; a q-tap's reply `answered q<id> (<subject>): <option>`.
- **Who:** a q-tap is answered by `<@<author_id>>`; a wait answered through the desk's signal (note `from Discord`) is `you on Discord`; another signal is `the terminal`; a wait with no signal row is `you on Discord` for an on-demand lead's wait and `the engine` otherwise.
- **Pinned card:** op `{"op":"needs_you","text":…,"rows":[…]}` written to `<TC_STATE or ~/.local/state/agent-board>/discord/<project>/outbox/<13-digit ms>-<8 hex>.json`; only when its sha1 differs from desk_state `needs_you_hash`. Text budget 1800 characters with each `{{c<n>}}` jump-link token counted as 100; at most 4 button rows (one per question, the 4 oldest that have a card and at most 5 options; the fifth Discord row stays free); the rest of the list is `+<N> more {{c<n>}}` (the first row left out). Wait times are Discord timestamps `<t:<asked_at>:R>`, so the text does not change as time passes.
- **Ping:** one outbox `post` op (`tier: "decision"`, `mention_user: true`) per burst: it fires once the newest unpinged open row is 20 s old (`BURST_S`) or the oldest is 120 s old (`BURST_MAX_S`); every row it covers gets `pinged_at`. No desk card pings any more (the bridge's `render` stops adding the mention).
- **Event kinds:** the question loop writes `question` events (detail `step`: `q_linked`, `q_answered`, `q_withdrawn`, `q_card`, `q_closed`, `q_pinged`, `q_needs_you`; never a step name the desk already uses, since a desk pass in `desk_hold_answered.test.js` filters emitted events by `step: "answered"`); the CLI writes `question_opened|answered|withdrawn|applied`. Card posts and edits stay `desk` events (the feed turns those into `card` lines). A question event never has a `spec`.
- **Engine tests:** each new engine test file sets `process.env.TC_DESK = "1"` at its top (tools/tests/lib.zsh exports `TC_DESK=0`) and uses `tmpEnv()` and `homeChannel()` from `engine/test/engine_helpers.js` (never the real state dir).
- **Usage pins:** `engine/test/engine_cli.test.js:90` pins the usage line; `question` goes right after `ask` in `SUBS`, so `engine/test/engine_stop.test.js:246` (`|note|pause|unpause|stop>`) still holds.
- **No `timeout` command** on macOS in any Verify line. Commit steps end with the attribution trailer your harness specifies.

**User decisions (already made):**
- the user (2026-12-15, Discord): approach A, "grow the engine's `waits` table into the one table" (the lead then chose a new `questions` table in the same database).
- the user (2026-12-15): one "Needs you" card **per project**, in each project's home channel; a line drops off when its question is answered.
- the user (2026-12-15): **one ping per burst**; edits never ping.
- the user (2026-12-15): the old "expired; ask again" on an answered card is "misleading".

**Assumptions this plan makes (reported to the lead):**
- Full cards go to the home channel. The spec's "a spec's thread when the row has a spec and that thread exists" is not done: the board keys threads by the native task id of the spec's run (`board/discord_feed.py:491`), which the engine cannot name. S3 b's idea threads are the place to add it.
- `+N more` jump-links to the full card of the first row the list leaves out (there is no separate list message).
- Permission prompts reach Discord today through `board/discord_dialogs.py` (`tmux-ctl dialog <pane> press --option <n> --expect <lines>`, the same exact-match check `tmux-ctl approve` uses), not through `tmux-ctl approve`. Only `permission` dialogs with an exact `Yes` and `No` option become rows (options `allow|deny`); other dialog kinds (a question dialog, an idle pane) keep their `dialog` op until S4 d.
- The bridge `prompt` op has no writer on main (`grep -rn '"op": "prompt"' board bin tools` finds none): nothing to convert.
- `#approvals`: a merge request for a desk-on project stops appending the `merge_approval` feed event, so it no longer reaches `#approvals`; other approval kinds stay until S4 d.
- The question loop's host when no engine runs is the board's feed tick (it already runs every tick for each project with a channel and keeps the bridge up), not a timer in the bridge.

## Review Focus

1. A burst of three questions within 20 s pings exactly once, and a fourth one a few seconds after that ping gets its own ping only after its own quiet window (Task 5 test `a burst pings once…`).
2. The user deletes or unpins the pinned card, or the bridge restarts: the next `needs_you` op makes a new message and pins it (Task 9 test `a deleted pinned message is made again`).
3. The engine starts while the board's one-shot tick has drawn cards: no full card is posted twice, because the row's `card` column is set in the same transaction as the post (Task 5 test `a board row gets one full card…`, two ticks).
4. A tap on a hold's pinned button after the hold was answered gets the same reply as a tap on its full card, because it is the same custom id (Task 5 test `a hold row's pinned buttons are its card's own…`; Task 6 test on the honest stale line).
5. A permission prompt answered at the terminal between the tap and the press: the press is refused (`changed`), the row is withdrawn `the prompt changed`, and the card says so with a reply (Task 11 test `a changed prompt withdraws the row`; Task 5 test on the withdrawal reply).

---

### Task 1: The questions table and its store

**Goal:** A `questions` table in the engine database and `engine/lib/questions/store.js`, the pure row builders and reads every writer uses.

**Files:**
- Create: `engine/lib/questions/store.js`
- Modify: `engine/lib/engine/db.js` (SCHEMA)
- Modify: `engine/lib/engine/core.js:67-68` (the `PK` map)
- Test: `engine/test/questions_store.test.js`

**Acceptance Criteria:**
- [ ] A fresh database has the `questions` table with exactly the Global Constraints columns.
- [ ] `store.create` writes one row and one `question_opened` event (spec null); ids count up from 1.
- [ ] `store.create` with a key that names a live row (open, or answered and not applied, never withdrawn) returns that row with `existing: true` and writes nothing.
- [ ] `openRows`, `forBoard` (answered, unapplied, unwithdrawn `permission|merge|scout|prompt` rows) and `byWait` return the right rows; `build` throws `not a question source: <s>` for any other source.
- [ ] `engine rebuild --check` (rebuild.check) replays the table with no difference.

**Verify:** `(cd engine && node --test --test-reporter=tap --test-timeout=540000 test/questions_store.test.js)` → `# fail 0`

**Steps:**

- [ ] **Step 1: Write the failing test** `engine/test/questions_store.test.js`

```js
"use strict";
process.env.TC_DESK = "1";
const test = require("node:test");
const assert = require("node:assert/strict");
const { tmpEnv } = require("./engine_helpers");
const dbm = require("../lib/engine/db");
const rebuild = require("../lib/engine/rebuild");
const store = require("../lib/questions/store");

const F = { source: "permission", subject: "demo · w1", key: "p12-abc", question: "Do you want to proceed?", options: ["allow", "deny"],
  evidence: "rm -rf build", ref: { pane: "%12" } };
const withDb = (fn) => { const e = tmpEnv(); const d = dbm.open("p"); try { return fn(d, e); } finally { d.close(); e.restore(); } };
const seed = (d, row) => dbm.tx(d, () => { dbm.put(d, "questions", row); dbm.event(d, { kind: "question", rows: [{ table: "questions", row }] }); });

test("a fresh database has the questions table with its columns", () => withDb((d) => {
  assert.deepEqual(d.prepare("PRAGMA table_info(questions)").all().map((c) => c.name), ["id", "source", "subject", "spec", "wait", "key",
    "question", "options", "evidence", "ref", "card", "asked_at", "answered_at", "answer", "answered_by", "applied_at", "applied",
    "withdrawn_at", "withdrawn_reason", "pinged_at", "closed_at"]);
}));

test("create writes a row and its question_opened event; ids count up from 1", () => withDb((d) => {
  const a = store.create(d, F, 100);
  const b = store.create(d, { ...F, key: "p13-def" }, 101);
  assert.deepEqual([a.existing, a.row.id, b.row.id, store.qid(b.row)], [false, 1, 2, "q2"]);
  assert.deepEqual({ ...a.row }, { id: 1, source: "permission", subject: "demo · w1", spec: null, wait: null, key: "p12-abc",
    question: "Do you want to proceed?", options: "allow|deny", evidence: "rm -rf build", ref: '{"pane":"%12"}', card: null, asked_at: 100,
    answered_at: null, answer: null, answered_by: null, applied_at: null, applied: null, withdrawn_at: null, withdrawn_reason: null,
    pinged_at: null, closed_at: null });
  const ev = d.prepare("SELECT kind, spec, detail FROM events ORDER BY seq").all();
  assert.deepEqual(ev.map((x) => [x.kind, x.spec, JSON.parse(x.detail).question]), [["question_opened", null, "q1"], ["question_opened", null, "q2"]]);
}));

// mutation: drop the live(key) check in create -> the second create gets id 2 and this test fails
test("a writer's key names one live row: create returns it until it is applied or withdrawn", () => withDb((d) => {
  const a = store.create(d, F, 100);
  const again = store.create(d, F, 101);
  assert.deepEqual([again.existing, again.row.id], [true, 1]);
  store.save(d, "answered", store.answered(a.row, "allow", "<@1>", 102), 102);
  assert.deepEqual([store.create(d, F, 103).existing, store.create(d, F, 103).row.id], [true, 1]); // answered, not applied: still live
  store.save(d, "applied", store.applied(store.get(d, 1), "pressed Yes", 104), 104);
  const c = store.create(d, F, 105);
  assert.deepEqual([c.existing, c.row.id], [false, 2]);
  store.save(d, "withdrawn", store.withdrawn(c.row, "answered at the terminal", 106), 106);
  assert.equal(store.create(d, F, 107).row.id, 3);
  assert.equal(d.prepare("SELECT COUNT(*) AS n FROM events WHERE kind='question_opened'").get().n, 3);
}));

test("openRows, forBoard and byWait read the right rows", () => withDb((d) => {
  const lead = store.create(d, { source: "lead", subject: "lead", question: "ship?", options: ["yes", "no"] }, 100).row;
  const perm = store.create(d, F, 101).row;
  const merge = store.create(d, { ...F, source: "merge", key: "merge:7:abcd1234", options: ["merge", "keep"] }, 102).row;
  store.save(d, "answered", store.answered(lead, "yes", "<@1>", 103), 103);
  store.save(d, "answered", store.answered(perm, "allow", "<@1>", 104), 104);
  assert.deepEqual(store.openRows(d).map((r) => r.id), [merge.id]);
  assert.deepEqual(store.forBoard(d).map((r) => r.id), [perm.id]); // a lead answer is the engine's to deliver
  seed(d, store.build(d, { source: "hold", subject: "alpha", wait: "a@1", key: "wait:a@1", question: "push?", options: ["approve", "deny"] }, 105));
  assert.equal(store.byWait(d, "a@1").id, 4);
  assert.equal(store.byWait(d, "b@1"), null);
  assert.equal(store.parseQid("q12"), 12);
  assert.equal(store.parseQid("12"), null);
}));

test("build refuses a source outside the seven paths", () => withDb((d) => {
  assert.throws(() => store.build(d, { ...F, source: "ops" }, 1), /not a question source: ops/);
}));

test("rebuild --check replays the questions table", () => withDb(() => {
  const d = dbm.open("p");
  try {
    const a = store.create(d, F, 100).row;
    store.save(d, "withdrawn", store.withdrawn(a, "gone", 101), 101);
  } finally { d.close(); }
  assert.deepEqual(rebuild.check("p").diffs, []);
}));
```

- [ ] **Step 2: Run it to see it fail**

Run: `(cd engine && node --test --test-reporter=tap --test-timeout=540000 test/questions_store.test.js)`
Expected: FAIL, `Cannot find module '../lib/questions/store'`.

- [ ] **Step 3: Add the table** to `SCHEMA` in `engine/lib/engine/db.js`, after the `settings` line:

```js
CREATE TABLE IF NOT EXISTS questions(id INTEGER PRIMARY KEY, source TEXT, subject TEXT, spec TEXT, wait TEXT, key TEXT, question TEXT,
  options TEXT, evidence TEXT, ref TEXT, card TEXT, asked_at REAL, answered_at REAL, answer TEXT, answered_by TEXT, applied_at REAL,
  applied TEXT, withdrawn_at REAL, withdrawn_reason TEXT, pinged_at REAL, closed_at REAL);
```

and add `questions: "id"` to the `PK` map in `engine/lib/engine/core.js` (line 67-68): `desk_cards: "id", desk_reads: "id", desk_state: "key", lead_asks: "id", questions: "id" };`

- [ ] **Step 4: Write `engine/lib/questions/store.js`**

```js
"use strict";
// The one question table (S4 b spec): every decision question the user is asked, one row each, many open per subject.
// The row builders are pure; `create` and `save` write a row with its event (the CLI's writers); the desk writes the rows
// it builds through its own emit. A row is open until it is answered or withdrawn; the board marks a row it applied.
const { tx, put, event } = require("../engine/db");

const SOURCES = ["hold", "park", "lead", "permission", "merge", "scout", "prompt"];
const BOARD = ["permission", "merge", "scout", "prompt"]; // the board applies these answers (board/questions.py)
const OPTION_RE = /^[A-Za-z0-9._-]{1,40}$/;
const QID_RE = /^q([0-9]{1,9})$/;
const CLIP = { subject: 120, question: 1500, evidence: 1500, reason: 300 };

const nowS = (now) => (now !== undefined ? now : Date.now() / 1000);
const clip = (s, n) => { const t = String(s ?? ""); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const qid = (row) => `q${row.id}`;
const parseQid = (s) => { const m = QID_RE.exec(String(s)); return m ? Number(m[1]) : null; };

const get = (db, id) => db.prepare("SELECT * FROM questions WHERE id=?").get(Number(id)) || null;
const byWait = (db, waitId) => db.prepare("SELECT * FROM questions WHERE wait=? ORDER BY id DESC LIMIT 1").get(waitId) || null;
// the row a writer's key names while it still matters: open, or answered and not applied yet
const live = (db, key) => db.prepare("SELECT * FROM questions WHERE key=? AND withdrawn_at IS NULL AND applied_at IS NULL ORDER BY id DESC LIMIT 1").get(key) || null;
const openRows = (db) => db.prepare("SELECT * FROM questions WHERE answered_at IS NULL AND withdrawn_at IS NULL ORDER BY asked_at, id").all();
const forBoard = (db) => db.prepare(`SELECT * FROM questions WHERE answered_at IS NOT NULL AND applied_at IS NULL AND withdrawn_at IS NULL
  AND source IN (${BOARD.map(() => "?").join(",")}) ORDER BY answered_at, id`).all(...BOARD);

// A new row, not written; its id is the next one, so build it inside the transaction that writes it.
// f: {source, subject, question, options: [..], key?, spec?, wait?, evidence?, ref? (an object), card?}
function build(db, f, now) {
  if (!SOURCES.includes(f.source)) throw new Error(`not a question source: ${f.source}`);
  const id = db.prepare("SELECT COALESCE(MAX(id), 0) + 1 AS n FROM questions").get().n;
  return { id, source: f.source, subject: clip(f.subject, CLIP.subject), spec: f.spec ?? null, wait: f.wait ?? null, key: f.key ?? null,
    question: clip(f.question, CLIP.question), options: f.options.join("|"), evidence: f.evidence ? clip(f.evidence, CLIP.evidence) : null,
    ref: f.ref === undefined || f.ref === null ? null : JSON.stringify(f.ref), card: f.card ?? null, asked_at: nowS(now),
    answered_at: null, answer: null, answered_by: null, applied_at: null, applied: null, withdrawn_at: null, withdrawn_reason: null,
    pinged_at: null, closed_at: null };
}
const answered = (row, option, by, now) => ({ ...row, answered_at: nowS(now), answer: option, answered_by: by });
const withdrawn = (row, reason, now) => ({ ...row, withdrawn_at: nowS(now), withdrawn_reason: clip(reason, CLIP.reason) });
const applied = (row, result, now) => ({ ...row, applied_at: nowS(now), applied: clip(result, CLIP.reason) });

function written(db, what, row, now) {
  put(db, "questions", row);
  const stored = get(db, row.id);
  event(db, { kind: `question_${what}`, ts: nowS(now), rows: [{ table: "questions", row: stored }], question: qid(stored) });
  return stored;
}

// One changed row and its event (kind question_<what>), in one transaction. -> the row as stored
const save = (db, what, row, now) => tx(db, () => written(db, what, row, now));

// A writer's new row, unless its key names a live row. -> {row, existing}
function create(db, f, now) {
  return tx(db, () => {
    const have = f.key ? live(db, f.key) : null;
    if (have) return { row: have, existing: true };
    return { row: written(db, "opened", build(db, f, now), now), existing: false };
  });
}

module.exports = { SOURCES, BOARD, OPTION_RE, qid, parseQid, get, byWait, live, openRows, forBoard, build, answered, withdrawn, applied, save, create };
```

- [ ] **Step 5: Run the test to see it pass**

Run: `(cd engine && node --test --test-reporter=tap --test-timeout=540000 test/questions_store.test.js)`
Expected: `# fail 0`. Then run the mutation named above (delete `const have = …; if (have) …` in `create`) and see `a writer's key names one live row` fail; put it back.

- [ ] **Step 6: Commit**

```bash
git add engine/lib/questions/store.js engine/lib/engine/db.js engine/lib/engine/core.js engine/test/questions_store.test.js
git commit -m "feat(engine): the questions table and its store"
```

```json:metadata
{"files": ["engine/lib/questions/store.js", "engine/lib/engine/db.js", "engine/lib/engine/core.js", "engine/test/questions_store.test.js"], "verifyCommand": "(cd engine && node --test --test-reporter=tap --test-timeout=540000 test/questions_store.test.js)", "acceptanceCriteria": ["A fresh database has the questions table with exactly the Global Constraints columns", "store.create writes one row and one question_opened event (spec null); ids count up from 1", "store.create with a live key returns that row with existing true and writes nothing", "openRows, forBoard and byWait return the right rows; build throws for an unknown source", "rebuild.check replays the table with no difference"], "modelTier": "mechanical"}
```

---

### Task 2: `engine question` open, withdraw, answered, applied, list

**Goal:** The writers' door to the table: `engine question open|withdraw|answered|applied|list`, in `engine/lib/questions/cli.js`, wired into `engine/lib/engine/cli.js`.

**Files:**
- Create: `engine/lib/questions/cli.js`
- Modify: `engine/lib/engine/cli.js:30-31` (SUBS), `:1021-1047` (dispatch)
- Modify: `engine/test/engine_cli.test.js:90` (the usage pin)
- Test: `engine/test/questions_cli.test.js`

**Acceptance Criteria:**
- [ ] `engine question open "<q>" --source permission --subject S --key K --option a --option b` prints `q1`; the same key again prints `q1 existing`.
- [ ] `open` with `--source hold|park|lead`, a bad option word, fewer than 2 or more than 10 options, two equal options, or a `--ref` that is not a JSON object exits 2 and creates no database.
- [ ] `withdraw <qN>|--key K --reason R` prints `withdrawn q<n>`, or `nothing to withdraw` (exit 0) when no live row matches; a `hold` or `park` row is refused (exit 1, `engine: question: q<n> is the engine's own (<source>)`).
- [ ] `answered` prints one JSON line per row `store.forBoard` returns; `applied <qN> --result R` prints `applied q<n>`, `already applied q<n>`, or exits 1 with `engine: question: q<n> is not answered`.
- [ ] `list` prints one JSON line per open row; `list` and `withdraw` on a project with no database print nothing / `nothing to withdraw` and create none.
- [ ] The engine usage line reads `…|inbox-add|ask|question|say|note|pause|unpause|stop> ...`.

**Verify:** `(cd engine && node --test --test-reporter=tap --test-timeout=540000 test/questions_cli.test.js test/engine_cli.test.js test/engine_stop.test.js)` → `# fail 0`

**Steps:**

- [ ] **Step 1: Write the failing test** `engine/test/questions_cli.test.js`

```js
"use strict";
process.env.TC_DESK = "1";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { tmpEnv, homeChannel } = require("./engine_helpers");
const cli = require("../lib/engine/cli");
const dbm = require("../lib/engine/db");
const store = require("../lib/questions/store");

async function run(argv) {
  const out = []; const err = [];
  const rc = await cli.main(argv, { out: (s) => out.push(s), err: (s) => err.push(s), cwd: process.cwd(), stdin: () => "" });
  return { rc, out, err: err.join("") };
}
const OPEN = ["question", "open", "Do you want to proceed?", "--source", "permission", "--subject", "demo · w1", "--key", "p12-abc",
  "--option", "allow", "--option", "deny", "--evidence", "rm -rf build", "--ref", '{"pane":"%12"}', "--project", "p"];
const at = (argv, flag, v) => { const a = [...argv]; a[a.indexOf(flag) + 1] = v; return a; };
const row = (id) => { const d = dbm.open("p"); try { return { ...store.get(d, id) }; } finally { d.close(); } };
const dbFile = (e) => path.join(e.engineDir, "p.sqlite");

test("question open writes one row per live key and prints its id", async () => {
  const e = tmpEnv();
  try {
    assert.deepEqual(await run(OPEN), { rc: 0, out: ["q1"], err: "" });
    assert.deepEqual(await run(OPEN), { rc: 0, out: ["q1 existing"], err: "" });
    assert.deepEqual([row(1).source, row(1).options, row(1).ref, row(1).evidence], ["permission", "allow|deny", '{"pane":"%12"}', "rm -rf build"]);
  } finally { e.restore(); }
});

// mutation: accept --source hold in open -> the first case exits 0 and p.sqlite exists
test("question open refuses the engine's own sources and bad options, and writes nothing", async () => {
  const e = tmpEnv();
  try {
    const one = OPEN.filter((a, i) => !(a === "--option" && OPEN[i + 1] === "deny") && a !== "deny");
    for (const [argv, why] of [
      [at(OPEN, "--source", "hold"), /--source must be permission, merge, scout or prompt/],
      [at(OPEN, "--source", "lead"), /--source must be permission, merge, scout or prompt/],
      [at(OPEN, "--option", "one spec"), /options are 1-40 characters of A-Za-z0-9._-/],
      [one, /give 2 to 10 options/],
      [at(OPEN, "--option", "deny"), /options must differ/],
      [at(OPEN, "--ref", "[1]"), /--ref must be a JSON object/],
      [at(OPEN, "--ref", "{"), /--ref must be a JSON object/],
    ]) {
      const r = await run(argv);
      assert.equal(r.rc, 2, JSON.stringify(argv));
      assert.match(r.err, why, JSON.stringify(argv));
    }
    assert.equal(fs.existsSync(dbFile(e)), false);
  } finally { e.restore(); }
});

test("answered, applied, withdraw and list: the board's loop over its rows", async () => {
  const e = tmpEnv();
  try {
    await run(OPEN);
    const d = dbm.open("p");
    try { store.save(d, "answered", store.answered(store.get(d, 1), "allow", "<@77>", 200), 200); } finally { d.close(); }
    const a = await run(["question", "answered", "--project", "p"]);
    assert.equal(a.rc, 0);
    const got = a.out.map((l) => JSON.parse(l));
    for (const g of got) delete g.asked_at;
    assert.deepEqual(got, [{ id: "q1", source: "permission", subject: "demo · w1", spec: null, wait: null, key: "p12-abc",
      question: "Do you want to proceed?", options: ["allow", "deny"], answer: "allow", answered_by: "<@77>", ref: { pane: "%12" } }]);
    assert.deepEqual(await run(["question", "applied", "q1", "--result", "pressed Yes", "--project", "p"]), { rc: 0, out: ["applied q1"], err: "" });
    assert.deepEqual((await run(["question", "answered", "--project", "p"])).out, []);
    assert.deepEqual(await run(["question", "applied", "q1", "--result", "again", "--project", "p"]), { rc: 0, out: ["already applied q1"], err: "" });
    assert.deepEqual(await run(["question", "withdraw", "q1", "--reason", "late", "--project", "p"]), { rc: 0, out: ["nothing to withdraw"], err: "" });
    assert.deepEqual(await run(at(OPEN, "--key", "p13-def")), { rc: 0, out: ["q2"], err: "" });
    assert.equal((await run(["question", "list", "--project", "p"])).out.map((l) => JSON.parse(l).id).join(","), "q2");
    assert.deepEqual(await run(["question", "withdraw", "--key", "p13-def", "--reason", "answered at the terminal", "--project", "p"]),
      { rc: 0, out: ["withdrawn q2"], err: "" });
    assert.equal(row(2).withdrawn_reason, "answered at the terminal");
    assert.deepEqual((await run(["question", "list", "--project", "p"])).out, []);
    assert.deepEqual(await run(["question", "applied", "q2", "--result", "x", "--project", "p"]), { rc: 1, out: [], err: "engine: question: q2 is not answered\n" });
  } finally { e.restore(); }
});

// mutation: drop the engine-own check in withdraw -> exit 0 and the hold row is withdrawn
test("withdraw refuses a hold row; reads on a project with no database print nothing and make none", async () => {
  const e = tmpEnv();
  try {
    assert.deepEqual(await run(["question", "list", "--project", "p"]), { rc: 0, out: [], err: "" });
    assert.deepEqual(await run(["question", "answered", "--project", "p"]), { rc: 0, out: [], err: "" });
    assert.deepEqual(await run(["question", "withdraw", "q1", "--reason", "x", "--project", "p"]), { rc: 0, out: ["nothing to withdraw"], err: "" });
    assert.equal(fs.existsSync(dbFile(e)), false);
    const d = dbm.open("p");
    try {
      const w = store.build(d, { source: "hold", subject: "alpha", wait: "a@1", key: "wait:a@1", question: "push?", options: ["approve", "deny"] }, 1);
      dbm.tx(d, () => { dbm.put(d, "questions", w); dbm.event(d, { kind: "question", rows: [{ table: "questions", row: w }] }); });
    } finally { d.close(); }
    assert.deepEqual(await run(["question", "withdraw", "q1", "--reason", "x", "--project", "p"]),
      { rc: 1, out: [], err: "engine: question: q1 is the engine's own (hold)\n" });
    assert.equal(row(1).withdrawn_at, null);
    const bad = await run(["question", "withdraw", "q1", "--key", "k", "--reason", "x", "--project", "p"]);
    assert.equal(bad.rc, 2);
    assert.equal((await run(["question", "bogus", "--project", "p"])).rc, 2);
  } finally { e.restore(); }
});
```

(`homeChannel` is imported for Task 3's tests in the same file.)

- [ ] **Step 2: Run it to see it fail**

Run: `(cd engine && node --test --test-reporter=tap --test-timeout=540000 test/questions_cli.test.js)`
Expected: FAIL, `engine: usage: …` (exit 2) for every `question` call: `question` is not a subcommand yet.

- [ ] **Step 3: Write `engine/lib/questions/cli.js`**

```js
"use strict";
// `engine question` (S4 b spec): the writers' door to the one question table. open, withdraw, answered, applied and list
// are here; tick (the question loop when no engine runs) is tick.js, passed in as h.tick. The board (board/questions.py)
// is the main caller; `engine ask` (cli.js) writes the resident lead's rows.
const fs = require("node:fs");
const dbm = require("../engine/db");
const paths = require("../engine/paths");
const store = require("./store");

const USAGE = 'usage: engine question open "<question>" --source permission|merge|scout|prompt --subject <s> --key <k> --option <a> --option <b> '
  + "[--spec <s>] [--evidence <t>] [--ref <json>] | withdraw <qN>|--key <k> --reason <r> | answered | applied <qN> --result <r> | list | tick [--project P]";
const VALUE = ["--source", "--subject", "--key", "--option", "--spec", "--evidence", "--ref", "--reason", "--result", "--project"];

// -> {verb, pos, flags: {option: [..], <flag>: <value>}} or {error}
function parse(args) {
  const [verb, ...rest] = args;
  const pos = []; const flags = { option: [] };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (VALUE.includes(a)) {
      const v = rest[++i];
      if (v === undefined || v.startsWith("--")) return { error: `${a} needs a value` };
      if (a === "--option") flags.option.push(v); else flags[a.slice(2)] = v;
    } else if (a.startsWith("--")) return { error: `unknown option ${a}` };
    else pos.push(a);
  }
  return { verb, pos, flags };
}

const line = (r) => JSON.stringify({ id: store.qid(r), source: r.source, subject: r.subject, spec: r.spec, wait: r.wait, key: r.key,
  question: r.question, options: String(r.options || "").split("|"), answer: r.answer, answered_by: r.answered_by,
  ref: r.ref ? JSON.parse(r.ref) : null, asked_at: r.asked_at });

function open(p, project, io, usage, now) {
  const f = p.flags;
  if (p.pos.length !== 1 || !p.pos[0].trim()) return usage("give the question once");
  if (!store.BOARD.includes(f.source)) return usage("--source must be permission, merge, scout or prompt (hold, park and lead rows are the engine's own)");
  if (!f.subject || !f.key) return usage("--subject and --key are required");
  if (f.option.length < 2 || f.option.length > 10) return usage("give 2 to 10 options");
  if (f.option.some((o) => !store.OPTION_RE.test(o))) return usage("options are 1-40 characters of A-Za-z0-9._-");
  if (new Set(f.option).size !== f.option.length) return usage("options must differ");
  let ref = null;
  if (f.ref !== undefined) {
    try { ref = JSON.parse(f.ref); } catch (_) { ref = undefined; }
    if (!ref || typeof ref !== "object" || Array.isArray(ref)) return usage("--ref must be a JSON object");
  }
  const d = dbm.open(project);
  try {
    const r = store.create(d, { source: f.source, subject: f.subject, key: f.key, question: p.pos[0], options: f.option, spec: f.spec,
      evidence: f.evidence, ref }, now);
    io.out(r.existing ? `${store.qid(r.row)} existing` : store.qid(r.row));
    return 0;
  } finally { d.close(); }
}

function withdraw(p, project, io, usage, now) {
  const f = p.flags;
  if (!f.reason || !f.reason.trim()) return usage("--reason is required");
  const id = p.pos.length === 1 ? store.parseQid(p.pos[0]) : null;
  if (p.pos.length > 1 || (p.pos.length === 1) === !!f.key || (p.pos.length === 1 && id === null)) return usage("name one question: <qN> or --key <k>");
  if (!fs.existsSync(paths.dbPath(project))) { io.out("nothing to withdraw"); return 0; }
  const d = dbm.open(project);
  try {
    const r = id !== null ? store.get(d, id) : store.live(d, f.key);
    if (!r || r.withdrawn_at !== null || r.applied_at !== null) { io.out("nothing to withdraw"); return 0; }
    if (r.source === "hold" || r.source === "park") { io.err(`engine: question: ${store.qid(r)} is the engine's own (${r.source})\n`); return 1; }
    store.save(d, "withdrawn", store.withdrawn(r, f.reason, now), now);
    io.out(`withdrawn ${store.qid(r)}`);
    return 0;
  } finally { d.close(); }
}

function applied(p, project, io, usage, now) {
  const id = p.pos.length === 1 ? store.parseQid(p.pos[0]) : null;
  if (id === null || !p.flags.result) return usage("applied <qN> --result <text>");
  if (!fs.existsSync(paths.dbPath(project))) { io.err(`engine: question: no question ${p.pos[0]}\n`); return 1; }
  const d = dbm.open(project);
  try {
    const r = store.get(d, id);
    if (!r) { io.err(`engine: question: no question ${p.pos[0]}\n`); return 1; }
    if (r.applied_at !== null) { io.out(`already applied ${store.qid(r)}`); return 0; }
    if (r.answered_at === null || r.withdrawn_at !== null) { io.err(`engine: question: ${store.qid(r)} is not answered\n`); return 1; }
    store.save(d, "applied", store.applied(r, p.flags.result, now), now);
    io.out(`applied ${store.qid(r)}`);
    return 0;
  } finally { d.close(); }
}

function read(project, io, rowsOf) {
  if (!fs.existsSync(paths.dbPath(project))) return 0;
  const d = dbm.open(project);
  try { for (const r of rowsOf(d)) io.out(line(r)); return 0; } finally { d.close(); }
}

// h: {resolveProject(flags, io), now(), tick?(project, io)}
async function main(args, io, h) {
  const p = parse(args);
  const usage = (why) => { io.err(`engine: question: ${why ? `${why}; ` : ""}${USAGE}\n`); return 2; };
  if (p.error) return usage(p.error);
  if (!["open", "withdraw", "answered", "applied", "list", "tick"].includes(p.verb)) return usage();
  const project = h.resolveProject(p.flags, io);
  if (!project) return 2;
  const now = h.now();
  if (p.verb === "open") return open(p, project, io, usage, now);
  if (p.verb === "withdraw") return withdraw(p, project, io, usage, now);
  if (p.verb === "applied") return applied(p, project, io, usage, now);
  if (p.pos.length) return usage();
  if (p.verb === "answered") return read(project, io, store.forBoard);
  if (p.verb === "list") return read(project, io, store.openRows);
  return h.tick ? h.tick(project, io) : usage("tick is not wired");
}

module.exports = { main, USAGE };
```

- [ ] **Step 4: Wire it into `engine/lib/engine/cli.js`**

In `SUBS` (line 30-31) put `"question"` right after `"ask"`:
`"repo", "inbox-add", "ask", "question", "say", "note", "pause", "unpause", "stop"];`
In `main`'s switch, after `case "ask": return cmdAsk(rest, io);`:
`case "question": return await require("../questions/cli").main(rest, io, { resolveProject, now: () => Date.now() / 1000 });`

- [ ] **Step 5: Update the usage pin** in `engine/test/engine_cli.test.js:90` to
`"engine: usage: engine <run|status|events|resume|signal|rebuild|enqueue|start|done|drop|set-integration|schedule|wake|merge-branch|repo|inbox-add|ask|question|say|note|pause|unpause|stop> ...\n"`

- [ ] **Step 6: Run the tests to see them pass**

Run: `(cd engine && node --test --test-reporter=tap --test-timeout=540000 test/questions_cli.test.js test/engine_cli.test.js test/engine_stop.test.js)`
Expected: `# fail 0`. Run the two mutations named in the test comments; each makes its test fail; put the code back.

- [ ] **Step 7: Commit**

```bash
git add engine/lib/questions/cli.js engine/lib/engine/cli.js engine/test/questions_cli.test.js engine/test/engine_cli.test.js
git commit -m "feat(engine): engine question open, withdraw, answered, applied, list"
```

```json:metadata
{"files": ["engine/lib/questions/cli.js", "engine/lib/engine/cli.js", "engine/test/questions_cli.test.js", "engine/test/engine_cli.test.js"], "verifyCommand": "(cd engine && node --test --test-reporter=tap --test-timeout=540000 test/questions_cli.test.js test/engine_cli.test.js test/engine_stop.test.js)", "acceptanceCriteria": ["question open prints q1, then q1 existing for the same key", "open with a hold/park/lead source, a bad, missing, repeated option or a non-object --ref exits 2 and creates no database", "withdraw prints withdrawn qN or nothing to withdraw; a hold or park row is refused with exit 1", "answered prints the forBoard rows as JSON lines; applied prints applied qN, already applied qN, or exits 1 not answered", "list and withdraw on a project with no database print nothing / nothing to withdraw and create none", "the usage line lists question after ask"], "modelTier": "mechanical"}
```

---

### Task 3: `engine ask` for the resident lead

**Goal:** `engine ask "<q>" --option a --option b [--recommend a [--why r]]` without `--lead` writes a `lead` row of the question table (many open at once, no on-demand lead needed) when the desk is on.

**Files:**
- Modify: `engine/lib/engine/cli.js` (`cmdAsk`, about lines 955-986)
- Modify: `engine/test/desk_cli.test.js:85`
- Test: `engine/test/questions_cli.test.js` (append)

**Acceptance Criteria:**
- [ ] With a home channel, `engine ask "ship S4 b now?" --option yes --option later --recommend yes --why "tests are green"` prints `asked q1: the answer comes to this window as [Desk] answer: q1: <option>` and writes a row with source `lead`, subject `lead`, options `yes|later`, evidence `I recommend yes: tests are green`, key null; a second ask while the first is open gets `q2`.
- [ ] With the desk off it exits 1 with `engine: ask: the desk is off for p (no home channel, or TC_DESK=0): ask in the terminal` and creates no database.
- [ ] `ask --lead` behaves exactly as before (desk_cli.test.js passes; its usage regex `usage: engine ask --lead ` still matches).

**Verify:** `(cd engine && node --test --test-reporter=tap --test-timeout=540000 test/questions_cli.test.js test/desk_cli.test.js)` → `# fail 0`

**Steps:**

- [ ] **Step 1: Append the failing tests** to `engine/test/questions_cli.test.js`

```js
test("ask without --lead writes a lead row of the question table when the desk is on", async () => {
  const e = tmpEnv();
  try {
    homeChannel("p");
    const r = await run(["ask", "ship S4 b now?", "--option", "yes", "--option", "later", "--recommend", "yes", "--why", "tests are green", "--project", "p"]);
    assert.deepEqual(r, { rc: 0, out: ["asked q1: the answer comes to this window as [Desk] answer: q1: <option>"], err: "" });
    assert.deepEqual([row(1).source, row(1).subject, row(1).options, row(1).evidence, row(1).key],
      ["lead", "lead", "yes|later", "I recommend yes: tests are green", null]);
    const again = await run(["ask", "and S4 c?", "--option", "yes", "--option", "no", "--project", "p"]);
    assert.deepEqual([again.rc, again.out[0].slice(0, 9)], [0, "asked q2:"]); // many open at once
    assert.equal(row(2).evidence, null);
  } finally { e.restore(); }
});

// mutation: drop the deskOn check in residentAsk -> exit 0 and p.sqlite exists
test("ask without --lead refuses when the desk is off, and writes no database", async () => {
  const e = tmpEnv();
  try {
    const r = await run(["ask", "q", "--option", "a", "--option", "b", "--project", "p"]);
    assert.deepEqual(r, { rc: 1, out: [], err: "engine: ask: the desk is off for p (no home channel, or TC_DESK=0): ask in the terminal\n" });
    assert.equal(fs.existsSync(dbFile(e)), false);
  } finally { e.restore(); }
});
```

- [ ] **Step 2: Run to see them fail**

Run: `(cd engine && node --test --test-reporter=tap --test-timeout=540000 test/questions_cli.test.js)`
Expected: the two new tests FAIL (exit 2, usage: `ask` needs `--lead` today).

- [ ] **Step 3: Change `cmdAsk`** in `engine/lib/engine/cli.js`

Replace its usage text with
`` `engine: ask: ${why ? `${why}; ` : ""}usage: engine ask --lead "<question>" --option <a> --option <b> [--recommend <a> [--why "<reason>"]] [--project P] | engine ask "<question>" (the same options, for the resident lead)\n` ``;
replace `if (!lead || question === null) return usage();` with `if (question === null) return usage();`;
and right after `const p = resolveProject({ project }, io); if (!p) return 2;` add
`if (!lead) return residentAsk(io, p, { question, options, recommend, why });`.
Add above `cmdAsk`:

```js
// The resident lead's decision question (S4 b): one `lead` row of the question table, many open at once. The desk draws
// its card and the pinned list; the answer comes back to the lead's window as `[Desk] answer: q<n>: <option>`.
function residentAsk(io, project, { question, options, recommend, why }) {
  if (!paths.deskOn(project)) { io.err(`engine: ask: the desk is off for ${project} (no home channel, or TC_DESK=0): ask in the terminal\n`); return 1; }
  const d = db.open(project);
  try {
    const evidence = recommend === null ? null : `I recommend ${recommend}${why === null ? "" : `: ${why}`}`;
    const { row } = require("../questions/store").create(d, { source: "lead", subject: "lead", question, options, evidence }, Date.now() / 1000);
    io.out(`asked q${row.id}: the answer comes to this window as [Desk] answer: q${row.id}: <option>`);
    return 0;
  } finally { d.close(); }
}
```

- [ ] **Step 4: Update `engine/test/desk_cli.test.js:85`**: that test has no home channel, so an ask without `--lead` is now refused with exit 1, not a usage error: `assert.equal((await run(["ask", "q", "--option", "a", "--option", "b", "--project", "p"])).rc, 1);`

- [ ] **Step 5: Run to see them pass**

Run: `(cd engine && node --test --test-reporter=tap --test-timeout=540000 test/questions_cli.test.js test/desk_cli.test.js)`
Expected: `# fail 0`. Run the named mutation; see it fail; put it back.

- [ ] **Step 6: Commit**

```bash
git add engine/lib/engine/cli.js engine/test/questions_cli.test.js engine/test/desk_cli.test.js
git commit -m "feat(engine): engine ask without --lead asks through the question table"
```

```json:metadata
{"files": ["engine/lib/engine/cli.js", "engine/test/questions_cli.test.js", "engine/test/desk_cli.test.js"], "verifyCommand": "(cd engine && node --test --test-reporter=tap --test-timeout=540000 test/questions_cli.test.js test/desk_cli.test.js)", "acceptanceCriteria": ["with a home channel, engine ask without --lead prints asked q1: the answer comes to this window as [Desk] answer: q1: <option> and writes a lead row with the recommendation as evidence; a second ask gets q2", "with the desk off it exits 1 with the desk-off message and creates no database", "ask --lead behaves as before"], "modelTier": "mechanical"}
```

---

### Task 4: Question texts and the outbox writer

**Goal:** The pure texts of the question table (`engine/lib/questions/text.js`: the full card, the closing line, the "Needs you" op, the ping op) and the engine's outbox writer (`engine/lib/questions/outbox.js`).

**Files:**
- Create: `engine/lib/questions/text.js`
- Create: `engine/lib/questions/outbox.js`
- Test: `engine/test/questions_text.test.js`

**Acceptance Criteria:**
- [ ] `card(cardId, row)` gives a `question` card with text `<subject>: <question>` (plus `\n<evidence>` when set), cut at 1900, and one button per option `ab:desk:q<id>:opt:<i>`.
- [ ] `closedLine(row)` is `answered <answer> at <HH:MM>Z by <who>`, `withdrawn: <reason>` (a withdrawal wins), or null for an open row; `closed(cardId, row)` is an `edit` card with that line and no buttons.
- [ ] `needsYou([])` is `{op:"needs_you", text:"Nothing needs you", rows:[]}`; with rows it starts `Needs you (<n>)`, gives at most 4 button rows (labels `<n>. <option>`), and a long list ends `+<N> more {{c<k>}}` inside the 1800 budget (tokens counted as 100).
- [ ] `ping(rows)` is a `post` op, `tier: "decision"`, `mention_user: true`, with the Global Constraints text for one row and for several.
- [ ] `outbox.write(project, op)` writes one `<13 digits>-<8 hex>.json` file under `<TC_STATE>/discord/<project>/outbox/` and leaves no `.tmp` file.

**Verify:** `(cd engine && node --test --test-reporter=tap --test-timeout=540000 test/questions_text.test.js)` → `# fail 0`

**Steps:**

- [ ] **Step 1: Write the failing test** `engine/test/questions_text.test.js`

```js
"use strict";
process.env.TC_DESK = "1";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { tmpEnv } = require("./engine_helpers");
const text = require("../lib/questions/text");
const outbox = require("../lib/questions/outbox");

const R = (o = {}) => ({ id: 1, source: "permission", subject: "demo · w1", spec: null, wait: null, key: "k", question: "Do you want to proceed?",
  options: "allow|deny", evidence: null, ref: null, card: null, asked_at: 1000, answered_at: null, answer: null, answered_by: null,
  applied_at: null, applied: null, withdrawn_at: null, withdrawn_reason: null, pinged_at: null, closed_at: null, ...o });

test("card: the question, its evidence and one q button per option", () => {
  const c = text.card("c7", R({ id: 3, evidence: "rm -rf build" }));
  assert.deepEqual(c, { id: "c7", type: "question", text: "demo · w1: Do you want to proceed?\nrm -rf build", buttons: [
    { label: "allow", style: 2, custom_id: "ab:desk:q3:opt:0" }, { label: "deny", style: 2, custom_id: "ab:desk:q3:opt:1" }] });
  assert.equal(text.card("c8", R({ evidence: "x".repeat(5000) })).text.length, 1900);
});

test("closedLine and closed: answered, withdrawn (wins), open", () => {
  const ans = R({ answered_at: 1000, answer: "allow", answered_by: "<@77>" }); // 1000 s after the epoch is 00:16 UTC
  assert.equal(text.closedLine(ans), "answered allow at 00:16Z by <@77>");
  assert.equal(text.closedLine({ ...ans, withdrawn_at: 1100, withdrawn_reason: "the prompt changed" }), "withdrawn: the prompt changed");
  assert.equal(text.closedLine(R()), null);
  assert.deepEqual(text.closed("c7", ans), { id: "c7", type: "question", edit: true,
    text: "demo · w1: Do you want to proceed?\nanswered allow at 00:16Z by <@77>", buttons: [] });
});

test("needsYou: the empty state, the header, links and at most four button rows", () => {
  assert.deepEqual(text.needsYou([]), { op: "needs_you", text: "Nothing needs you", rows: [] });
  const items = Array.from({ length: 6 }, (_, i) => ({ row: R({ id: i + 1, card: `c${i + 1}`, asked_at: 1000 + i }),
    buttons: [{ label: "allow", style: 2, custom_id: `ab:desk:q${i + 1}:opt:0` }] }));
  const op = text.needsYou(items);
  const lines = op.text.split("\n");
  assert.equal(lines[0], "Needs you (6)");
  assert.equal(lines[1], "1. demo · w1: Do you want to proceed? · <t:1000:R> {{c1}}");
  assert.equal(op.rows.length, 4);
  assert.deepEqual(op.rows[0], [{ label: "1. allow", style: 2, custom_id: "ab:desk:q1:opt:0" }]);
  assert.equal(text.needsYou([{ row: R(), buttons: null }]).text, "Needs you (1)\n1. demo · w1: Do you want to proceed? · <t:1000:R>");
});

test("needsYou: a long list stops inside the budget and links the first row it leaves out", () => {
  const items = Array.from({ length: 12 }, (_, i) => ({ row: R({ id: i + 1, card: `c${i + 1}`, question: "x".repeat(200), asked_at: 1000 + i }), buttons: null }));
  const op = text.needsYou(items);
  const lines = op.text.split("\n");
  const shown = lines.length - 2; // the header and the +N line
  assert.ok(shown > 0 && shown < 12, String(shown));
  assert.equal(lines.at(-1), `+${12 - shown} more {{c${shown + 1}}}`);
  const cost = op.text.replace(/\{\{c[0-9]+\}\}/g, "x".repeat(100)).length;
  assert.ok(cost <= 1800, String(cost));
});

test("ping: one row names it, several are counted", () => {
  assert.deepEqual(text.ping([R()]), { op: "post", text: "new question: demo · w1: Do you want to proceed? (see Needs you, pinned)", tier: "decision", mention_user: true });
  assert.equal(text.ping([R(), R({ id: 2 }), R({ id: 3 })]).text, "3 new questions (see Needs you, pinned)");
});

test("outbox.write puts one op file in the project's outbox, atomically", () => {
  const e = tmpEnv();
  try {
    const file = outbox.write("p", { op: "needs_you", text: "Nothing needs you", rows: [] });
    const dir = path.join(e.state, "discord", "p", "outbox");
    assert.equal(path.dirname(file), dir);
    const names = fs.readdirSync(dir);
    assert.equal(names.length, 1);
    assert.match(names[0], /^[0-9]{13}-[0-9a-f]{8}\.json$/);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { op: "needs_you", text: "Nothing needs you", rows: [] });
  } finally { e.restore(); }
});
```

- [ ] **Step 2: Run to see it fail**

Run: `(cd engine && node --test --test-reporter=tap --test-timeout=540000 test/questions_text.test.js)`
Expected: FAIL, `Cannot find module '../lib/questions/text'`.

- [ ] **Step 3: Write `engine/lib/questions/text.js`**

```js
"use strict";
// The question table's texts (S4 b spec): the full card of a row the board or the lead asked, the line a closed row's card
// ends with (also the honest reply to a tap on it), the pinned "Needs you" op and the burst ping. Pure. Plain strings until
// S4 a's formatter is merged.
const TEXT_MAX = 1900; // one Discord message with room for the bridge's cut marker
const BUDGET = 1800; // the pinned card's text, each {{c<n>}} jump-link token counted as LINK_LEN
const LINK_LEN = 100;
const MORE_ROOM = 120; // kept for the "+N more" line
const BUTTON_ROWS = 4; // Discord allows 5 action rows; one is kept free
const SHORT = 80;
const cut = (s, n) => { const t = String(s ?? ""); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const oneLine = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const hm = (t) => new Date(t * 1000).toISOString().slice(11, 16);
const optionsOf = (row) => String(row.options || "").split("|").filter(Boolean);
const head = (row) => `${row.subject}: ${oneLine(row.question)}`;

function card(cardId, row) {
  const body = row.evidence ? `${head(row)}\n${row.evidence}` : head(row);
  const buttons = optionsOf(row).slice(0, 25).map((o, i) => ({ label: cut(o, 80), style: 2, custom_id: `ab:desk:q${row.id}:opt:${i}` }));
  return { id: cardId, type: "question", text: cut(body, TEXT_MAX), buttons };
}

// The state of a closed row in one line; null while it is open. A withdrawal after an answer wins.
function closedLine(row) {
  if (row.withdrawn_at !== null && row.withdrawn_at !== undefined) return `withdrawn: ${row.withdrawn_reason || "no reason given"}`;
  if (row.answered_at !== null && row.answered_at !== undefined) return `answered ${row.answer} at ${hm(row.answered_at)}Z by ${row.answered_by || "you"}`;
  return null;
}

function closed(cardId, row) {
  return { id: cardId, type: "question", edit: true, text: `${cut(head(row), TEXT_MAX - 200)}\n${closedLine(row)}`, buttons: [] };
}

// items: [{row, buttons: [{label, style, custom_id}] | null}], oldest first. -> the needs_you outbox op
function needsYou(items) {
  if (!items.length) return { op: "needs_you", text: "Nothing needs you", rows: [] };
  const lines = [`Needs you (${items.length})`];
  let used = lines[0].length;
  const rows = [];
  let shown = 0;
  for (const it of items) {
    const n = shown + 1;
    const link = it.row.card ? ` {{${it.row.card}}}` : "";
    const ln = `${n}. ${cut(oneLine(it.row.subject), 40)}: ${cut(oneLine(it.row.question), SHORT)} · <t:${Math.floor(it.row.asked_at)}:R>${link}`;
    const cost = ln.length + 1 + (link ? LINK_LEN - link.length : 0);
    if (used + cost > BUDGET - MORE_ROOM) break;
    lines.push(ln);
    used += cost;
    shown = n;
    if (it.buttons && it.buttons.length && rows.length < BUTTON_ROWS) {
      rows.push(it.buttons.slice(0, 5).map((b) => ({ label: cut(`${n}. ${b.label}`, 80), style: b.style, custom_id: b.custom_id })));
    }
  }
  if (shown < items.length) {
    const next = items[shown].row;
    lines.push(`+${items.length - shown} more${next.card ? ` {{${next.card}}}` : ""}`);
  }
  return { op: "needs_you", text: lines.join("\n"), rows };
}

// One mention for a burst of new open rows (an outbox post: no desk card pings).
function ping(rows) {
  const t = rows.length === 1
    ? `new question: ${cut(oneLine(rows[0].subject), 40)}: ${cut(oneLine(rows[0].question), SHORT)} (see Needs you, pinned)`
    : `${rows.length} new questions (see Needs you, pinned)`;
  return { op: "post", text: t, tier: "decision", mention_user: true };
}

module.exports = { card, closed, closedLine, needsYou, ping, TEXT_MAX, BUDGET, LINK_LEN };
```

- [ ] **Step 4: Write `engine/lib/questions/outbox.js`**

```js
"use strict";
// The engine's writer into a project's Discord outbox (S4 b): the same file shape as board/discord_feed.py outbox_write,
// <base>/discord/<project>/outbox/<13-digit ms>-<8 hex>.json, written to a .tmp name and renamed so the bridge never
// reads half a file. base: TC_STATE, else ~/.local/state/agent-board (paths.js deskOn's rule).
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const base = () => process.env.TC_STATE || path.join(process.env.HOME || os.homedir(), ".local/state/agent-board");
const dirOf = (project) => path.join(base(), "discord", project, "outbox");

function write(project, op) {
  const dir = dirOf(project);
  fs.mkdirSync(dir, { recursive: true });
  const name = `${String(Date.now()).padStart(13, "0")}-${crypto.randomBytes(4).toString("hex")}.json`;
  const tmp = path.join(dir, `${name}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify(op));
  fs.renameSync(tmp, path.join(dir, name));
  return path.join(dir, name);
}

module.exports = { write, dirOf };
```

- [ ] **Step 5: Run to see it pass**

Run: `(cd engine && node --test --test-reporter=tap --test-timeout=540000 test/questions_text.test.js)`
Expected: `# fail 0`.

- [ ] **Step 6: Commit**

```bash
git add engine/lib/questions/text.js engine/lib/questions/outbox.js engine/test/questions_text.test.js
git commit -m "feat(engine): question card, Needs you and ping texts; the engine's outbox writer"
```

```json:metadata
{"files": ["engine/lib/questions/text.js", "engine/lib/questions/outbox.js", "engine/test/questions_text.test.js"], "verifyCommand": "(cd engine && node --test --test-reporter=tap --test-timeout=540000 test/questions_text.test.js)", "acceptanceCriteria": ["card gives subject: question (+ evidence), cut at 1900, with one ab:desk:q<id>:opt:<i> button per option", "closedLine is answered <answer> at HH:MMZ by <who>, withdrawn: <reason> (wins) or null; closed is an edit card with no buttons", "needsYou: Nothing needs you when empty; Needs you (n) header, at most 4 button rows labelled n. option, a long list ends +N more {{c<k>}} within 1800 with tokens counted as 100", "ping is a decision post op with mention_user true and the exact texts", "outbox.write writes one 13-digit-8-hex .json file under TC_STATE/discord/<project>/outbox and no .tmp"], "modelTier": "mechanical"}
```

---

### Task 5: The desk's question loop

**Goal:** `engine/lib/desk/questions.js` `tick(dctx)`: link every open wait to a row and close it when the wait is answered, post each board or lead row's full card once, edit a closed row's card, ping once per burst, and write the "Needs you" op when the open set changes; called from the desk's `afterDrain`.

**Files:**
- Create: `engine/lib/desk/questions.js`
- Modify: `engine/lib/desk/index.js` (`afterDrain`, line 304-311)
- Test: `engine/test/desk_questions.test.js`

**Acceptance Criteria:**
- [ ] An open wait gets one linked row (`hold` for a `core:hold:` step with options `approve|deny`, `lead` for a `lead:` spec with subject `on-demand lead`, else `park` with the spec's slug as subject), keyed `wait:<wait id>`, with its question card's id once that card exists.
- [ ] When the wait is answered the row is answered with the wait's answer and the Global Constraints "who"; a wait closed as `dropped`, `closed`, `job_ended` or `worker_busy` withdraws the row with the wait's note (or `the spec was closed`).
- [ ] An open row with no wait gets exactly one full card (`text.card`), even over two ticks; its `card` column is set in the same transaction as the post.
- [ ] A closed row with a card gets one `edit` card (`text.closed`); a row withdrawn after it was answered also gets a reply card `q<id> <subject>: withdrawn: <reason>`.
- [ ] Three rows opened within 20 s give one ping post; none before the newest is 20 s old; a later row gets its own ping.
- [ ] The `needs_you` op is written on the first tick and then only when the open set changes; a hold row's buttons are its card's own hold buttons, and a used card gives none.
- [ ] `desk.afterDrain` runs the loop (a board row gets its card through `afterDrain`).

**Verify:** `(cd engine && node --test --test-reporter=tap --test-timeout=540000 test/desk_questions.test.js test/desk_core.test.js test/desk_hold.test.js test/desk_change_answer.test.js test/desk_hold_answered.test.js)` → `# fail 0`

**Steps:**

- [ ] **Step 1: Write the failing tests** in `engine/test/desk_questions.test.js`. The harness (use it as written):

```js
"use strict";
process.env.TC_DESK = "1";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { tmpEnv, homeChannel } = require("./engine_helpers");
const dbm = require("../lib/engine/db");
const store = require("../lib/questions/store");
const questions = require("../lib/desk/questions");
const actions = require("../lib/desk/actions");
const desk = require("../lib/desk");

const A = "docs/superpowers/specs/2026-01-01-alpha-design.md";
const PERM = { source: "permission", subject: "demo · w1", key: "p12-abc", question: "Do you want to proceed?", options: ["allow", "deny"] };
function mk() {
  const e = tmpEnv();
  homeChannel("p");
  const db = dbm.open("p");
  const clock = { t: 1000 };
  const emit = (kind, { rows = [], ...extra } = {}) => dbm.tx(db, () => {
    for (const [table, row] of rows) dbm.put(db, table, row);
    dbm.event(db, { ...extra, kind, rows: rows.map(([table, row]) => ({ table, row })), ts: clock.t });
  });
  const dctx = { db, now: () => clock.t, emit, atomic: (f) => f(), project: "p", effects: [] };
  const ops = () => { const dir = path.join(e.state, "discord", "p", "outbox"); let n = []; try { n = fs.readdirSync(dir); } catch (_) { /* none yet */ }
    return n.filter((x) => x.endsWith(".json")).sort().map((x) => JSON.parse(fs.readFileSync(path.join(dir, x), "utf8"))); };
  const pings = () => ops().filter((o) => o.op === "post");
  const pinned = () => ops().filter((o) => o.op === "needs_you");
  const cards = () => db.prepare("SELECT detail FROM events WHERE kind='desk' ORDER BY seq").all().map((x) => JSON.parse(x.detail).card).filter(Boolean);
  const wait = (w) => emit("test_seed", { rows: [["waits", { step: "core:park:1", kind: "needs_you", options: "approve|deny|fail",
    recommendation: JSON.stringify({ option: "approve", why: "w", confidence: "low" }), asked_at: clock.t, answered_at: null, answer: null, note: null, ...w }]] });
  const card = (id, w, o = {}) => emit("test_seed", { rows: [["desk_cards", { id, type: "question", src_row: null, action: null, args: null, hash: null,
    options: w.options || "approve|deny|fail", spec: w.spec, wait: w.id, state_key: null, text: "q", created_at: clock.t, expires_at: null, used_at: null, ...o }]] });
  const q = (id) => ({ ...store.get(db, id) });
  return { e, db, clock, dctx, ops, pings, pinned, cards, wait, card, q, emit, done() { db.close(); e.restore(); } };
}
```

Write these tests (each in `try { … } finally { h.done(); }`):

1. `a board row gets one full card with its q buttons, once` — `store.create(h.db, PERM, 1000)`; `questions.tick(h.dctx)` twice; `h.cards()` has exactly one card, `type: "question"`, buttons `ab:desk:q1:opt:0` and `ab:desk:q1:opt:1`; `h.q(1).card` equals that card's id. Mutation: drop `card IS NULL` from the fullCards query → two cards.
2. `an open wait gets one linked row, and its answer closes it with who answered` — `h.wait({ id: "w1", spec: A, question: "merge alpha?\nevidence…" })`, `h.card("c1", { id: "w1", spec: A })`; tick → `store.byWait(db, "w1")` has `source: "park"`, `subject: "alpha"`, `question: "merge alpha?"`, `options: "approve|deny|fail"`, `card: "c1"`, `key: "wait:w1"`; a second tick adds no row. Then answer the wait (`h.emit("test_seed", { rows: [["waits", { ...wait row, answered_at: 1010, answer: "approve" }]] })`) and insert an inbox signal row (`inbox.insert(h.db, { source: "user", source_id: "s1", spec: A, kind: "signal", payload: { answer: "approve", note: "from Discord", wait: "w1" } }, 1010)`); tick → row answered `approve` at 1010 by `you on Discord`. A second wait `w2` answered with `answer: "dropped", note: "dropped by the user"` → its row withdrawn with reason `dropped by the user`.
3. `a hold wait links as hold with approve|deny; an on-demand lead's wait as lead` — waits with `step: "core:hold:h1"` and with `spec: "lead:L1"`, `step: "desk:lead"`; rows `source` `hold` (options `approve|deny`) and `lead` (subject `on-demand lead`, spec null).
4. `an answered row's card is edited with its closing line; a withdrawal after the answer also posts a reply` — create PERM, tick (card cN); `store.save(db, "answered", store.answered(q(1), "allow", "<@77>", 1005), 1005)`; tick → the last card is `{ id: cN, edit: true, text: "demo · w1: Do you want to proceed?\nanswered allow at 00:16Z by <@77>", buttons: [] }`; one more tick adds no card; `store.save(db, "withdrawn", store.withdrawn(q(1), "the prompt changed", 1020), 1020)`; `h.clock.t = 1021`; tick → a reply card with text `q1 demo · w1: withdrawn: the prompt changed` and an edit card ending `withdrawn: the prompt changed`.
5. `a burst pings once` — rows at t 1000, 1005, 1010 (`store.create` with keys k1..k3); tick at 1015 → `h.pings()` empty; tick at 1030 → one ping `{ op: "post", text: "3 new questions (see Needs you, pinned)", tier: "decision", mention_user: true }`; tick at 1031 → still one; a row at 1031, tick at 1040 → one; tick at 1052 → two pings, the second `new question: demo · w1: …`. Mutation: drop the `t - newest < BURST_S` check → a ping at 1015.
6. `a steady trickle is pinged by 120 s` — a row every 10 s from 1000 to 1120, a tick after each; `h.pings().length >= 1` by t 1120.
7. `the Needs you op follows the open set and is written only on change` — tick with no rows → `h.pinned()` is `[{ op: "needs_you", text: "Nothing needs you", rows: [] }]`; tick again → still one op; create PERM, tick → a second op whose text starts `Needs you (1)` and whose rows are `[[{ label: "1. allow", style: 2, custom_id: "ab:desk:q1:opt:0" }, { label: "1. deny", … "ab:desk:q1:opt:1" }]]`; answer it, tick → the last op is `Nothing needs you`. Mutation: drop the hash comparison → each tick writes an op.
8. `a hold row's pinned buttons are its card's own, and a used card gives none` — seed wait `w3` with `step: "core:hold:h1"`, an `awaiting_you` event `h.emit("awaiting_you", { spec: A, step: "core:hold:h1", stored: { call_hash: "abc", rule: "git_push" } })`, then the card `h.card("c3", { id: "w3", spec: A }, { options: "approve|deny", hash: actions.holdHash(h.db, <the wait row>) })`; tick → the last needs_you op's rows contain `ab:desk:c3:hold:approve:<holdTag>` and `ab:desk:c3:hold:deny:<holdTag>` where `holdTag = actions.holdTag(h.db, <wait row>)`; set the card's `used_at`, answer nothing, tick → the op's rows are `[]` (the line stays, without buttons).
9. `afterDrain runs the question loop` — create PERM; `await desk.afterDrain(h.dctx, { skip: async () => true })`; `h.cards()` has the q card. Mutation: remove the `questions.tick` call from afterDrain → no card.

- [ ] **Step 2: Run to see them fail**

Run: `(cd engine && node --test --test-reporter=tap --test-timeout=540000 test/desk_questions.test.js)`
Expected: FAIL, `Cannot find module '../lib/desk/questions'`.

- [ ] **Step 3: Write `engine/lib/desk/questions.js`**

```js
"use strict";
// The desk's question loop (S4 b spec): every open wait gets its linked question row and closes it when answered, every
// other open row gets its full card once, a closed row's card gets its closing line, a burst of new rows pings once, and
// the pinned "Needs you" op follows the open set. Runs in afterDrain (after questionCards) and in `engine question tick`.
// Rows are written as `question` events (no spec); cards as `desk` events, which the feed turns into card lines.
const crypto = require("node:crypto");
const store = require("../questions/store");
const text = require("../questions/text");
const outbox = require("../questions/outbox");
const paths = require("../engine/paths");
const actions = require("./actions");

const BURST_S = 20; // a ping waits until the newest unpinged question is this old
const BURST_MAX_S = 120; // and never longer than this after the oldest
const CLOSED_WAIT = ["dropped", "closed", "job_ended", "worker_busy"]; // a wait closed with no answer: its row is withdrawn
const firstLine = (s) => String(s ?? "").split("\n")[0];
const isHold = (w) => String(w.step || "").startsWith("core:hold:");
const cardOf = (db, waitId) => db.prepare("SELECT * FROM desk_cards WHERE type='question' AND wait=? ORDER BY rowid DESC LIMIT 1").get(waitId) || null;

// who answered a wait: the desk's signal carries the note "from Discord"; any other signal came from the terminal
function waitAnsweredBy(db, w) {
  const s = db.prepare("SELECT payload FROM inbox WHERE source='user' AND kind='signal' AND json_extract(payload, '$.wait')=? ORDER BY id DESC LIMIT 1").get(w.id);
  if (!s) return String(w.spec).startsWith("lead:") ? "you on Discord" : "the engine";
  let p = null;
  try { p = JSON.parse(s.payload); } catch (_) { p = null; }
  return p && p.note === "from Discord" ? "you on Discord" : "the terminal";
}

function linkWaits(dctx) {
  const { db, now, emit } = dctx;
  for (const w of db.prepare("SELECT * FROM waits WHERE answered_at IS NULL ORDER BY asked_at, id").all()) {
    const have = store.byWait(db, w.id);
    const c = cardOf(db, w.id);
    if (have) {
      if (!have.card && c) dctx.atomic(() => emit("question", { step: "q_card", rows: [["questions", { ...have, card: c.id }]] }));
      continue;
    }
    const lead = String(w.spec).startsWith("lead:");
    dctx.atomic(() => {
      const row = store.build(db, { source: isHold(w) ? "hold" : lead ? "lead" : "park", subject: lead ? "on-demand lead" : paths.specSlug(w.spec),
        spec: lead ? null : w.spec, wait: w.id, key: `wait:${w.id}`, question: firstLine(w.question),
        options: isHold(w) ? ["approve", "deny"] : String(w.options || "approve|deny|fail").split("|").filter(Boolean), card: c ? c.id : null }, now());
      emit("question", { step: "q_linked", rows: [["questions", row]] });
    });
  }
  const closing = db.prepare("SELECT q.id AS qid, w.id AS wid FROM questions q JOIN waits w ON w.id = q.wait WHERE q.answered_at IS NULL "
    + "AND q.withdrawn_at IS NULL AND w.answered_at IS NOT NULL ORDER BY q.id").all();
  for (const { qid, wid } of closing) {
    const q = store.get(db, qid);
    const w = db.prepare("SELECT * FROM waits WHERE id=?").get(wid);
    const done = CLOSED_WAIT.includes(w.answer) ? store.withdrawn(q, w.note || "the spec was closed", w.answered_at)
      : store.answered(q, w.answer, q.answered_by || waitAnsweredBy(db, w), w.answered_at);
    dctx.atomic(() => emit("question", { step: done.withdrawn_at !== null ? "q_withdrawn" : "q_answered", rows: [["questions", done]] }));
  }
}

function fullCards(dctx) {
  const { db, emit } = dctx;
  const index = require("./index"); // here: index.js requires this file
  for (const q of db.prepare("SELECT * FROM questions WHERE wait IS NULL AND card IS NULL AND answered_at IS NULL AND withdrawn_at IS NULL ORDER BY id").all()) {
    dctx.atomic(() => {
      const c = index.post(dctx, "question_card", (id) => text.card(id, q), { spec: q.spec, options: q.options }, { question: store.qid(q) });
      emit("question", { step: "q_card", rows: [["questions", { ...q, card: c.id }]] });
    });
  }
}

function closedCards(dctx) {
  const { db, now, emit } = dctx;
  const index = require("./index");
  const due = db.prepare("SELECT * FROM questions WHERE wait IS NULL AND card IS NOT NULL AND (answered_at IS NOT NULL OR withdrawn_at IS NOT NULL) "
    + "AND (closed_at IS NULL OR (withdrawn_at IS NOT NULL AND withdrawn_at > closed_at)) ORDER BY id").all();
  for (const q of due) {
    const c = db.prepare("SELECT * FROM desk_cards WHERE id=?").get(q.card);
    const t = now();
    dctx.atomic(() => {
      if (c) emit("desk", { step: "question_closed", question: store.qid(q), card: text.closed(q.card, q), rows: [["desk_cards", { ...c, used_at: c.used_at === null ? t : c.used_at }]] });
      if (q.withdrawn_at !== null && q.answered_at !== null) index.reply(dctx, "question_withdrawn", `${store.qid(q)} ${q.subject}: ${text.closedLine(q)}`, { question: store.qid(q) });
      emit("question", { step: "q_closed", rows: [["questions", { ...q, closed_at: t }]] });
    });
  }
}

function ping(dctx) {
  const { db, now, emit } = dctx;
  const due = db.prepare("SELECT * FROM questions WHERE pinged_at IS NULL AND answered_at IS NULL AND withdrawn_at IS NULL ORDER BY asked_at, id").all();
  if (!due.length) return;
  const t = now();
  const newest = Math.max(...due.map((q) => q.asked_at));
  if (t - newest < BURST_S && t - due[0].asked_at < BURST_MAX_S) return;
  outbox.write(dctx.project, text.ping(due)); // before the mark: a crash between the two pings twice, never not at all
  dctx.atomic(() => emit("question", { step: "q_pinged", rows: due.map((q) => ["questions", { ...q, pinged_at: t }]) }));
}

// The buttons a row shows on the pinned card: a hold's or park's are its full card's own (the same tap path, holdTag
// included); a board or lead row's are its q buttons. null: none (no card yet, a used card, more than 5 options).
function buttonsOf(db, q) {
  const opts = String(q.options || "").split("|").filter(Boolean);
  if (!q.card || opts.length > 5) return null;
  if (!q.wait) return opts.map((o, i) => ({ label: o, style: 2, custom_id: `ab:desk:q${q.id}:opt:${i}` }));
  const c = db.prepare("SELECT * FROM desk_cards WHERE id=?").get(q.card);
  if (!c || c.used_at !== null) return null;
  if (q.source === "hold") {
    const w = db.prepare("SELECT * FROM waits WHERE id=?").get(q.wait);
    const tag = w ? actions.holdTag(db, w) : null;
    if (!tag || String(c.hash || "").slice(0, 12) !== tag) return null;
    return [{ label: "approve", style: 3, custom_id: `ab:desk:${c.id}:hold:approve:${tag}` }, { label: "deny", style: 2, custom_id: `ab:desk:${c.id}:hold:deny:${tag}` }];
  }
  return String(c.options || "").split("|").filter(Boolean).map((o, i) => ({ label: o, style: 2, custom_id: `ab:desk:${c.id}:opt:${i}` }));
}

function needsYou(dctx) {
  const { db, now, emit } = dctx;
  const op = text.needsYou(store.openRows(db).map((row) => ({ row, buttons: buttonsOf(db, row) })));
  const hash = crypto.createHash("sha1").update(JSON.stringify(op)).digest("hex");
  const last = db.prepare("SELECT value FROM desk_state WHERE key='needs_you_hash'").get();
  if (last && last.value === hash) return;
  outbox.write(dctx.project, op);
  dctx.atomic(() => emit("question", { step: "q_needs_you", rows: [["desk_state", { key: "needs_you_hash", value: hash, updated_at: now() }]] }));
}

function tick(dctx) {
  if (!dctx.project) return; // a bare desk pass with no project (desk_hold_answered.test.js deskPass): no table work
  linkWaits(dctx);
  fullCards(dctx);
  closedCards(dctx);
  try { ping(dctx); needsYou(dctx); } catch (_) { /* an outbox that cannot be written: the next tick tries again */ }
}

module.exports = { tick, linkWaits, fullCards, closedCards, ping, needsYou, buttonsOf, BURST_S, BURST_MAX_S };
```

- [ ] **Step 4: Call it from `afterDrain`** in `engine/lib/desk/index.js`: after `questionCards(dctx);` add `require("./questions").tick(dctx); // S4 b: the question table, its cards, the pinned list and the ping`.

- [ ] **Step 5: Run the new and the existing desk tests**

Run: `(cd engine && node --test --test-reporter=tap --test-timeout=540000 test/desk_questions.test.js test/desk_core.test.js test/desk_hold.test.js test/desk_change_answer.test.js test/desk_hold_answered.test.js)`
Expected: `# fail 0`. The existing desk tests must pass unchanged: the loop's own writes are `question` events (not `desk`), and its ping and pinned card are outbox files, not card lines. If one fails, find why before changing it; do not edit an existing assertion in this task. Run the three named mutations; each fails its test; put the code back.

- [ ] **Step 6: Commit**

```bash
git add engine/lib/desk/questions.js engine/lib/desk/index.js engine/test/desk_questions.test.js
git commit -m "feat(desk): the question loop: linked waits, full cards, closing lines, burst ping, Needs you op"
```

```json:metadata
{"files": ["engine/lib/desk/questions.js", "engine/lib/desk/index.js", "engine/test/desk_questions.test.js"], "verifyCommand": "(cd engine && node --test --test-reporter=tap --test-timeout=540000 test/desk_questions.test.js test/desk_core.test.js test/desk_hold.test.js test/desk_change_answer.test.js test/desk_hold_answered.test.js)", "acceptanceCriteria": ["an open wait gets one linked hold, lead or park row keyed wait:<id> with its card id once the card exists", "an answered wait answers its row with the wait's answer and who; a dropped/closed/job_ended/worker_busy wait withdraws it with the wait's note", "an open row with no wait gets exactly one full card over two ticks, its card column set in the same transaction", "a closed row's card gets one edit card; a withdrawal after an answer also posts the reply q<id> <subject>: withdrawn: <reason>", "three rows within 20 s ping once, none before the newest is 20 s old, a later row gets its own ping", "the needs_you op is written on the first tick and then only on change; a hold row's buttons are its card's hold buttons and a used card gives none", "afterDrain runs the loop"], "modelTier": "standard"}
```

---

### Task 6: Taps on table rows and honest old cards

**Goal:** The desk answers a tap `ab:desk:q<id>:opt:<i>` on an open board or lead row (a lead row's answer goes to the lead's window), and every tap on a card whose question row is closed replies with the row's closing line instead of "state changed; ask again" or "expired; ask again".

**Files:**
- Modify: `engine/lib/desk/index.js` (`QTAP`, `onTap`, `stale`, the opt path, the confirm `pass.check` reply, exports)
- Modify: `engine/test/desk_core.test.js`, `engine/test/desk_hold.test.js`, `engine/test/desk_hold_answered.test.js`, `engine/test/desk_change_answer.test.js` (only assertions whose case now has a closed linked row)
- Test: `engine/test/desk_qtap.test.js`

**Acceptance Criteria:**
- [ ] A tap on option `i` of an open `lead`, `permission`, `merge`, `scout` or `prompt` row answers it (`answered_by` `<@author_id>`), replies `answered q<id> (<subject>): <option>`, and for a `lead` row writes a `desk` event with `lead_line: "[Desk] answer: q<id>: <option>"`.
- [ ] A second tap on that row replies its closing line (`answered <option> at <HH:MM>Z by <@author>`); a withdrawn row replies `withdrawn: <reason>`; an unknown row, an option index past the end, or a `hold`/`park` row replies `state changed; ask again` and changes nothing.
- [ ] A tap on a wait's full card (option, hold, Change answer) whose linked row is closed replies that row's closing line where it replied `state changed; ask again` before; `already resumed; nothing to change` and `spec ended; nothing to change` keep precedence.
- [ ] A tap on a used or expired Confirm card for an `answer` whose spec's newest linked row is closed replies that row's closing line instead of `expired; ask again`.
- [ ] `require("engine/lib/desk").QTAP.source` is `^ab:desk:q([0-9]{1,9}):opt:([0-9]{1,2})$`.

**Verify:** `(cd engine && node --test --test-reporter=tap --test-timeout=540000 test/desk_qtap.test.js test/desk_questions.test.js test/desk_core.test.js test/desk_hold.test.js test/desk_change_answer.test.js test/desk_hold_answered.test.js)` → `# fail 0`

**Steps:**

- [ ] **Step 1: Write the failing tests** in `engine/test/desk_qtap.test.js`. Use the same `mk()` harness as Task 5's test file (copy it), plus
`const tap = (h, custom_id, author = "77") => desk.handle(h.dctx, { id: 900 + (h.n = (h.n || 0) + 1), source: "button", kind: "tap", payload: JSON.stringify({ custom_id, message_id: "m", author_id: author }) });`
and `const replies = (h) => h.cards().filter((c) => c.type === "reply").map((c) => c.text);`. Tests:

1. `a tap answers a lead row once and sends the lead its line` — `store.create(h.db, { source: "lead", subject: "lead", question: "ship?", options: ["yes", "no"] }, 1000)`; `tap(h, "ab:desk:q1:opt:0")` → `h.q(1)` answered `yes` by `<@77>` at 1000; the `desk` event whose detail `step` is `question_answered` has `lead_line: "[Desk] answer: q1: yes"`; `replies(h).at(-1)` is `answered q1 (lead): yes`; tap again → `answered yes at 00:16Z by <@77>`, and the row's `answered_at` is unchanged.
2. `a withdrawn, unknown, out-of-range or engine-owned row is not answered` — withdrawn PERM row → `withdrawn: gone`; `ab:desk:q99:opt:0` → `state changed; ask again`; `ab:desk:q1:opt:5` on an open PERM row → `state changed; ask again`, row still open; a `hold` row built with `store.build` and seeded (as in Task 1's test) → `state changed; ask again`, still open. Mutation: drop the `hold`/`park` source check → the hold row is answered.
3. `a stale option tap on a wait's card names the answer` — seed wait `w1` (park) answered `approve` at 1000, its card `c1` (`used_at: 1000`), and its linked row answered `approve` by `you on Discord` (run `questions.tick` after seeding a signal row, as in Task 5 test 2); `tap(h, "ab:desk:c1:opt:0")` → `answered approve at 00:16Z by you on Discord`. Mutation: return the old literal in the opt path → this fails.
4. `the engine and the bridge share one q tap pattern` — `assert.equal(desk.QTAP.source, "^ab:desk:q([0-9]{1,9}):opt:([0-9]{1,2})$")`.

- [ ] **Step 2: Run to see them fail**

Run: `(cd engine && node --test --test-reporter=tap --test-timeout=540000 test/desk_qtap.test.js)`
Expected: FAIL (`not a desk button` drops: `TAP` does not match `ab:desk:q…`; `desk.QTAP` undefined).

- [ ] **Step 3: Change `engine/lib/desk/index.js`**

Add requires `const store = require("../questions/store");` and `const qtext = require("../questions/text");`, and after the `TAP` line:

```js
// A tap on a question-table row's option (S4 b): the same pattern as the bridge's QTAP_RE (tools/discord-bridge/lib/desk.js)
const QTAP = /^ab:desk:q([0-9]{1,9}):opt:([0-9]{1,2})$/;
// The closing line of a card's closed question row (the wait's linked row), else null: the honest reply to a tap on it
const closedOf = (db, card) => { const q = card && card.wait ? store.byWait(db, card.wait) : null; return q ? qtext.closedLine(q) : null; };
// The same for a Confirm card of an answer: the newest linked row of its spec's waits
const closedOfSpec = (db, spec) => {
  const q = db.prepare("SELECT q.* FROM questions q JOIN waits w ON w.id = q.wait WHERE w.spec=? ORDER BY q.id DESC LIMIT 1").get(spec);
  return q ? qtext.closedLine(q) : null;
};
```

Change `stale`'s last branch from `"state changed; ask again"` to `closedOf(db, card) || "state changed; ask again"`.

Add the tap handler:

```js
// A tap on a table row's option: an open board or lead row is answered here; the board applies a board row's answer
// (board/questions.py), a lead row's goes to the lead's window as a lead line. A hold or park row never has q buttons.
function onQuestionTap(dctx, row, p, m) {
  const { db, now, emit } = dctx;
  const q = store.get(db, m[1]);
  if (!q || q.wait !== null || q.source === "hold" || q.source === "park") { reply(dctx, "answer", "state changed; ask again", { row: row.id }); return undefined; }
  const closedLine = qtext.closedLine(q);
  if (closedLine) { reply(dctx, "answer", closedLine, { row: row.id }); return undefined; }
  const option = String(q.options || "").split("|")[Number(m[2])];
  if (option === undefined) { reply(dctx, "answer", "state changed; ask again", { row: row.id }); return undefined; }
  const done = store.answered(q, option, p.author_id ? `<@${p.author_id}>` : "you on Discord", now());
  emit("desk", { step: "question_answered", row: row.id, question: store.qid(q), option, rows: [["questions", done]],
    ...(q.source === "lead" ? { lead_line: `[Desk] answer: ${store.qid(q)}: ${option}` } : {}) });
  reply(dctx, "answer", `answered ${store.qid(q)} (${q.subject}): ${option}`, { row: row.id });
  return undefined;
}
```

In `onTap`, first line after `const { db, now, emit } = dctx;`: `const qm = QTAP.exec(String(p.custom_id || "")); if (qm) return onQuestionTap(dctx, row, p, qm);`.
In the option path (`m[4] !== undefined`) replace the reply text `"state changed; ask again"` with `closedOf(db, card) || "state changed; ask again"`.
Replace `if (bad) { reply(dctx, "confirm", bad, { row: row.id }); return undefined; }` with:

```js
  if (bad) {
    const a = card && card.type === "confirm" && card.action === "answer" ? parse(card.args) : null;
    reply(dctx, "confirm", (a && a.spec && closedOfSpec(db, a.spec)) || bad, { row: row.id });
    return undefined;
  }
```

Export `QTAP` from `module.exports`.

- [ ] **Step 4: Run the new and existing desk tests**

Run: `(cd engine && node --test --test-reporter=tap --test-timeout=540000 test/desk_qtap.test.js test/desk_questions.test.js test/desk_core.test.js test/desk_hold.test.js test/desk_change_answer.test.js test/desk_hold_answered.test.js)`
Expected: the new tests pass. Some of the 9 existing `state changed; ask again` assertions (`grep -n "state changed; ask again" engine/test/*.js`) and `expired; ask again` assertions on an answer's Confirm card now get a closing line: that is the spec's Goal 4. Change such an assertion to the exact closing line only after checking, in that test, that the card's wait (or the Confirm's spec) has a linked row that is answered or withdrawn at that point; leave every other assertion as it is. List each changed assertion (file:line, old, new) in your report.

- [ ] **Step 5: Commit**

```bash
git add engine/lib/desk/index.js engine/test/desk_qtap.test.js engine/test/desk_core.test.js engine/test/desk_hold.test.js engine/test/desk_hold_answered.test.js engine/test/desk_change_answer.test.js
git commit -m "feat(desk): answer question-table taps; a tap on a closed card says what happened"
```

```json:metadata
{"files": ["engine/lib/desk/index.js", "engine/test/desk_qtap.test.js", "engine/test/desk_core.test.js", "engine/test/desk_hold.test.js", "engine/test/desk_hold_answered.test.js", "engine/test/desk_change_answer.test.js"], "verifyCommand": "(cd engine && node --test --test-reporter=tap --test-timeout=540000 test/desk_qtap.test.js test/desk_questions.test.js test/desk_core.test.js test/desk_hold.test.js test/desk_change_answer.test.js test/desk_hold_answered.test.js)", "acceptanceCriteria": ["a q tap answers an open lead/board row by <@author>, replies answered q<id> (<subject>): <option>, and a lead row's answer is a [Desk] answer: q<id>: <option> lead line", "a second tap replies the closing line; withdrawn replies withdrawn: <reason>; unknown, out-of-range or hold/park rows reply state changed; ask again and change nothing", "a tap on a wait's card whose linked row is closed replies its closing line where it said state changed; ask again; already resumed and spec ended keep precedence", "a used or expired answer Confirm card whose spec's newest linked row is closed replies its closing line instead of expired; ask again", "desk.QTAP.source is ^ab:desk:q([0-9]{1,9}):opt:([0-9]{1,2})$"], "modelTier": "standard"}
```

---

### Task 7: `engine question tick`, the loop when no engine runs

**Goal:** `engine question tick [--project P]` runs the question loop once for a desk-on project with no engine running: it drains only question taps, runs `desk/questions.js`, mirrors the new events to the feed and publishes lead lines.

**Files:**
- Create: `engine/lib/questions/tick.js`
- Modify: `engine/lib/engine/inbox.js` (`drain`'s `tap` filter)
- Modify: `engine/lib/engine/cli.js` (pass `tick` to the question CLI)
- Test: `engine/test/questions_tick.test.js`

**Acceptance Criteria:**
- [ ] Desk off → prints `desk off`; an engine running (the project's lock file names a live pid) → `engine running`; no database → `no questions`; each exits 0 and writes nothing.
- [ ] Otherwise it prints `ticked`: an open board row's full card is a `card` line in the project's feed file; the outbox has the `needs_you` op.
- [ ] A new `ab:desk:q…` button row is drained and answers its row; a button row with another custom id (`ab:desk:c1:opt:0`) stays `new`.
- [ ] A tapped `lead` row's answer reaches `<engine dir>/<project>.lead.jsonl` as `[Desk] answer: q<id>: <option>`; history from before the first tick is not replayed into that file.
- [ ] `engine rebuild --check` finds no difference after a tick.

**Verify:** `(cd engine && node --test --test-reporter=tap --test-timeout=540000 test/questions_tick.test.js test/questions_cli.test.js test/desk_core.test.js)` → `# fail 0`

**Steps:**

- [ ] **Step 1: Write the failing tests** in `engine/test/questions_tick.test.js`: `process.env.TC_DESK = "1"`, `tmpEnv()`, `homeChannel("p")`, and call `require("../lib/questions/tick").run("p", { now: () => clock.t, running: () => false })` directly (the CLI path is one line). Tests:

1. `desk off, engine running and no database each say so and write nothing` — without `homeChannel` → `desk off`; with it, no database → `no questions` and no `p.sqlite`; with a row and `running: () => true` → `engine running` and no outbox file.
2. `a tick draws the card, the Needs you op and drains only q taps` — `store.create` a PERM row; insert two button rows with `inbox.insert` (`ab:desk:c1:opt:0` and, after the first tick, `ab:desk:q1:opt:0`, author `77`); first `run` → `ticked`; the feed file (`paths.feedPath("p")`) has a line `kind: "card"` whose `card.buttons[0].custom_id` is `ab:desk:q1:opt:0`; the outbox has a `needs_you` op starting `Needs you (1)`; second `run` → row 1 answered `allow` by `<@77>`; the `ab:desk:c1:opt:0` row's state is still `new`. Mutation: drop the `tap` filter in `inbox.drain` → the c1 row is `dropped`.
3. `a lead row's answer reaches the lead file, and old history is not replayed` — seed one `awaiting_you` event before the first tick (it would be a lead line); `store.create` a `lead` row; `run`; tap `ab:desk:q1:opt:1`; `run`; `fs.readFileSync(path.join(e.engineDir, "p.lead.jsonl"))` has exactly one line whose `text` is `[Desk] answer: q1: no`.
4. `rebuild --check finds no difference after a tick` — after test 2's steps, `rebuild.check("p").diffs` is `[]`.

- [ ] **Step 2: Run to see them fail**

Run: `(cd engine && node --test --test-reporter=tap --test-timeout=540000 test/questions_tick.test.js)`
Expected: FAIL, `Cannot find module '../lib/questions/tick'`.

- [ ] **Step 3: Add the `tap` filter to `inbox.drain`** in `engine/lib/engine/inbox.js`: the options become `{ source, tap } = {}` and the row pick becomes

```js
    const where = ["state='new'"]; const args = [];
    if (source !== undefined) { where.push("source=?"); args.push(source); }
    if (tap !== undefined) { where.push("json_extract(payload, '$.custom_id') LIKE ?"); args.push(tap); }
    const next = db.prepare(`SELECT id FROM inbox WHERE ${where.join(" AND ")} ORDER BY id LIMIT 1`).get(...args);
```

and the comment above `drain` says: `with {tap}, only rows whose payload custom_id is LIKE that pattern`.

- [ ] **Step 4: Write `engine/lib/questions/tick.js`**

```js
"use strict";
// `engine question tick` (S4 b spec, "No engine, no loss"): the desk's question loop once, for a project whose desk is on
// and whose engine is not running (a running engine runs the same loop in afterDrain). It drains only question taps
// (ab:desk:q…), runs desk/questions.js, mirrors the events it wrote to the feed (the bridge posts their cards) and
// publishes lead lines (a lead row's answer). The board calls it every feed tick (board/questions.py).
const fs = require("node:fs");
const dbm = require("../engine/db");
const paths = require("../engine/paths");
const inbox = require("../engine/inbox");
const feed = require("../engine/feed");
const lead = require("../engine/lead");

// The core's emit and atomic for one database outside the core. within(fn): fn runs inside a transaction someone else
// opened (the drain's), so emit must not open its own.
function context(db, project, now) {
  let inTx = false;
  const pk = (table) => db.prepare(`PRAGMA table_info(${table})`).all().find((c) => c.pk === 1).name;
  const atomic = (fn) => (inTx ? fn() : dbm.tx(db, () => { inTx = true; try { return fn(); } finally { inTx = false; } }));
  function emit(kind, { spec = null, job = null, rows = [], kind: detailKind, ...extra } = {}) {
    atomic(() => {
      const full = rows.map(([table, row]) => {
        dbm.put(db, table, row);
        const k = pk(table);
        return { table, row: db.prepare(`SELECT * FROM ${table} WHERE ${k}=?`).get(row[k]) };
      });
      dbm.event(db, { spec, job, kind, rows: full, ts: now(), ...extra, detailKind });
    });
  }
  const within = (fn) => { inTx = true; try { return fn(); } finally { inTx = false; } };
  return { dctx: { db, now, emit, atomic, project, effects: [], config: {} }, within };
}

// -> "desk off" | "engine running" | "no questions" | "ticked"
async function run(project, { now = () => Date.now() / 1000, running }) {
  if (!paths.deskOn(project)) return "desk off";
  if (running(project)) return "engine running";
  if (!fs.existsSync(paths.dbPath(project))) return "no questions";
  const db = dbm.open(project);
  try {
    lead.begin(project, db); // a first lead file starts after today's history, as `engine start` does
    const from = db.prepare("SELECT COALESCE(MAX(seq), 0) AS s FROM events").get().s;
    const { dctx, within } = context(db, project, now);
    const desk = require("../desk");
    inbox.drain(db, (r) => within(() => desk.handle(dctx, r)), now(), { source: "button", tap: "ab:desk:q%" });
    require("../desk/questions").tick(dctx);
    for (const e of db.prepare("SELECT * FROM events WHERE seq>? ORDER BY seq").all(from)) feed.publish(project, e);
    lead.publish(project, db);
    return "ticked";
  } finally { db.close(); }
}

async function cli(project, io, engineRunning) {
  io.out(await run(project, { running: engineRunning }));
  return 0;
}

module.exports = { run, cli, context };
```

- [ ] **Step 5: Wire it** in `engine/lib/engine/cli.js`: the `question` case passes
`tick: (project, io) => require("../questions/tick").cli(project, io, engineRunning)` in its `h` object.

- [ ] **Step 6: Run to see them pass**

Run: `(cd engine && node --test --test-reporter=tap --test-timeout=540000 test/questions_tick.test.js test/questions_cli.test.js test/desk_core.test.js)`
Expected: `# fail 0`. Run the named mutation; see it fail; put it back.

- [ ] **Step 7: Commit**

```bash
git add engine/lib/questions/tick.js engine/lib/engine/inbox.js engine/lib/engine/cli.js engine/test/questions_tick.test.js
git commit -m "feat(engine): engine question tick runs the question loop when no engine runs"
```

```json:metadata
{"files": ["engine/lib/questions/tick.js", "engine/lib/engine/inbox.js", "engine/lib/engine/cli.js", "engine/test/questions_tick.test.js"], "verifyCommand": "(cd engine && node --test --test-reporter=tap --test-timeout=540000 test/questions_tick.test.js test/questions_cli.test.js test/desk_core.test.js)", "acceptanceCriteria": ["desk off, engine running and no database print desk off / engine running / no questions, exit 0 and write nothing", "otherwise it prints ticked; the row's full card is a feed card line and the outbox has the needs_you op", "a q tap row is drained and answers its row; an ab:desk:c1:opt:0 row stays new", "a tapped lead row's answer reaches p.lead.jsonl as [Desk] answer: q<id>: <option> and earlier history is not replayed", "rebuild --check finds no difference after a tick"], "modelTier": "standard"}
```

---

### Task 8: Bridge: question taps, no card pings

**Goal:** The bridge sends `ab:desk:q…` taps to the engine inbox without the Start prompt, and no desk card mentions the user any more (the burst ping does).

**Files:**
- Modify: `tools/discord-bridge/lib/desk.js` (`QTAP_RE`, `render`)
- Modify: `tools/discord-bridge/bridge.js` (`onInteraction`, about lines 1027-1046)
- Test: `tools/discord-bridge/test/desk.test.js`, `tools/discord-bridge/test/bridge.test.js`

**Acceptance Criteria:**
- [ ] `deskLib.QTAP_RE.source === require('../../../engine/lib/desk').QTAP.source`.
- [ ] An allowlisted tap on `ab:desk:q3:opt:1` in the home channel becomes one `inbox-add --source button` row (as a c-card tap does) and never posts the `engine not running; start it?` prompt; a c-card tap with no engine still gets the prompt.
- [ ] A non-allowlisted q tap, or one outside the home channel, gets `Not authorized.` and writes no row.
- [ ] `render(card, user)` never mentions the user, for every card type (question included): `allowedMentions` is `{ parse: [] }` and the content is the card text.

**Verify:** `(cd tools/discord-bridge && node --test test/desk.test.js test/bridge.test.js)` → `# fail 0`

**Steps:**

- [ ] **Step 1: Write the failing tests.** In `test/desk.test.js`: `the bridge's q tap pattern is the engine's` (the source equality above); replace the ping tests at lines 384-423 (`a question card and a failed-lead card ping the user…`, `no other card pings…`, `a question card at the card limit keeps its ping…`) with `no card pings the user, a question card included` (render a question card, a failed-lead card and a reply with user `U1`: each content equals the card text, each `allowedMentions` is `{ parse: [] }`) and keep a card-limit check (content ≤ 2000, ends `…`). In `test/bridge.test.js`, next to the existing desk-tap tests: `a q tap is one inbox row and never asks to start the engine` (fake desk whose `add` resolves `{ running: false }`: one `add` call with `payload.custom_id === "ab:desk:q3:opt:1"`, no Start prompt sent) and `a q tap from outside the allowlist or the home channel is refused`. Follow the existing desk-tap tests' fake client and fake desk.

- [ ] **Step 2: Run to see them fail**

Run: `(cd tools/discord-bridge && node --test test/desk.test.js test/bridge.test.js)`
Expected: the new tests FAIL (`QTAP_RE` undefined; the q tap is not a desk tap; the question card still pings).

- [ ] **Step 3: Implement**

In `lib/desk.js`: add
`// A question-table row's option (S4 b): the engine's QTAP (engine/lib/desk/index.js), the same pattern`
`const QTAP_RE = /^ab:desk:q([0-9]{1,9}):opt:([0-9]{1,2})$/;`
export it; in `render` drop the `ping` (content is the cut text; `allowedMentions: { parse: [] }`; the `user` parameter stays for callers and is unused) and change its comment to say no card pings: a burst of new questions is pinged by an outbox post (engine/lib/desk/questions.js).
In `bridge.js` `onInteraction`: `const qTap = desk && !ops && deskLib.QTAP_RE.test(id);` and `const deskTap = desk && !ops && (deskLib.TAP_RE.test(id) || qTap);`; in the desk-tap branch call `await deskAdd({ … }, { prompt: !qTap });` with the comment `// a q tap needs no engine: the board's question tick drains it (engine question tick)`.

- [ ] **Step 4: Run to see them pass**

Run: `(cd tools/discord-bridge && node --test test/desk.test.js test/bridge.test.js)`
Expected: `# fail 0`.

- [ ] **Step 5: Commit**

```bash
git add tools/discord-bridge/lib/desk.js tools/discord-bridge/bridge.js tools/discord-bridge/test/desk.test.js tools/discord-bridge/test/bridge.test.js
git commit -m "feat(bridge): question taps reach the engine without a start prompt; cards no longer ping"
```

```json:metadata
{"files": ["tools/discord-bridge/lib/desk.js", "tools/discord-bridge/bridge.js", "tools/discord-bridge/test/desk.test.js", "tools/discord-bridge/test/bridge.test.js"], "verifyCommand": "(cd tools/discord-bridge && node --test test/desk.test.js test/bridge.test.js)", "acceptanceCriteria": ["deskLib.QTAP_RE.source equals the engine's QTAP.source", "an allowlisted home-channel q tap is one inbox-add button row and never posts the start prompt; a c-card tap with no engine still does", "a non-allowlisted or off-channel q tap gets Not authorized. and writes no row", "render never mentions the user for any card type"], "modelTier": "standard"}
```

---

### Task 9: Bridge: the pinned "Needs you" card

**Goal:** A `needs_you` outbox op makes one pinned message in the home channel and edits it after that; `{{c<n>}}` tokens become jump links to the cards' messages.

**Files:**
- Modify: `tools/discord-bridge/bridge.js` (a `needs_you` handler, the handlers map at line 559, a redraw after `deskCards`)
- Modify: `tools/discord-bridge/lib/desk.js` (`needsYouText`)
- Modify: `board/discord_feed.py:57-69` (the op whitelist) and `:150` (the cap keeps `needs_you`)
- Test: `tools/discord-bridge/test/desk.test.js`, `tools/discord-bridge/test/bridge.test.js`, `board/tests/test_discord_feed.py`

**Acceptance Criteria:**
- [ ] The first `needs_you` op sends one message (its text, its rows as buttons, `allowedMentions: { parse: [] }`) and pins it; `st.needs_you_msg` holds its id; the next op edits that message and sends nothing.
- [ ] When fetching the stored message fails with Discord code 10008 (deleted), the op sends a new message and pins it; a pin failure logs one `pin failed` line and the message stays.
- [ ] `needsYouText(text, msgs, guild, channel)` replaces ` {{c<n>}}` with ` <https://discord.com/channels/<guild>/<channel>/<message id>>` for a card id in `st.desk_msgs` (the newest message for that card), with `''` otherwise, and reports `unresolved: true` when any token had no message.
- [ ] An op drawn with an unresolved token is drawn again (edited) in the same tick after `deskCards` posted at least one card.
- [ ] `discord_feed.outbox_write(d, {"op": "needs_you", "text": "x", "rows": []})` is accepted; an extra key is rejected; the 200-file cap never deletes a `needs_you` op.

**Verify:** `(cd tools/discord-bridge && node --test test/desk.test.js test/bridge.test.js) && python3 -m unittest discover -s board/tests -p 'test_discord_feed.py'` → `# fail 0` and `OK`

**Steps:**

- [ ] **Step 1: Write the failing tests**: `needsYouText` unit tests in `test/desk.test.js` (a known card, an unknown card, no guild); in `test/bridge.test.js`: `a needs_you op makes and pins one message, then edits it`, `a deleted pinned message is made again` (the fake fetch rejects with `{ code: 10008 }`), `an unresolved link is drawn again after the card posts` (an op naming `{{c5}}`, then a feed card line for `c5` in the same tick: the pinned message is edited and its content holds the jump link); in `board/tests/test_discord_feed.py`: `test_needs_you_op_is_accepted` and `test_cap_keeps_needs_you`, next to the existing `_check` and cap tests.

- [ ] **Step 2: Run to see them fail**

Run: `(cd tools/discord-bridge && node --test test/desk.test.js test/bridge.test.js)` and `python3 -m unittest discover -s board/tests -p 'test_discord_feed.py'`
Expected: the new tests FAIL (`invalid op: needs_you`; `unknown op 'needs_you'`).

- [ ] **Step 3: Implement**

`lib/desk.js`:

```js
// The pinned "Needs you" text (S4 b): each ` {{c<n>}}` the engine wrote becomes a jump link to that card's newest message
// (st.desk_msgs maps message id -> card id), or nothing while the card has none. unresolved: a token had no message yet.
function needsYouText(text, msgs, guild, channel) {
  const byCard = {};
  for (const [mid, cid] of Object.entries(msgs || {})) byCard[cid] = mid; // insertion order: the newest message wins
  let unresolved = false;
  const content = String(text ?? '').replace(/ ?\{\{(c[0-9]{1,9})\}\}/g, (_, cid) => {
    const mid = byCard[cid];
    if (!mid || !guild || !channel) { unresolved = true; return ''; }
    return ` <https://discord.com/channels/${guild}/${channel}/${mid}>`;
  });
  return { content: content.slice(0, 2000), unresolved };
}
```

`bridge.js` (next to `doCard`):

```js
  // The pinned "Needs you" card (S4 b): one message in the home channel, sent and pinned once, then edited in place; a
  // deleted one is sent again. An op whose links could not all be resolved is kept in st.needs_you and drawn again after
  // the desk cards of a tick are posted.
  async function drawNeedsYou(op) {
    const ch = await home();
    const { content, unresolved } = deskLib.needsYouText(op.text, st.desk_msgs, st.guild_id, cfg().channel);
    const payload = { content, allowedMentions: { parse: [] }, components: toRows(Array.isArray(op.rows) ? op.rows : []) };
    let msg = null;
    if (st.needs_you_msg) {
      try { msg = await ch.messages.fetch(st.needs_you_msg); await msg.edit(payload); } catch (e) {
        if (e?.code !== UNKNOWN_MESSAGE) throw e;
        msg = null;
      }
    }
    if (!msg) {
      msg = await sendOwn(ch, payload);
      st.needs_you_msg = String(msg.id);
      try { await msg.pin(); } catch (e) { pinFailed(e); }
    }
    st.needs_you = unresolved ? { text: op.text, rows: op.rows || [] } : null;
    save();
  }
  async function opNeedsYou(op) { await drawNeedsYou(op); }
```

add `needs_you: opNeedsYou` to `handlers`; make `deskCards` return how many cards it posted or edited; in `tick` after `await deskCards()`:
`if (posted > 0 && st.needs_you) { try { await withRetry(() => drawNeedsYou(st.needs_you)); } catch (e) { say(\`needs you redraw failed: ${snip(e?.message)}\`); } }`.
`board/discord_feed.py`: add `"needs_you": ({"op", "text"}, {"rows"}),` to `shapes` in `_check`, and `"needs_you"` to the tuple of ops the cap never deletes (line 150).

- [ ] **Step 4: Run to see them pass**

Run: `(cd tools/discord-bridge && node --test test/desk.test.js test/bridge.test.js) && python3 -m unittest discover -s board/tests -p 'test_discord_feed.py'`
Expected: `# fail 0`, `OK`.

- [ ] **Step 5: Commit**

```bash
git add tools/discord-bridge/bridge.js tools/discord-bridge/lib/desk.js tools/discord-bridge/test/desk.test.js tools/discord-bridge/test/bridge.test.js board/discord_feed.py board/tests/test_discord_feed.py
git commit -m "feat(bridge): the pinned Needs you card"
```

```json:metadata
{"files": ["tools/discord-bridge/bridge.js", "tools/discord-bridge/lib/desk.js", "board/discord_feed.py", "tools/discord-bridge/test/desk.test.js", "tools/discord-bridge/test/bridge.test.js", "board/tests/test_discord_feed.py"], "verifyCommand": "(cd tools/discord-bridge && node --test test/desk.test.js test/bridge.test.js) && python3 -m unittest discover -s board/tests -p 'test_discord_feed.py'", "acceptanceCriteria": ["the first needs_you op sends and pins one message, st.needs_you_msg holds it, the next op edits it", "a deleted (10008) pinned message is sent and pinned again; a pin failure logs pin failed", "needsYouText turns {{c<n>}} into a jump link for a known card, '' otherwise, and reports unresolved", "an op with an unresolved token is redrawn after deskCards posted a card in the same tick", "discord_feed accepts the needs_you op, rejects extra keys, and the cap never deletes it"], "modelTier": "standard"}
```

---

### Task 10: The board's side: `board/questions.py` and the feed-tick wiring

**Goal:** `board/questions.py` wraps `tmux-ctl engine question …` for the board's writers and, each feed tick for a desk-on project with an engine database, runs `engine question tick` and applies the answered `permission`, `merge` and `scout` rows through each owner's `apply_answer`, then marks the row applied or withdrawn.

**Files:**
- Create: `board/questions.py`
- Modify: `board/server.py` (`feed_tick`, after the controls step, about line 706)
- Test: `board/tests/test_questions.py`, `board/tests/test_discord_wiring.py`

**Acceptance Criteria:**
- [ ] `open_q(run, project, source, subject, key, question, options, spec="", evidence="", ref=None)` runs `<bin>/tmux-ctl engine question open <question> --source … --subject … --key … --option … [--spec …] [--evidence …] [--ref <json>] --project <project>` and returns the `q<n>`; `withdraw(run, project, reason, qid=None, key=None)`, `answered(run, project)` (a list of dicts), `applied(run, project, qid, result)` run the matching verbs.
- [ ] `tick(project, run, add_line, now)` does nothing (runs no command) when `<engine dir>/<project>.sqlite` does not exist; otherwise it runs `engine question tick`, then for each answered row calls `apply_answer(project, row, run, add_line, now)` of `discord_dialogs` (permission), `discord_merge` (merge) or `scout_post` (scout), looked up with `getattr` so a module without one is skipped; `("applied", text)` → `applied`; `("withdrawn", reason)` → `withdraw`; an exception → `withdraw` with `failed: <ExceptionName>`.
- [ ] A failed `engine question tick` is logged to stderr and the answers are still applied.
- [ ] `server.feed_tick` calls `questions.tick(p, …, discord_line, <time>)` for a desk-on project with a channel, not for a desk-off one, and a raising `questions.tick` is logged and does not stop the next project.

**Verify:** `python3 -m unittest discover -s board/tests -p 'test_questions.py' && python3 -m unittest discover -s board/tests -p 'test_discord_wiring.py'` → `OK`

**Steps:**

- [ ] **Step 1: Write the failing tests** in `board/tests/test_questions.py` (a fake `run` that records argv and returns canned stdout per verb; `TC_ENGINE_DIR` set to a temp dir in `setUp`, with or without a `p.sqlite` file; `mock.patch.object` on `discord_dialogs.apply_answer` and friends): `test_open_q_argv_and_id`, `test_tick_without_database_runs_nothing`, `test_tick_applies_and_withdraws_by_verdict`, `test_tick_withdraws_on_exception`, `test_tick_skips_a_source_with_no_applier`, `test_tick_applies_after_a_failed_tick_command`. In `board/tests/test_discord_wiring.py`: `test_feed_tick_runs_questions_for_a_desk_on_project` and `test_questions_failure_is_logged_and_the_next_project_runs` (patch `server.questions.tick` and `server.tc_env.desk_on`, as the file's other tests patch `discord_feed.tick`).

- [ ] **Step 2: Run to see them fail**

Run: `python3 -m unittest discover -s board/tests -p 'test_questions.py'`
Expected: FAIL, `ModuleNotFoundError: No module named 'questions'`.

- [ ] **Step 3: Write `board/questions.py`**

```python
"""questions: the board's side of the one question table (S4 b spec). open_q/withdraw/answered/applied run
`tmux-ctl engine question …` for the board's writers (discord_dialogs, discord_merge, scout_post). tick() runs the
question loop once when no engine runs (`engine question tick` decides) and applies the answers the board owns: each
owner module's apply_answer(project, row, run, add_line, now) -> ("applied", text) | ("withdrawn", reason).
`run(argv) -> stdout` raises on a non-zero exit (server.run_script). Test: tests/test_questions.py."""
import json
import subprocess
import sys
from pathlib import Path

from engine_lines import engine_dir

BIN = Path(__file__).resolve().parent.parent / "bin"
OWNERS = {"permission": "discord_dialogs", "merge": "discord_merge", "scout": "scout_post"}


def default_run(argv):
    r = subprocess.run(argv, capture_output=True, text=True, timeout=30)
    if r.returncode != 0:
        raise RuntimeError((r.stderr or r.stdout or f"exit {r.returncode}").strip())
    return r.stdout


def _q(run, project, *args):
    return run([str(BIN / "tmux-ctl"), "engine", "question", *args, "--project", project])


def open_q(run, project, source, subject, key, question, options, spec="", evidence="", ref=None):
    args = ["open", question, "--source", source, "--subject", subject, "--key", key]
    for o in options:
        args += ["--option", o]
    if spec:
        args += ["--spec", spec]
    if evidence:
        args += ["--evidence", evidence]
    if ref is not None:
        args += ["--ref", json.dumps(ref)]
    return _q(run, project, *args).split()[0]


def withdraw(run, project, reason, qid=None, key=None):
    return _q(run, project, "withdraw", *([qid] if qid else ["--key", key]), "--reason", reason).strip()


def answered(run, project):
    return [json.loads(line) for line in _q(run, project, "answered").splitlines() if line.strip()]


def applied(run, project, qid, result):
    return _q(run, project, "applied", qid, "--result", result).strip()


def _applier(source):
    mod = OWNERS.get(source)
    if not mod:
        return None
    return getattr(__import__(mod), "apply_answer", None)


def tick(project, run, add_line, now):
    """One pass: the question loop (when no engine runs) and the board's answers. Returns how many answers it settled."""
    if not (engine_dir() / f"{project}.sqlite").exists():
        return 0   # no question was ever asked here: a writer creates the database
    try:
        _q(run, project, "tick")
    except Exception as e:  # noqa: BLE001 -- the answers below are still applied
        print(f"questions: tick failed ({project}): {type(e).__name__}: {e}", file=sys.stderr, flush=True)
    n = 0
    for row in answered(run, project):
        fn = _applier(row.get("source"))
        if fn is None:
            continue
        try:
            verdict, text = fn(project, row, run, add_line, now)
        except Exception as e:  # noqa: BLE001 -- one failed answer is withdrawn with its reason, never retried
            verdict, text = "withdrawn", f"failed: {type(e).__name__}"
        if verdict == "applied":
            applied(run, project, row["id"], text)
        else:
            withdraw(run, project, text, qid=row["id"])
        n += 1
    return n
```

- [ ] **Step 4: Wire it** in `board/server.py`: add `questions` to the board-module import on line 35 and, in `feed_tick`'s per-project loop right after the `discord_controls.step` try block:

```python
        try:
            if tc_env.desk_on(p):
                questions.tick(p, lambda argv: run_script(argv, timeout=30), discord_line, time.time())
        except Exception as e:   # noqa: BLE001 -- the question loop never breaks the other steps
            print(f"tmux-dash: questions failed ({p}): {type(e).__name__}: {e}", file=sys.stderr, flush=True)
```

- [ ] **Step 5: Run to see them pass**

Run: `python3 -m unittest discover -s board/tests -p 'test_questions.py' && python3 -m unittest discover -s board/tests -p 'test_discord_wiring.py'`
Expected: `OK`.

- [ ] **Step 6: Commit**

```bash
git add board/questions.py board/server.py board/tests/test_questions.py board/tests/test_discord_wiring.py
git commit -m "feat(board): the question table's board side: writers' CLI wrapper and the answer loop"
```

```json:metadata
{"files": ["board/questions.py", "board/server.py", "board/tests/test_questions.py", "board/tests/test_discord_wiring.py"], "verifyCommand": "python3 -m unittest discover -s board/tests -p 'test_questions.py' && python3 -m unittest discover -s board/tests -p 'test_discord_wiring.py'", "acceptanceCriteria": ["open_q runs tmux-ctl engine question open with the given flags and returns q<n>; withdraw, answered, applied run their verbs", "tick runs no command without <engine dir>/<project>.sqlite; otherwise it runs engine question tick and applies each answered row through its owner's apply_answer, marking applied or withdrawn, and withdraws with failed: <Exception> on a raise", "a failed tick command is logged and answers are still applied", "feed_tick calls questions.tick for a desk-on channel project only, and a raising tick is logged without stopping the next project"], "modelTier": "standard"}
```

---

### Task 11: Permission prompts become question rows

**Goal:** A `permission` dialog with an exact `Yes` and `No` option, in a desk-on project with a channel, becomes a `permission` row (options `allow|deny`) instead of a `dialog` op; the board presses its answer with `tmux-ctl dialog <pane> press --option <n> --expect <lines>`, and the row is withdrawn when the prompt leaves the screen first.

**Files:**
- Modify: `board/discord_dialogs.py` (`_post`, `_scan`, `_sweep`, `_deny`, new `apply_answer`)
- Test: `board/tests/test_discord_dialogs.py`

**Acceptance Criteria:**
- [ ] For such a dialog `_post` runs `questions.open_q(run, project, "permission", "<project> · <window>", <dialog key>, <question or "<window> asks for permission">, ["allow", "deny"], evidence=<the dialog lines joined, cut at 1500>)`, writes no `dialog` op, and records the dialog with its `qid`; a dialog of any other kind, a project with the desk off, or a failed `open_q` (logged) posts the `dialog` op as today.
- [ ] `apply_answer(project, row, run, add_line, now)` presses option `n` of the one-time `Yes` (answer `allow`) or of `No` (answer `deny`, label exactly `No`, case-insensitive) with `--expect` the recorded lines, drops the record, and returns `("applied", "pressed Yes")` / `("applied", "pressed No")`; never an option labelled `Yes, and don't ask again…`.
- [ ] A press refused because the screen changed returns `("withdrawn", "the prompt changed")`; another failure `("withdrawn", "not pressed: <first line>")`; no record (or a record with another qid) returns `("withdrawn", "the prompt is no longer on screen")`.
- [ ] When the sweep finds a recorded question dialog gone from its pane it withdraws the row with `answered at the terminal` (no `edit` op); a stale-deny press withdraws it with `denied: <name> is gone`.

**Verify:** `python3 -m unittest discover -s board/tests -p 'test_discord_dialogs.py'` → `OK`

**Steps:**

- [ ] **Step 1: Write the failing tests** in `board/tests/test_discord_dialogs.py`, reusing its `PERM` show dict and pane helpers, with `tc_env.desk_on` patched to True and `questions.open_q`/`questions.withdraw` patched: `test_permission_dialog_opens_a_question_not_a_dialog_op`, `test_other_kinds_and_desk_off_post_the_dialog_op`, `test_open_q_failure_falls_back_to_the_dialog_op`, `test_apply_answer_presses_the_one_time_yes` (a show with `1. Yes`, `2. Yes, and don't ask again…`, `3. No`: argv has `--option 1`), `test_apply_answer_deny_presses_no`, `test_a_changed_prompt_withdraws_the_row` (run raises `RuntimeError("dialog: the dialog in %12 changed")`), `test_sweep_withdraws_a_question_dialog_answered_at_the_terminal`, `test_stale_deny_withdraws_the_question`.

- [ ] **Step 2: Run to see them fail**

Run: `python3 -m unittest discover -s board/tests -p 'test_discord_dialogs.py'`
Expected: the new tests FAIL (a `dialog` op is written; `apply_answer` is missing).

- [ ] **Step 3: Implement** in `board/discord_dialogs.py`:
- `_post(…, run=None)`: before the `dialog` op, when `show["kind"] == "permission"`, `run` is given, `tc_env.desk_on(project)`, `d == tc_env.discord_dir(project)`, and the buttonable options include a label exactly `Yes` and one exactly `No` (case-insensitive, stripped): `qid = questions.open_q(…)` (inside `try`; on an exception `_warn("question open failed …", e)` and fall through to the dialog op); on success record `dialogs[key] = {…the usual fields…, "qid": qid}` and return. `_scan` passes `run=run` in its `found` loop.
- a helper `_close(rec, key, text, run)`: when `rec.get("qid")` and `run` → `questions.withdraw(run, rec["project"], text, qid=rec["qid"])`, else the existing `edit` op; `_sweep` (text `ANSWERED`) and `_deny` (text `denied: <name> is gone`) call it instead of writing the `edit` op themselves (`_sweep` needs `run`, which `_scan` already passes).
- `apply_answer(project, row, run, add_line, now)` as the acceptance criteria say, under `_locked_state()`, finding the record by `row["key"]` and checking `rec.get("qid") == row["id"]`; the press argv is `[str(BIN / "tmux-ctl"), "dialog", rec["pane"], "press", "--option", str(n), "--expect", "\n".join(rec["show"]["lines"])]` (the same exact-match re-check `tmux-ctl approve` uses; a prompt whose lines differ is refused); a refusal starts with one of `_CHANGED`.
- `import questions` at the top (questions.py imports nothing of this module).

- [ ] **Step 4: Run to see them pass**

Run: `python3 -m unittest discover -s board/tests -p 'test_discord_dialogs.py'`
Expected: `OK`.

- [ ] **Step 5: Commit**

```bash
git add board/discord_dialogs.py board/tests/test_discord_dialogs.py
git commit -m "feat(board): permission prompts become question rows, pressed by the board"
```

```json:metadata
{"files": ["board/discord_dialogs.py", "board/tests/test_discord_dialogs.py"], "verifyCommand": "python3 -m unittest discover -s board/tests -p 'test_discord_dialogs.py'", "acceptanceCriteria": ["a desk-on permission dialog with exact Yes and No opens a permission question (allow|deny, the dialog lines as evidence) and writes no dialog op; other kinds, desk off or a failed open post the dialog op", "apply_answer presses the one-time Yes or No by its number with --expect the recorded lines and returns applied pressed Yes/No; never a Yes, and don't ask again row", "a changed prompt returns withdrawn the prompt changed; another failure withdrawn not pressed: <line>; no record withdrawn the prompt is no longer on screen", "the sweep withdraws a gone question dialog with answered at the terminal; a stale deny withdraws it with denied: <name> is gone"], "modelTier": "standard"}
```

---

### Task 12: Merge requests become question rows

**Goal:** `discord merge-request` for a desk-on project stores its evidence and opens a `merge` row (options `merge|keep`) instead of appending the `merge_approval` feed event; the board applies the answer with the existing tip re-check.

**Files:**
- Modify: `board/discord_merge.py` (`request`, `main`, new `apply_answer`)
- Test: `board/tests/test_discord_merge.py`

**Acceptance Criteria:**
- [ ] With the desk on, `request(…)` writes the evidence file (ops configured or not), runs `questions.open_q(run, project, "merge", <spec>, <src_key>, "merge <branch> into <target>?", ["merge", "keep"], evidence=<post text cut at 1500>, ref={"task", "sha", "branch"})`, appends no `merge_approval` event, and returns the question id under `"question"`; with the desk off it behaves exactly as before.
- [ ] `apply_answer` for `merge` calls `on_merge(project, row["key"], {}, add_line, now)`: `merged` → `("applied", <its text>)`, otherwise `("withdrawn", <its text>)` (a moved tip re-requests, which opens a new row under the new key).
- [ ] `apply_answer` for `keep` sends the lead `[Discord] keep branch for <spec>` through `add_line` and returns `("applied", "kept: <branch>")`.
- [ ] `main` prints `merge-request: asked <qN> for <spec>` when a question was opened.

**Verify:** `python3 -m unittest discover -s board/tests -p 'test_discord_merge.py'` → `OK`

**Steps:**

- [ ] **Step 1: Write the failing tests** in `board/tests/test_discord_merge.py` next to the existing `request` tests (same temp repo fixture; patch `tc_env.desk_on` and `questions.open_q`): `test_desk_on_request_opens_a_question_and_no_feed_event`, `test_desk_off_request_is_unchanged`, `test_apply_merge_on_same_tip_is_applied`, `test_apply_merge_on_moved_tip_is_withdrawn_and_reasked`, `test_apply_keep_tells_the_lead`.

- [ ] **Step 2: Run to see them fail**

Run: `python3 -m unittest discover -s board/tests -p 'test_discord_merge.py'`
Expected: the new tests FAIL.

- [ ] **Step 3: Implement**: `request(…, run=None)` (default `questions.default_run`): compute `src_key = discord_feed.merge_key(refs)` before the event; when `tc_env.desk_on(project)`, always write the evidence file, call `open_q`, skip `append_event`, return `{…, "question": qid}`; else today's path. `on_merge`'s re-request passes no `run` (the default). `apply_answer(project, row, run, add_line, now)` as the acceptance criteria say, with `spec = row.get("subject") or row["key"]` and the branch from `row["ref"]["branch"]`. Update the module docstring: a desk-on request is a question row, not a feed event.

- [ ] **Step 4: Run to see them pass**

Run: `python3 -m unittest discover -s board/tests -p 'test_discord_merge.py'`
Expected: `OK`.

- [ ] **Step 5: Commit**

```bash
git add board/discord_merge.py board/tests/test_discord_merge.py
git commit -m "feat(board): merge requests become question rows"
```

```json:metadata
{"files": ["board/discord_merge.py", "board/tests/test_discord_merge.py"], "verifyCommand": "python3 -m unittest discover -s board/tests -p 'test_discord_merge.py'", "acceptanceCriteria": ["a desk-on request stores evidence, opens a merge question (merge|keep, key src_key, ref task/sha/branch), appends no merge_approval event and returns the question id; desk off is unchanged", "apply_answer merge calls on_merge: merged -> applied, else withdrawn with its text", "apply_answer keep sends [Discord] keep branch for <spec> and returns applied kept: <branch>", "main prints merge-request: asked <qN> for <spec>"], "modelTier": "standard"}
```

---

### Task 13: Scout approvals become question rows

**Goal:** Each newly pending drafted spec in a scout digest opens a `scout` row (options `approve|reject|revise`); the board applies its answer through `scout_post.click`; a draft decided on the digest, from the CLI or by expiry withdraws its row.

**Files:**
- Modify: `board/scout_post.py` (`publish`, `click`, new `apply_answer`)
- Modify: `board/scout_decisions.py` (`expire`)
- Test: `board/tests/test_scout_post.py`, `board/tests/test_scout_decisions.py`

**Acceptance Criteria:**
- [ ] With the desk on for the scout project, `publish` opens one `scout` row per draft it stores as pending (key `scout:<draft id>`, subject `scout <week>`, question `approve the drafted spec "<title>"?`, evidence `<why>\n<url>`, ref `{"draft": <id>}`), none for a draft it kept (already decided); an `open_q` failure is logged and the post still goes out.
- [ ] `apply_answer` runs `click(<answered_by>, "ab:scout:<answer>:<PROJECT>:<draft>", now, add_line=…, from_question=True)`: `approved`, `rejected` or `revise` → `("applied", <result>)`; `already …`, `unknown` or `error: …` → `("withdrawn", <result>)`.
- [ ] A digest click or `tmux-ctl scout approve|reject|revise` that decides a pending draft withdraws `scout:<id>` with `decided on the digest: <status>` (not when `from_question=True`); `expire` withdraws each draft it expires with `expired`.
- [ ] The digest post, its buttons and the Reject/Revise reply flow are unchanged.

**Verify:** `python3 -m unittest discover -s board/tests -p 'test_scout_post.py' && python3 -m unittest discover -s board/tests -p 'test_scout_decisions.py'` → `OK`

**Steps:**

- [ ] **Step 1: Write the failing tests** next to the existing publish/click/expire tests (patch `tc_env.desk_on`, `questions.open_q`, `questions.withdraw`): `test_publish_opens_a_question_per_new_pending_draft`, `test_publish_open_failure_still_posts`, `test_apply_answer_approves_through_click`, `test_apply_answer_already_decided_is_withdrawn`, `test_digest_click_withdraws_the_question`, `test_click_from_question_does_not_withdraw`, `test_expire_withdraws_expired_drafts`.

- [ ] **Step 2: Run to see them fail**

Run: `python3 -m unittest discover -s board/tests -p 'test_scout_post.py'`
Expected: the new tests FAIL.

- [ ] **Step 3: Implement**: in `publish`, after the outbox write and the state writes, for each draft record stored as pending in this call (not `kept`), when `tc_env.desk_on(PROJECT)`, call `questions.open_q(questions.default_run, PROJECT, "scout", f"scout {week}", f"scout:{rec['id']}", …)` in a `try` that logs a failure to stderr; `click(…, from_question=False)`: after a draft decision went through and `not from_question` and the desk is on, `questions.withdraw(questions.default_run, PROJECT, f"decided on the digest: {done}", key=f"scout:{ident}")` (in a `try`, logged); `apply_answer` as the criteria say; in `scout_decisions.expire`, after the state writes, withdraw each expired id with `expired` the same way.

- [ ] **Step 4: Run to see them pass**

Run: `python3 -m unittest discover -s board/tests -p 'test_scout_post.py' && python3 -m unittest discover -s board/tests -p 'test_scout_decisions.py'`
Expected: `OK`.

- [ ] **Step 5: Commit**

```bash
git add board/scout_post.py board/scout_decisions.py board/tests/test_scout_post.py board/tests/test_scout_decisions.py
git commit -m "feat(board): scout approvals become question rows"
```

```json:metadata
{"files": ["board/scout_post.py", "board/scout_decisions.py", "board/tests/test_scout_post.py", "board/tests/test_scout_decisions.py"], "verifyCommand": "python3 -m unittest discover -s board/tests -p 'test_scout_post.py' && python3 -m unittest discover -s board/tests -p 'test_scout_decisions.py'", "acceptanceCriteria": ["with the desk on, publish opens one scout question per newly pending draft (key scout:<id>, approve|reject|revise), none for kept drafts; an open failure is logged and the post still goes out", "apply_answer runs click with from_question=True: approved/rejected/revise -> applied, already/unknown/error -> withdrawn", "a digest or CLI decision withdraws scout:<id> with decided on the digest: <status> (not from_question); expire withdraws with expired", "the digest post, buttons and reply flow are unchanged"], "modelTier": "standard"}
```

---

### Task 14: End-to-end on a copy of the real engine database

**Goal:** `tools/tests/questions-real-db.zsh` runs `engine question tick` and `engine rebuild --check` on a copy of the live `agent-board` engine database (months of real waits and events), never on the live file, and checks the table, the linked waits and the pinned op.

**Files:**
- Create: `tools/tests/questions-real-db.zsh`

**Acceptance Criteria:**
- [ ] With no live database at `~/.local/state/agent-board/engine/agent-board.sqlite` it prints `SKIP: no live engine database …` and exits 0.
- [ ] Otherwise it copies the `.sqlite` and `-wal` files (with `cp`, never opening the live ones) into a scratch `TC_ENGINE_DIR`, sets a scratch `TC_STATE` with a `bridge.json` home channel, and: the tick prints `ticked`; `rebuild --check`'s last line after the tick equals its last line before (no new difference); every open wait of the copy has one linked open row (`question list` rows with a `wait`, counted against `SELECT COUNT(*) FROM waits WHERE answered_at IS NULL` read with node from the copy); the scratch outbox holds a `needs_you` op. It prints `PASS: <n> open waits linked, <m> outbox files` and exits 0, or `FAIL: <what>` and exits 1.
- [ ] The scratch dir is removed on exit (a `trap`); the script is not picked up by `tools/tests/run-all.zsh` or `all.zsh` (its name has no `test_` prefix).

**Verify:** `zsh tools/tests/questions-real-db.zsh; echo rc=$?` → a `PASS:` or `SKIP:` line and `rc=0`

**Steps:**

- [ ] **Step 1: Write the script** with `#!/usr/bin/env zsh`, `emulate -L zsh`, the root as `${0:A:h:h:h}`, the engine called as `node "$root/engine/bin/engine.js" … --project agent-board`, the scratch dir from `mktemp -d` with `trap 'rm -rf "$scratch"' EXIT`, and the open-wait count read with `node -e` opening `$TC_ENGINE_DIR/agent-board.sqlite` through `node:sqlite` (`DatabaseSync`) after the tick. Quote every `=`-leading word (zsh). Name no variable `path`.
- [ ] **Step 2: Run it once against the real state** (`zsh tools/tests/questions-real-db.zsh; echo rc=$?`) and paste its output into your report; if it FAILs, find why (systematic-debugging) before changing anything.
- [ ] **Step 3: Commit**

```bash
git add tools/tests/questions-real-db.zsh
git commit -m "test(engine): S4 b end-to-end on a copy of the real engine database"
```

```json:metadata
{"files": ["tools/tests/questions-real-db.zsh"], "verifyCommand": "zsh tools/tests/questions-real-db.zsh; echo rc=$?", "acceptanceCriteria": ["no live database: prints SKIP and exits 0", "on a cp copy (never the live file): tick prints ticked, rebuild --check's last line is unchanged by the tick, every open wait has one linked open row, the scratch outbox has a needs_you op; prints PASS or FAIL and exits 0 or 1", "the scratch dir is removed by a trap and the script is not in run-all.zsh or all.zsh"], "modelTier": "standard"}
```

---

## Post-merge, lead-side (not in .tasks.json)

1. **The `remote-discord` skill** (`claude/plugin/skills/remote-discord/**`, protected): replace "ask as a numbered text list" for a decision with fixed options by `tmux-ctl engine ask "<question>" --option <a> --option <b> [--recommend <a> --why "<reason>"]`, and say the answer arrives as `[Desk] answer: q<n>: <option>`; open-ended questions stay ordinary messages. The lead edits it on main.
2. **Restart the bridge and the board** for every desk-on project so the new bridge code (q taps, `needs_you`, no card pings) and the board's question tick run: `tmux-ctl discord bridge restart --project <p>` (or the keeper's equivalent) and the board server restart.
3. **Real-state check on main:** `zsh tools/tests/questions-real-db.zsh; echo rc=$?` (expect `PASS:`).
4. **Live check from the phone:** in the agent-board lead, `tmux-ctl engine ask "S4 b live check: is this on the pinned card?" --option yes --option no`; within one board tick the home channel shows the full card, the pinned "Needs you (1)" card and, about 20 s later, one ping; tap `yes` on the pinned card; the lead's window gets `[Desk] answer: q<n>: yes`; the pinned card turns to "Nothing needs you"; a second tap on the full card replies `answered yes at <HH:MM>Z by <you>`.
5. **S4 d follow-ups** to note: delete the `dialog` op path for permission prompts once the question path has run a week; drop `#approvals` merge handling (`discord_ops` `merge|keep` clicks) and the bridge `prompt` op.
