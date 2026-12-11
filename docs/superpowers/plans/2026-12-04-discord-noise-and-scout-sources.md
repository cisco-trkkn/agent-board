# Scout source list, discovery proposals Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `/sources` lists and removes scout sources from Discord, and discovery's filed ideas become improve-loop proposals.

**Architecture:** Two independent changes. (1) A new `board/scout_list.py` renders the followed sources in pages with Remove / Prev / Next buttons and handles their clicks; the bridge registers `/sources` on the agent-board bot and hands the board a `sources` event, exactly as `/source` does. (2) `board/discover_post.py` records the idea line on the item it files, and `board/improve_adapters.discovery` drafts a proposal from it.

**Tech Stack:** Python 3 stdlib (`unittest`), Node `node:test` (discord-bridge), discord.js 14 (unchanged).

**Spec:** `docs/superpowers/specs/2026-12-04-discord-noise-and-scout-sources-design.md`

```json:manifest
{"spec": "docs/superpowers/specs/2026-12-04-discord-noise-and-scout-sources-design.md", "base": "f5574e1c3b7998ede9abbf83aadfdde78ba854b2",
 "depends_on": [],
 "writes": [
  {"path": "board/discover_post.py", "mode": "modify"}, {"path": "board/improve_adapters.py", "mode": "modify"},
  {"path": "board/tests/test_discover_filed.py", "mode": "create"},
  {"path": "board/scout_list.py", "mode": "create"}, {"path": "board/scout_sources.py", "mode": "modify"},
  {"path": "board/discord_controls.py", "mode": "modify"}, {"path": "board/tests/test_scout_list.py", "mode": "create"},
  {"path": "tools/discord-bridge/lib/commands.js", "mode": "modify"}, {"path": "tools/discord-bridge/test/commands.test.js", "mode": "modify"},
  {"path": "tools/discord-bridge/test/sources.test.js", "mode": "create"}],
 "reads": ["board/findings.py", "board/ideas.py", "board/improve_store.py", "board/discord_feed.py", "tools/discord-bridge/bridge.js",
  "tools/discord-bridge/test/fake-client.js", "board/tests/test_improve_adapters.py",
  "board/tests/test_discord_controls.py", "board/tests/test_scout_sources.py", "board/tests/improve_fixtures.py"],
 "produces": ["scout_list.render", "scout_list.list_event", "scout_list.click", "scout_list.is_list_click",
  "sources event", "ab:scout:src-pg", "ab:scout:src-rm"],
 "consumes": ["scout_sources.remove_source", "discord_feed.outbox_write", "ctx.notePrompt"],
 "tests": ["board/tests/test_discover_filed.py", "board/tests/test_scout_list.py",
  "tools/discord-bridge/test/sources.test.js", "tools/discord-bridge/test/commands.test.js"]}
```

## Global Constraints

- `/sources` is served by the agent-board project bot only (the bot that serves `/source`), in any channel it serves; registration goes through the same `commands.payload` skip rule as `/source`.
- Rows read `name · kind · url · added` (url cut to 120 characters, `added` to its date). Pages of 5 sources: one row of up to 5 Remove buttons (style 4), then one row with Prev / Next when there is more than one page. Button ids: `ab:scout:src-pg:<page>` and `ab:scout:src-rm:<page>:<name>` (page is 0-based; a name matches `scout_sources.NAME_RE`, so every id stays under Discord's 100 characters).
- Remove asks no second confirm; the edited message shows the removed row in place as `<n>. <name> · removed · re-add: /source <url>`, with no button.
- Only allowlisted users (the agent-board bot's `access.json` `allowFrom`) can list or remove: the bridge answers a stranger's click or command `Not authorized.` and writes no event for it; the board also checks `allowFrom` on every event (audit result `rejected`).
- Discovery: a File click records on the item `{"project", "at", "idea"}` (`idea` is the line `ideas.add` returned). The adapter's proposal target is `idea:<project>:<kid>` (one per item, whatever night's post holds it). Items with `path`/`spec_path` keep today's handling.
- Discovery (lead, 2026-12-04): the adapter drafts a proposal only while the filed idea is still open in the project's ideas file (`${TC_IDEAS_DIR:-~/.local/state/agent-board/ideas}/<project>.md`): an open idea (`- [ ]`) with the same stamp and text, a ` · gl#N` token ignored. A dropped (`- [-]`), taken-up (`- [x]`), reworded or missing idea makes no proposal.
- Python tests use temp `TC_STATE`, `TC_SCOUT_DIR`, `TC_IDEAS_DIR`, `TC_ENGINE_DIR` dirs; nothing writes to `~/.local/state`. The real-state checks in Tasks 1 and 2 only read.
- A fresh worktree needs `cd tools/discord-bridge && npm ci` before `npm test`.
- Commits: conventional with scope (`feat(scout): …`, `feat(bridge): …`, `feat(improve): …`), ending with the attribution trailer your harness specifies. Stage only the task's files (`git add <paths>`).

**User decisions (already made):**
- The idle-post work (spec goal 1) is out of this plan: S1 of the refactor program deletes the code it would change (user, 2026-12-04).
- Approaches chosen in the spec: `/sources` slash command with per-row buttons (A); the adapter reads filed ideas (A).
- Lead, 2026-12-04: keep the fallback for discovery items filed before this change, and skip any filed item whose idea line is no longer open in the project's ideas file.

**Planner assumptions (made without the lead; each is reversible):**
- Discovery items filed before this change carry no item record. The adapter falls back to the post state's own `filed[<key>].idea_line` for an item whose decision is `filed` (kept by the lead, 2026-12-04), subject to the same still-open filter. On 2026-12-04 all 6 items the user filed are dropped (`- [-]`) in the ideas file, so none becomes a proposal today.
- The `/sources` paging and Remove logic lives on the board side (Python), like `/source`'s detect and add; the bridge tests cover registration, the `sources` event, the click events from an allowlisted and a non-allowlisted user, and the edit op landing on the `/sources` reply. Paging itself is tested in `board/tests/test_scout_list.py`.

## Review Focus

1. A non-allowlisted member pressing Remove or running `/sources`: nothing removed, no list posted (Task 2: `test_a_stranger_removes_nothing_and_lists_nothing`; Task 3: the `Not authorized` tests).
2. Remove pressed twice, or while the daily poll holds the sources lock: the second press says `gone` and removes nothing; a busy press is kept and retried (Task 2: `test_remove_by_an_allowlisted_user`, `test_busy_lock_keeps_the_click_for_the_next_tick`).
3. A long source list with long names and URLs: every page stays within Discord's 2,000 characters, 5 rows and 5 buttons a row (Task 2: `test_every_page_fits_discord`; real-state render of the user's 13 sources in Task 2's acceptance criteria).

---

### Task 1: Discovery's filed ideas become improve proposals

**Goal:** A discovery File click records the filed idea on its item, and `improve_adapters.discovery` drafts one proposal per filed item whose idea is still open, without duplicates on a re-run.

**Files:**
- Modify: `board/discover_post.py`
- Modify: `board/improve_adapters.py`
- Create: `board/tests/test_discover_filed.py`

**Acceptance Criteria:**
- [ ] After `discover_post.click(... "ab:discover:file:proj:<kid>" ...)` the stored item has `filed == {"project": "proj", "at": <iso of now>, "idea": <the "- [ ] …" line written to the ideas file>}`; a Dismiss records nothing.
- [ ] `run_all("proj", only="discovery")` on a filed item inserts one row `("adapter", "spec", "drafted", "idea:proj:<kid>", "adapter draft", <title>)` with evidence `[report discover state#<night>/<kid>, note <idea line>]`.
- [ ] A re-run, and the same item in a later night's post, add no row.
- [ ] An item with decision `filed` but no item record uses the state's `filed[<key>].idea_line`; undecided and dismissed items make no proposal; `path`/`spec_path` items keep today's row.
- [ ] A filed item whose idea is dropped (`- [-]`), taken up (`- [x] … → spec`), reworded, or absent from the ideas file makes no proposal; an open idea carrying ` · gl#N` still counts.
- [ ] Real state, read-only: `TC_IMPROVE_PROJECT=agent-board python3 -I board/improve.py adapters --dry-run --source discovery` prints `discovery: N item(s) read`, N equal to the number of the user's filed discovery ideas still open (0 on 2026-12-04: all 6 filed ideas are `- [-]` after the regroup), and one `adapter spec idea:agent-board:<kid> … drafted` line per counted item.

**Verify:** `python3 -m unittest board/tests/test_discover_filed.py board/tests/test_improve_adapters.py` → `OK`

**Steps:**

- [ ] **Step 1: Write the failing test** — create `board/tests/test_discover_filed.py` with exactly this content:

```python
"""Discovery's File click records the filed idea on its post item; improve_adapters.discovery drafts one proposal from
each filed item (spec docs/superpowers/specs/2026-12-04-discord-noise-and-scout-sources-design.md, goal 3)."""
import json, os, shutil, sys, tempfile, unittest
from pathlib import Path
from unittest import mock
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import discover_post  # noqa: E402
import findings  # noqa: E402
import improve_adapters as A  # noqa: E402
import improve_fixtures as F  # noqa: E402
import improve_store as S  # noqa: E402

NIGHT = "2026-12-01"
NOW = 1_800_000_000.0


def item(key, n=1, **kw):
    it = {"n": n, "key": key, "kid": findings.kid(key), "title": f"title {key}", "why": f"why {key}", "summary": "s",
          "count": 3, "decision": None, "shown_title": f"title {key}", "shown_why": f"why {key}", "line": "value line"}
    it.update(kw)
    return it


class Base(unittest.TestCase):
    def setUp(self):
        self.d = {k: tempfile.mkdtemp() for k in ("engine", "state", "obs", "ctx", "scout", "ideas")}
        env = mock.patch.dict(os.environ, {"TC_IMPROVE_PROJECT": "proj", "TC_ENGINE_DIR": self.d["engine"], "TC_STATE": self.d["state"],
                                           "TC_OBSERVER_DIR": self.d["obs"], "TC_CONTEXT_DIR": self.d["ctx"],
                                           "TC_SCOUT_DIR": self.d["scout"], "TC_IDEAS_DIR": self.d["ideas"]})
        env.start()
        self.addCleanup(env.stop)
        for v in self.d.values():
            self.addCleanup(shutil.rmtree, v, True)
        F.engine_db(self.d["engine"])
        self.s = S.Store("proj")

    def post(self, *items, night=NIGHT):
        st = discover_post.load_state("proj")
        st["posts"][night] = {"key": f"discover-proj-{night}", "items": list(items), "footer": []}
        discover_post.save_state("proj", st)

    def stored(self, night=NIGHT):
        return discover_post.load_state("proj")["posts"][night]["items"]


class FileRecordsTheIdeaTest(Base):
    def test_file_click_records_project_time_and_idea_line_on_the_item(self):
        # mutation: drop the it["filed"] line in discover_post.click -> "filed" is missing, this fails
        self.post(item("k1"))
        res = discover_post.click("proj", "U1", f"ab:discover:file:proj:{findings.kid('k1')}", NOW)
        self.assertEqual(res, "filed")
        f = self.stored()[0]["filed"]
        self.assertEqual((f["project"], f["at"]), ("proj", findings.iso(NOW)))
        self.assertTrue(f["idea"].startswith("- [ ] "), f["idea"])
        self.assertIn("title k1: why k1 (evidence: s)", f["idea"])
        self.assertIn(f["idea"], (Path(self.d["ideas"]) / "proj.md").read_text())

    def test_dismiss_records_nothing(self):
        self.post(item("k1"))
        self.assertEqual(discover_post.click("proj", "U1", f"ab:discover:dismiss:proj:{findings.kid('k1')}", NOW), "dismissed")
        self.assertNotIn("filed", self.stored()[0])


class AdapterDraftsFiledItemsTest(Base):
    FILED = {"project": "proj", "at": "2026-12-01T10:00:00Z", "idea": "- [ ] 2026-12-01 10:00 · title k1: why k1"}

    def setUp(self):
        super().setUp()
        self.ideas(self.FILED["idea"])

    def ideas(self, *lines):
        (Path(self.d["ideas"]) / "proj.md").write_text("".join(l + "\n" for l in lines))

    def rows(self):
        return [(r["source"], r["kind"], r["state"], r["target"], r["reason"], r["title"]) for r in self.s.list()]

    def evidence(self):
        ev = self.s.list()[0]["evidence"]
        return json.loads(ev) if isinstance(ev, str) else ev

    def test_filed_item_becomes_one_drafted_proposal(self):
        # mutation: drop the filed branch in improve_adapters.discovery -> no row, this fails
        self.post(item("k1", decision="filed", filed=self.FILED), item("k2", n=2))
        self.assertEqual(A.run_all("proj", only="discovery"), {"discovery": 1})
        kid = findings.kid("k1")
        self.assertEqual(self.rows(), [("adapter", "spec", "drafted", f"idea:proj:{kid}", "adapter draft", "title k1")])
        self.assertEqual(self.evidence(), [{"type": "report", "ref": f"discover state#{NIGHT}/{kid}"}, {"type": "note", "ref": self.FILED["idea"]}])

    def test_rerun_and_a_later_post_of_the_same_item_add_nothing(self):
        # mutation: key the target on the night (f"idea:...:{night}:{kid}") -> the second post's copy is a second row, this fails
        self.post(item("k1", decision="filed", filed=self.FILED))
        A.run_all("proj", only="discovery")
        A.run_all("proj", only="discovery")
        self.post(item("k1", decision="filed", filed=self.FILED), night="2026-12-02")
        A.run_all("proj", only="discovery")
        self.assertEqual(len(self.s.list()), 1)

    def test_an_item_filed_before_the_record_uses_the_states_idea_line(self):
        # mutation: drop the fallback to st["filed"][key]["idea_line"] -> no row, this fails
        self.ideas("- [ ] 2026-11-20 10:00 · old idea")
        self.post(item("k1", decision="filed"))
        st = discover_post.load_state("proj")
        st["filed"]["k1"] = {"at": "2026-11-20T10:00:00Z", "idea_line": "- [ ] 2026-11-20 10:00 · old idea"}
        discover_post.save_state("proj", st)
        A.run_all("proj", only="discovery")
        self.assertEqual([r[3] for r in self.rows()], [f"idea:proj:{findings.kid('k1')}"])
        self.assertIn({"type": "note", "ref": "- [ ] 2026-11-20 10:00 · old idea"}, self.evidence())

    def test_a_filed_idea_no_longer_open_is_no_proposal(self):
        # mutation: drop the _still_open check in improve_adapters.discovery -> dropped / taken ideas become rows, this fails
        for line in ("- [-] 2026-12-01 10:00 · title k1: why k1",
                     "- [x] 2026-12-01 10:00 · title k1: why k1 → docs/superpowers/specs/x.md",
                     "- [ ] 2026-12-01 10:00 · title k1: reworded",
                     "- [ ] 2026-12-01 10:01 · something else"):
            with self.subTest(line=line):
                self.ideas(line)
                self.post(item("k1", decision="filed", filed=self.FILED))
                A.run_all("proj", only="discovery")
                self.assertEqual(self.rows(), [])
        self.ideas()   # an empty ideas file: nothing open
        A.run_all("proj", only="discovery")
        self.assertEqual(self.rows(), [])

    def test_a_still_open_idea_pushed_to_gitlab_counts(self):
        self.ideas("- [ ] 2026-12-01 10:00 · title k1: why k1 · gl#12")
        self.post(item("k1", decision="filed", filed=self.FILED))
        A.run_all("proj", only="discovery")
        self.assertEqual(len(self.rows()), 1)

    def test_an_undecided_or_dismissed_item_is_no_proposal(self):
        self.post(item("k1"), item("k2", n=2, decision="dismissed"))
        A.run_all("proj", only="discovery")
        self.assertEqual(self.rows(), [])

    def test_spec_path_items_keep_todays_handling(self):
        self.post(item("k1", path="docs/superpowers/specs/d.md", decision="filed", filed=self.FILED))
        A.run_all("proj", only="discovery")
        self.assertEqual([r[3] for r in self.rows()], ["docs/superpowers/specs/d.md"])

    def test_click_then_adapter_end_to_end(self):
        self.post(item("k1"))
        discover_post.click("proj", "U1", f"ab:discover:file:proj:{findings.kid('k1')}", NOW)
        A.run_all("proj", only="discovery")
        self.assertEqual([r[3] for r in self.rows()], [f"idea:proj:{findings.kid('k1')}"])


if __name__ == "__main__":
    unittest.main()
```

- [ ] **Step 2: Run it to verify it fails**

Run: `python3 -m unittest board/tests/test_discover_filed.py`
Expected: `FAILED (failures=5, errors=1)` (no `filed` record on the item, no proposal rows).

- [ ] **Step 3: Record the filed idea in `board/discover_post.py`** — replace (occurs once):

Edit 1 of 1 in `board/discover_post.py` — old:

```python
            done = findings.decide(st, it, act, now,
                                   lambda it: ideas.add(project, f"{it['title']}: {it['why']} (evidence: {it['summary']})"))
```

new:

```python
            def file_idea(it):
                line = ideas.add(project, f"{it['title']}: {it['why']} (evidence: {it['summary']})")
                it["filed"] = {"project": project, "at": _iso(now), "idea": line}   # the improve adapter drafts a proposal from it
                return line

            done = findings.decide(st, it, act, now, file_idea)
```


- [ ] **Step 4: Draft proposals in `board/improve_adapters.py`** — make these replacements (each occurs once):

Edit 1 of 3 in `board/improve_adapters.py` — old:

```python
import dream_paths  # noqa: E402
```

new:

```python
import dream_paths  # noqa: E402
import ideas  # noqa: E402
```

Edit 2 of 3 in `board/improve_adapters.py` — old:

```python
def _draft(store, target, ref, outcome=None, title=None):
    return store.insert("adapter", "spec", target, None, [{"type": "report", "ref": ref}], outcome=outcome, title=title,
                        state="drafted", reason=DRAFT_REASON)
```

new:

```python
def _draft(store, target, ref, outcome=None, title=None, notes=()):
    ev = [{"type": "report", "ref": ref}] + [{"type": "note", "ref": str(x)} for x in notes]
    return store.insert("adapter", "spec", target, None, ev, outcome=outcome, title=title, state="drafted", reason=DRAFT_REASON)
```

Edit 3 of 3 in `board/improve_adapters.py` — old:

```python
def discovery(store, project, errors):
    p = discover_post._store(project).path
    if p.exists():
        json.loads(p.read_text())
    n = 0
    for night, post in sorted(discover_post.load_state(project)["posts"].items()):
        for it in post.get("items") or []:
            path = it.get("path") or it.get("spec_path")
            if path:
                _draft(store, path, f"discover state#{night}/{it.get('kid') or it.get('key')}", _o1(it.get("title"), it.get("why")), it.get("title"))
                n += 1
    return n
```

new:

```python
def _open_ideas(project):
    """{(stamp, text)} of the project's open ideas (text without its ` · gl#N` token): a filed idea that was since dropped,
    taken up or reworded is no longer in it."""
    return {(i["ts"], i["text"]) for i in ideas.load(project) if i["status"] == "open"}


def _still_open(line, open_by_project, project):
    m = ideas.LINE_RE.match(str(line or ""))
    if not m:
        return False
    if project not in open_by_project:
        open_by_project[project] = _open_ideas(project)
    return (m[2], ideas._split_issue(m[3])[0]) in open_by_project[project]


def discovery(store, project, errors):
    p = discover_post._store(project).path
    if p.exists():
        json.loads(p.read_text())
    st = discover_post.load_state(project)
    open_by_project = {}
    n = 0
    for night, post in sorted(st["posts"].items()):
        for it in post.get("items") or []:
            path = it.get("path") or it.get("spec_path")
            ref = f"discover state#{night}/{it.get('kid') or it.get('key')}"
            filed = it.get("filed")
            if filed is None and it.get("decision") == "filed":   # filed before items carried the record: the state's own line
                old = (st.get("filed") or {}).get(it.get("key")) or {}
                filed = {"project": project, "at": old.get("at"), "idea": old.get("idea_line")} if old.get("idea_line") else None
            if path:
                _draft(store, path, ref, _o1(it.get("title"), it.get("why")), it.get("title"))
                n += 1
            elif (isinstance(filed, dict) and filed.get("idea") and it.get("kid")
                  and _still_open(filed["idea"], open_by_project, filed.get("project") or project)):
                # a filed item whose idea is still open: keyed on the item's kid, so a re-run (or the same item in a later
                # night's post) adds nothing
                _draft(store, f"idea:{filed.get('project') or project}:{it['kid']}", ref, _o1(it.get("title"), it.get("why")),
                       it.get("title"), notes=[filed["idea"]])
                n += 1
    return n
```


- [ ] **Step 5: Run the tests, then the mutations**

Run: `python3 -m unittest board/tests/test_discover_filed.py` → `OK` (11 tests).
Mutations (revert each after): delete the `it["filed"] = …` line → `test_file_click_records_project_time_and_idea_line_on_the_item` fails; delete the two `if filed is None and …` fallback lines → `test_an_item_filed_before_the_record_uses_the_states_idea_line` fails; delete the `and _still_open(…)` line (closing the condition with `):`) → `test_a_filed_idea_no_longer_open_is_no_proposal` fails in all 4 subtests.

- [ ] **Step 6: Run the Verify command, then the real-state dry run**

Run the Verify command → `OK`. Then (read-only; `--dry-run` writes nothing): `TC_IMPROVE_PROJECT=agent-board python3 -I board/improve.py adapters --dry-run --source discovery` → `discovery: N item(s) read`, N = the filed discovery ideas still open (0 on 2026-12-04). Put its output in your report.

- [ ] **Step 7: Commit**

```bash
git add board/discover_post.py board/improve_adapters.py board/tests/test_discover_filed.py
git commit -m "feat(improve): draft proposals from discovery's filed ideas"   # end the message with your harness's attribution trailer
```

```json:metadata
{"files": ["board/discover_post.py", "board/improve_adapters.py", "board/tests/test_discover_filed.py"], "verifyCommand": "python3 -m unittest board/tests/test_discover_filed.py board/tests/test_improve_adapters.py", "acceptanceCriteria": ["File click stores filed {project, at, idea} on the item; Dismiss stores nothing", "filed item -> one drafted adapter spec row idea:proj:<kid> with report + note evidence", "re-run and a later post of the same item add no row", "legacy filed item uses state filed[key].idea_line; undecided/dismissed none; path items unchanged", "dropped, taken, reworded or missing idea -> no proposal; open idea with gl#N counts", "real-state dry run prints discovery: N item(s) read, N = filed ideas still open (0 on 2026-12-04)"], "modelTier": "mechanical"}
```

---

### Task 2: `/sources` on the board: pages, Remove, routing

**Goal:** The board answers a `sources` event with page 1 of the followed sources and handles the page and Remove buttons, for allowlisted users only.

**Files:**
- Create: `board/scout_list.py`
- Modify: `board/scout_sources.py` (`remove_source`)
- Modify: `board/discord_controls.py`
- Create: `board/tests/test_scout_list.py`

**Event and op contract (Task 3 produces the events):**
- `{"type": "sources", "iid", "channel_id", "message_id", "user", "ts"}` — `/sources`; `message_id` is its public reply, which the bridge noted under the edit key `scout-src:<message_id>`.
- `{"type": "click", "custom_id": "ab:scout:src-pg:<page>" | "ab:scout:src-rm:<page>:<name>", "user", "message_id", "channel_id", "ts"}` — the bridge's generic click event (allowlisted users only).
- Answers: `{"op": "ireply", "iid", "content", "components": rows}` for the list; `{"op": "edit", "key": "scout-src:<message_id>", "text", "rows"}` for a click.
- Audit: action `scout-sources`; targets `list`, `page <n>` (1-based) or the source name; results `listed`, `page`, `removed`, `gone`, `rejected`, `ignored`.

**Acceptance Criteria:**
- [ ] `render` of 2 sources gives the exact text and Remove ids in `test_one_page_one_row_per_source_with_remove_buttons`; 12 sources page in fives with Prev / Next ids as in `test_twelve_sources_page_in_fives_with_prev_and_next`; every page of 40 long sources stays ≤ 2,000 characters, ≤ 5 rows, ≤ 5 buttons a row, ids ≤ 100, labels ≤ 80.
- [ ] `remove_source(name, wait=None)` returns `(index, row)`, drops the source's health entry, and raises `Busy` when the lock is held past `wait`.
- [ ] Through `discord_controls.step` on the agent-board bot: a `sources` event from `U1` writes one `ireply` with page 1; a page click writes one `edit` keyed `scout-src:777`; a Remove click removes the source and edits the row to `removed · re-add: /source <url>`; a second Remove audits `gone`; a stranger's click and list are audited `rejected` and change nothing; a busy lock leaves the event file for the next tick; another project's bot ignores them; existing `ab:scout:` digest clicks still reach `scout_post.click`.
- [ ] Real state, read-only: rendering the user's own `~/.local/state/agent-board/scout/sources.json` gives page 1 of 13 sources (`page 1/3 · 13 sources` on 2026-12-04) with 5 Remove buttons and a Next button.

**Verify:** `python3 -m unittest board/tests/test_scout_list.py board/tests/test_discord_controls.py board/tests/test_scout_sources.py board/tests/test_scout_post.py` → `OK`

**Steps:**

- [ ] **Step 1: Write the failing test** — create `board/tests/test_scout_list.py` with exactly this content:

````python
"""scout_list: /sources in Discord, the board side (spec docs/superpowers/specs/2026-12-04-discord-noise-and-scout-sources-design.md,
goal 2). Pages of PAGE rows with a Remove button each and Prev / Next; Remove calls remove_source and edits the row to
`removed`; events of a user outside allowFrom do nothing. Temp TC_STATE and TC_SCOUT_DIR; no network."""
import json
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import discord_controls as dc  # noqa: E402
import scout_list  # noqa: E402
import scout_sources as ss  # noqa: E402
import tc_env  # noqa: E402

P = "agent-board"


def src(i):
    return {"name": f"src-{i}", "kind": "rss", "url": f"https://e{i}.example/feed", "why": "", "added": "2026-11-0%dT10:00:00Z" % (i % 9 + 1),
            "builtin": False}


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        p = mock.patch.dict(os.environ, {"TC_STATE": self.tmp.name + "/state", "TC_SCOUT_DIR": self.tmp.name + "/scout"})
        p.start()
        self.addCleanup(p.stop)
        self.d = tc_env.discord_dir(P)
        self.d.mkdir(parents=True)
        (self.d / "access.json").write_text(json.dumps({"allowFrom": ["U1"]}))
        self.lines = []

    def sources(self, n):
        ss.save({"sources": [src(i) for i in range(1, n + 1)], "health": {"src-2": {"failures": 1}}})

    def names(self):
        return [s["name"] for s in ss.load(create=False)["sources"]]

    def ops(self):
        return [json.loads(f.read_text()) for f in sorted((self.d / "outbox").glob("*.json"))] if (self.d / "outbox").exists() else []

    def audit(self):
        p = self.d / "audit.jsonl"
        return [(a["user"], a["action"], a["target"], a["result"]) for a in map(json.loads, p.read_text().splitlines())] if p.exists() else []

    def put(self, n, ev):
        (self.d / "events").mkdir(exist_ok=True)
        (self.d / "events" / f"{n}-a.json").write_text(json.dumps(dict(ev, ts=int(time.time() * 1000))))
        dc.step(P, {"needs_you": []}, 100.0 + n, lambda argv: "", lambda s, t: self.lines.append((s, t)))

    def ids(self, rows):
        return [[b["custom_id"] for b in r] for r in rows]


class RenderTest(Base):
    def test_one_page_one_row_per_source_with_remove_buttons(self):
        text, rows = scout_list.render([src(1), src(2)], 0)
        self.assertEqual(text, "```\n1. src-1 · rss · https://e1.example/feed · 2026-11-02\n"
                               "2. src-2 · rss · https://e2.example/feed · 2026-11-03\n```\npage 1/1 · 2 sources")
        self.assertEqual(self.ids(rows), [["ab:scout:src-rm:0:src-1", "ab:scout:src-rm:0:src-2"]])
        self.assertEqual([b["label"] for b in rows[0]], ["Remove src-1", "Remove src-2"])

    def test_twelve_sources_page_in_fives_with_prev_and_next(self):
        # mutation: PAGE = 25 -> one page of 12 rows, over Discord's 5 buttons a row, this fails
        many = [src(i) for i in range(1, 13)]
        text, rows = scout_list.render(many, 0)
        self.assertEqual(self.ids(rows), [[f"ab:scout:src-rm:0:src-{i}" for i in range(1, 6)], ["ab:scout:src-pg:1"]])
        self.assertTrue(text.endswith("page 1/3 · 12 sources"))
        text, rows = scout_list.render(many, 1)
        self.assertEqual(self.ids(rows)[1], ["ab:scout:src-pg:0", "ab:scout:src-pg:2"])
        self.assertIn("6. src-6 ·", text)
        text, rows = scout_list.render(many, 2)
        self.assertEqual(self.ids(rows), [["ab:scout:src-rm:2:src-11", "ab:scout:src-rm:2:src-12"], ["ab:scout:src-pg:1"]])
        self.assertEqual(scout_list.render(many, 9), scout_list.render(many, 2))   # a page past the end shows the last

    def test_every_page_fits_discord(self):
        many = [dict(src(i), name=("n" * 36) + f"{i:03d}", url="https://e.example/" + "x" * 480) for i in range(40)]
        for page in range(8):
            text, rows = scout_list.render(many, page)
            self.assertLessEqual(len(text), 2000)
            self.assertLessEqual(len(rows), 5)
            self.assertTrue(all(len(r) <= 5 and all(len(b["custom_id"]) <= 100 and len(b["label"]) <= 80 for b in r) for r in rows))

    def test_removed_row_stays_in_place_without_a_button(self):
        text, rows = scout_list.render([src(1), src(3)], 0, removed=(1, src(2)))
        self.assertIn("2. src-2 · removed · re-add: /source https://e2.example/feed", text)
        self.assertEqual(self.ids(rows), [["ab:scout:src-rm:0:src-1", "ab:scout:src-rm:0:src-3"]])
        self.assertTrue(text.endswith("page 1/1 · 2 sources"))

    def test_empty_list(self):
        self.assertEqual(scout_list.render([], 0), ("```\nno sources followed\n```\nadd one with /source <url>", []))


class RemoveSourceTest(Base):
    def test_returns_index_and_row_and_drops_health(self):
        self.sources(3)
        self.assertEqual(ss.remove_source("src-2"), (1, src(2)))
        self.assertEqual(self.names(), ["src-1", "src-3"])
        self.assertEqual(ss.load(create=False)["health"], {})

    def test_busy_with_a_wait(self):
        self.sources(1)
        import fcntl
        (Path(self.tmp.name) / "scout").mkdir(exist_ok=True)
        with open(Path(self.tmp.name) / "scout" / "sources.lock", "a") as f:
            fcntl.flock(f, fcntl.LOCK_EX)
            with self.assertRaises(ss.Busy):
                ss.remove_source("src-1", wait=0.1)
        self.assertEqual(self.names(), ["src-1"])


class ControlsTest(Base):
    LIST = {"type": "sources", "iid": "I1", "message_id": "777", "channel_id": "555"}

    def test_sources_event_answers_with_page_one(self):
        self.sources(7)
        self.put(1, dict(self.LIST, user="U1"))
        [op] = self.ops()
        self.assertEqual((op["op"], op["iid"]), ("ireply", "I1"))
        self.assertTrue(op["content"].startswith("```\n1. src-1 · rss · https://e1.example/feed"))
        self.assertEqual(self.ids(op["components"]), [[f"ab:scout:src-rm:0:src-{i}" for i in range(1, 6)], ["ab:scout:src-pg:1"]])
        self.assertEqual(self.audit(), [("U1", "scout-sources", "list", "listed")])

    def test_next_page_click_edits_the_reply(self):
        self.sources(7)
        self.put(1, {"type": "click", "custom_id": "ab:scout:src-pg:1", "user": "U1", "message_id": "777", "channel_id": "555"})
        [op] = self.ops()
        self.assertEqual((op["op"], op["key"]), ("edit", "scout-src:777"))
        self.assertIn("6. src-6 ·", op["text"])
        self.assertEqual(self.ids(op["rows"]), [["ab:scout:src-rm:1:src-6", "ab:scout:src-rm:1:src-7"], ["ab:scout:src-pg:0"]])
        self.assertEqual(self.audit(), [("U1", "scout-sources", "page 2", "page")])

    def test_remove_by_an_allowlisted_user(self):
        # mutation: route ab:scout:src-* clicks to scout_post.click (drop the is_list_click guard in _scout) -> nothing removed, this fails
        self.sources(3)
        self.put(1, {"type": "click", "custom_id": "ab:scout:src-rm:0:src-2", "user": "U1", "message_id": "777", "channel_id": "555"})
        self.assertEqual(self.names(), ["src-1", "src-3"])
        [op] = self.ops()
        self.assertIn("2. src-2 · removed · re-add: /source https://e2.example/feed", op["text"])
        self.assertEqual(self.ids(op["rows"]), [["ab:scout:src-rm:0:src-1", "ab:scout:src-rm:0:src-3"]])
        self.assertEqual(self.audit(), [("U1", "scout-sources", "src-2", "removed")])
        self.put(2, {"type": "click", "custom_id": "ab:scout:src-rm:0:src-2", "user": "U1", "message_id": "777", "channel_id": "555"})
        self.assertEqual(self.audit()[-1], ("U1", "scout-sources", "src-2", "gone"))

    def test_a_stranger_removes_nothing_and_lists_nothing(self):
        # mutation: drop the allowFrom check on the click branch -> src-2 is removed, this fails
        self.sources(3)
        self.put(1, {"type": "click", "custom_id": "ab:scout:src-rm:0:src-2", "user": "X", "message_id": "777", "channel_id": "555"})
        self.put(2, dict(self.LIST, user="X"))
        self.assertEqual(self.names(), ["src-1", "src-2", "src-3"])
        self.assertEqual(self.ops(), [])
        self.assertEqual(self.audit(), [("X", "scout-sources", "ab:scout:src-rm:0:src-2", "rejected"), ("X", "scout-sources", "list", "rejected")])

    def test_busy_lock_keeps_the_click_for_the_next_tick(self):
        self.sources(3)
        with mock.patch.object(ss, "remove_source", side_effect=ss.Busy()):
            self.put(1, {"type": "click", "custom_id": "ab:scout:src-rm:0:src-2", "user": "U1", "message_id": "777", "channel_id": "555"})
        self.assertEqual(len(list((self.d / "events").glob("*.json"))), 1)
        self.assertEqual(self.audit(), [])

    def test_another_projects_bot_ignores_them(self):
        d = tc_env.discord_dir("p")
        (d / "events").mkdir(parents=True)
        (d / "access.json").write_text(json.dumps({"allowFrom": ["U1"]}))
        self.sources(3)
        (d / "events" / "1-a.json").write_text(json.dumps(dict(self.LIST, user="U1", ts=1)))
        dc.step("p", {"needs_you": []}, 100.0, lambda argv: "", lambda s, t: None)
        self.assertEqual(self.ops(), [])


if __name__ == "__main__":
    unittest.main()
````

- [ ] **Step 2: Run it to verify it fails**

Run: `python3 -m unittest board/tests/test_scout_list.py`
Expected: `ModuleNotFoundError: No module named 'scout_list'`.

- [ ] **Step 3: Return the removed row from `remove_source` in `board/scout_sources.py`** — replace (occurs once):

Edit 1 of 1 in `board/scout_sources.py` — old:

```python
def remove_source(name):
    with _lock():
        st = load()
        keep = [s for s in st["sources"] if s["name"] != name]
        if len(keep) == len(st["sources"]):
            raise Refusal(f"unknown source {name!r}")
        st["sources"] = keep
        st["health"].pop(name, None)
        save(st)
```

new:

```python
def remove_source(name, wait=None):
    """Remove one source -> (its index in the list before the removal, its row). wait: as _lock (Busy after that many
    seconds); None blocks. Refusal when no source has that name."""
    with _lock(wait):
        st = load()
        at = next((i for i, s in enumerate(st["sources"]) if s["name"] == name), None)
        if at is None:
            raise Refusal(f"unknown source {name!r}")
        row = st["sources"].pop(at)
        st["health"].pop(name, None)
        save(st)
    return at, row
```


- [ ] **Step 4: Create `board/scout_list.py`** with exactly this content:

```python
"""scout_list: /sources in Discord (spec docs/superpowers/specs/2026-12-04-discord-noise-and-scout-sources-design.md, goal 2).

The bridge turns /sources into a `sources` event (iid, message_id of its public reply) and a button click into a `click`
event; discord_controls hands both here for an allowlisted user. list_event answers the interaction with page 0 (an
ireply op); click handles `ab:scout:src-pg:<page>` (show that page) and `ab:scout:src-rm:<page>:<name>` (remove_source,
then that page with the removed row in place, marked removed, and how to re-add it), both as an `edit` op keyed
scout-src:<message id> (the bridge noted the reply under that key). Test: tests/test_scout_list.py."""
import re

import discord_feed
import scout_sources
import tc_env

PAGE = 5              # sources per page: one row of at most 5 Remove buttons, a second row for Prev / Next
URL_SHOWN = 120
_CID = re.compile(r"^ab:scout:src-(pg|rm):(\d{1,3})(?::([a-z0-9][a-z0-9._-]{0,39}))?$")


def is_list_click(cid):
    return bool(_CID.match(str(cid or "")))


def _line(n, s):
    return f"{n}. {s['name']} · {s['kind']} · {str(s['url'])[:URL_SHOWN]} · {str(s.get('added') or '')[:10]}"


def render(sources, page, removed=None):
    """(text, rows) for one page of the list. removed: (index, row) of a source just removed, shown at that index as
    `removed` with how to re-add it, and no button. page is clamped to the pages there are."""
    items = [dict(s) for s in sources]
    if removed is not None:
        at, row = removed
        items.insert(min(max(at, 0), len(items)), dict(row, _removed=True))
    if not items:
        return scout_sources._say(["no sources followed"], "add one with /source <url>"), []
    pages = (len(items) + PAGE - 1) // PAGE
    page = min(max(page, 0), pages - 1)
    lines, buttons = [], []
    for n, s in enumerate(items[page * PAGE:(page + 1) * PAGE], page * PAGE + 1):
        if s.get("_removed"):
            lines.append(f"{n}. {s['name']} · removed · re-add: /source {str(s['url'])[:URL_SHOWN]}")
        else:
            lines.append(_line(n, s))
            buttons.append({"label": f"Remove {s['name']}"[:80], "style": 4, "custom_id": f"ab:scout:src-rm:{page}:{s['name']}"})
    rows = [buttons] if buttons else []
    nav = ([{"label": "Prev", "style": 2, "custom_id": f"ab:scout:src-pg:{page - 1}"}] if page > 0 else []) + \
          ([{"label": "Next", "style": 2, "custom_id": f"ab:scout:src-pg:{page + 1}"}] if page < pages - 1 else [])
    if nav:
        rows.append(nav)
    n = len(sources)
    return scout_sources._say(lines, f"page {page + 1}/{pages} · {n} source{'s' if n != 1 else ''}"), rows


def _sources():
    return scout_sources.load(create=False)["sources"]


def list_event(ev):
    """A `sources` event of an allowlisted user -> the audit result. Answers the interaction with page 1."""
    iid = str(ev.get("iid") or "")
    if not iid:
        return "ignored"
    text, rows = render(_sources(), 0)
    op = {"op": "ireply", "iid": iid, "content": text}
    if rows:
        op["components"] = rows
    discord_feed.outbox_write(tc_env.discord_dir(scout_sources.PROJECT), op)
    return "listed"


def click(cid, message_id):
    """A list button of an allowlisted user -> (audit target, result). Raises scout_sources.Busy while the daily poll
    holds the sources lock (nothing removed yet: the event is tried again)."""
    m = _CID.match(str(cid or ""))
    mid = str(message_id or "")
    if not m or not mid.isdigit():
        return str(cid), "ignored"
    act, page, name = m.group(1), int(m.group(2)), m.group(3)
    removed, result, target = None, "page", f"page {page + 1}"
    if act == "rm":
        if not name:
            return str(cid), "ignored"
        target = name
        try:
            removed, result = scout_sources.remove_source(name, wait=scout_sources.LOCK_WAIT), "removed"
        except scout_sources.Refusal:
            result = "gone"   # removed already (a second click, the CLI): show the list as it is
    text, rows = render(_sources(), page, removed)
    discord_feed.outbox_write(tc_env.discord_dir(scout_sources.PROJECT), {"op": "edit", "key": f"scout-src:{mid}", "text": text, "rows": rows})
    return target, result
```

- [ ] **Step 5: Route the events in `board/discord_controls.py`** — make these replacements (each occurs once). The first keeps the `/sources` buttons away from `scout_post.click` (the digest's `ab:scout:` handler); the second handles them in `_scout_source`, inside its existing `try`, so `scout_sources.Busy` leaves the event for the next tick as it does for `/source`:

Edit 1 of 3 in `board/discord_controls.py` — old:

```python
import scout_post
import scout_sources
```

new:

```python
import scout_list
import scout_post
import scout_sources
```

Edit 2 of 3 in `board/discord_controls.py` — old:

```python
    if kind == "click" and cid.startswith("ab:scout:"):
```

new:

```python
    if kind == "click" and cid.startswith("ab:scout:") and not scout_list.is_list_click(cid):   # /sources buttons: _scout_source
```

Edit 3 of 3 in `board/discord_controls.py` — old:

```python
        if kind == "source":
            target = str(ev.get("url") or ev.get("text") or "")
            return "scout-source", target, scout_sources.discord_request(ev, time.time()) if user in allow else "rejected"
```

new:

```python
        if kind == "source":
            target = str(ev.get("url") or ev.get("text") or "")
            return "scout-source", target, scout_sources.discord_request(ev, time.time()) if user in allow else "rejected"
        if kind == "sources":   # /sources
            return "scout-sources", "list", scout_list.list_event(ev) if user in allow else "rejected"
        if kind == "click" and scout_list.is_list_click(ev.get("custom_id")):
            cid = str(ev.get("custom_id"))
            if user not in allow:
                return "scout-sources", cid, "rejected"
            return ("scout-sources",) + scout_list.click(cid, ev.get("message_id"))
```


- [ ] **Step 6: Run the tests, then the mutations**

Run: `python3 -m unittest board/tests/test_scout_list.py` → `OK` (13 tests).
Mutations (revert each after): drop ` and not scout_list.is_list_click(cid)` in `_scout` → `test_remove_by_an_allowlisted_user` and 3 more fail; replace the click branch's `if user not in allow: return …` with `pass` → `test_a_stranger_removes_nothing_and_lists_nothing` fails; set `PAGE = 25` → the two paging render tests fail.

- [ ] **Step 7: Run the Verify command, then the real-state render**

Run the Verify command → `OK`. Then (read-only: `load(create=False)` writes nothing):
`python3 -c "import sys; sys.path.insert(0,'board'); import scout_list, scout_sources; s=scout_sources.load(create=False)['sources']; t,r=scout_list.render(s,0); print(t); print([[b['custom_id'] for b in x] for x in r])"`
Expected: 5 rows, a `page 1/<pages> · <n> sources` tail, 5 `ab:scout:src-rm:0:<name>` ids and `ab:scout:src-pg:1`. Put the output in your report.

- [ ] **Step 8: Commit**

```bash
git add board/scout_list.py board/scout_sources.py board/discord_controls.py board/tests/test_scout_list.py
git commit -m "feat(scout): /sources lists the followed sources with Remove buttons"   # end the message with your harness's attribution trailer
```

```json:metadata
{"files": ["board/scout_list.py", "board/scout_sources.py", "board/discord_controls.py", "board/tests/test_scout_list.py"], "verifyCommand": "python3 -m unittest board/tests/test_scout_list.py board/tests/test_discord_controls.py board/tests/test_scout_sources.py board/tests/test_scout_post.py", "acceptanceCriteria": ["render: exact rows, pages of 5 with Prev/Next, every page within Discord limits", "remove_source returns (index, row), drops health, Busy past wait", "controls: sources -> ireply page 1; page click -> edit scout-src:<mid>; Remove removes and marks the row removed; second Remove gone; stranger rejected; busy kept; other bot ignores; digest ab:scout: clicks unchanged", "real-state render of the user's sources.json shows page 1 with 5 Remove buttons and Next"], "modelTier": "standard"}
```

---

### Task 3: `/sources` in the bridge

**Goal:** The agent-board project bot registers `/sources` and turns it into one `sources` event with its reply noted for edits; the list buttons pass through for allowlisted users only.

**Files:**
- Modify: `tools/discord-bridge/lib/commands.js`
- Modify: `tools/discord-bridge/test/commands.test.js`
- Create: `tools/discord-bridge/test/sources.test.js`

**Acceptance Criteria:**
- [ ] `commands.payload(false, 'agent-board')` ends with `'source', 'sources'`; neither the ops bot nor another project's bot registers `/sources`; `/sources` has no options.
- [ ] `/sources` by `U1` (allowlisted) defers a public reply and writes exactly `{type: 'sources', iid, channel_id, message_id: <reply id>, user: 'U1'}`; an `edit` op keyed `scout-src:<reply id>` then edits that reply in its own channel with the op's rows.
- [ ] `/sources` by `U9` (not allowlisted) gets `Not authorized.` and only a `rejected` event; on another project's bot it gets `Not available here.` and no event.
- [ ] `ab:scout:src-pg:1` and `ab:scout:src-rm:0:claude-blog` clicks by `U1` each write one `click` event (custom_id, user, message_id, channel_id); by `U9` they get `Not authorized.` and write no event.
- [ ] The whole bridge suite stays green.

**Verify:** `cd tools/discord-bridge && npm test` → `# fail 0`

**Steps:**

- [ ] **Step 0: Install the bridge's dependencies** (a fresh worktree has none): `cd tools/discord-bridge && npm ci`

- [ ] **Step 1: Write the failing test** — create `tools/discord-bridge/test/sources.test.js` with exactly this content:

```js
'use strict';
// /sources (spec docs/superpowers/specs/2026-12-04-discord-noise-and-scout-sources-design.md, goal 2), the bridge side:
// registration on the agent-board project bot only, the `sources` event, the list buttons (page and Remove) from an
// allowlisted and a non-allowlisted user, and the board's edit op landing on the /sources reply in its own channel.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createBridge } = require('../bridge');
const commands = require('../lib/commands');
const { FakeClient, fakeCommand, fakeInteraction } = require('./fake-client');

function setup(name = 'agent-board') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dbs-'));
  const dir = path.join(root, name);
  fs.mkdirSync(path.join(dir, 'outbox'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'bridge.json'), JSON.stringify({ channel: 'C1', user: 'U1' }));
  fs.writeFileSync(path.join(dir, '.env'), 'DISCORD_BOT_TOKEN=TOK.abc.SECRETSECRETSECRET\n');
  fs.writeFileSync(path.join(dir, 'access.json'), JSON.stringify({ allowFrom: ['U1'] }));
  const client = new FakeClient({ guildId: 'G1' });
  let t = 1700000000000;
  const bridge = createBridge({ dir, client, ops: false, log: () => {}, now: () => (t += 1), sleep: async () => {} });
  const events = () => { try { return fs.readdirSync(path.join(dir, 'events')).filter((n) => n.endsWith('.json')).sort().map((n) => JSON.parse(fs.readFileSync(path.join(dir, 'events', n), 'utf8'))); } catch { return []; } };
  let seq = 0;
  const put = (op) => fs.writeFileSync(path.join(dir, 'outbox', `${String(1700000000000 + ++seq).padStart(13, '0')}-${String(seq).padStart(8, '0')}.json`), JSON.stringify(op));
  return { dir, client, bridge, events, put };
}
const shape = (evs) => evs.map(({ ts, ...r }) => r);

// /sources in channel C7: its public reply is a real fake message, so an edit op can fetch it
function sourcesCommand(s, user = 'U1') {
  const i = fakeCommand({ name: 'sources', user, channelId: 'C7' });
  const reply = s.client._makeMessage('C7', { content: '' });
  i.fetchReply = async () => reply;
  return { i, reply };
}

test('/sources is registered by the agent-board project bot only, with no options', () => {
  // mutation: drop `name === 'sources'` from skip -> the ops bot and another project's bot register it, this fails
  assert.ok(commands.payload(false, 'agent-board').some((c) => c.name === 'sources'));
  assert.ok(!commands.payload(false, 'myproj').some((c) => c.name === 'sources'));
  assert.ok(!commands.payload(true, 'agent-board').some((c) => c.name === 'sources'));
  const c = commands.payload(false, 'agent-board').find((x) => x.name === 'sources');
  assert.deepStrictEqual([c.type, c.options], [1, undefined]);
});

test('/sources by an allowlisted user: a public deferred reply, noted for edits, and one sources event', async () => {
  const s = setup();
  const { i, reply } = sourcesCommand(s);
  await s.bridge.onInteraction(i);
  assert.deepStrictEqual(i.deferredReplies, [undefined]);
  assert.deepStrictEqual(shape(s.events()), [{ type: 'sources', iid: 'iid-1', channel_id: 'C7', message_id: reply.id, user: 'U1' }]);
  // the board's page / Remove answer: an edit op keyed scout-src:<reply id> edits the reply in C7
  s.put({ op: 'edit', key: `scout-src:${reply.id}`, text: 'page 2', rows: [[{ label: 'Prev', style: 2, custom_id: 'ab:scout:src-pg:0' }]] });
  await s.bridge.tick();
  const [e] = s.client.callsOf('edit');
  assert.strictEqual(e.target, reply.id);
  assert.strictEqual(e.payload.content, 'page 2');
  assert.strictEqual(e.payload.components[0].components[0].custom_id, 'ab:scout:src-pg:0');
});

test('/sources by a non-allowlisted user: Not authorized, a rejected event, no sources event', async () => {
  const s = setup();
  const { i } = sourcesCommand(s, 'U9');
  await s.bridge.onInteraction(i);
  assert.strictEqual(i.replies[0].content, 'Not authorized.');
  assert.deepStrictEqual(shape(s.events()), [{ type: 'rejected', what: '/sources', user: 'U9' }]);
});

test('/sources on another project bot is not available', async () => {
  const s = setup('myproj');
  const { i } = sourcesCommand(s);
  await s.bridge.onInteraction(i);
  assert.strictEqual(i.replies[0].content, 'Not available here.');
  assert.deepStrictEqual(s.events(), []);
});

for (const id of ['ab:scout:src-pg:1', 'ab:scout:src-rm:0:claude-blog']) {
  test(`${id} by an allowlisted user is one click event for the board`, async () => {
    const s = setup();
    const i = fakeInteraction({ customId: id, user: 'U1', messageId: 'm42', channelId: 'C7' });
    await s.bridge.onInteraction(i);
    assert.strictEqual(i.deferred, 1);
    assert.deepStrictEqual(shape(s.events()), [{ type: 'click', custom_id: id, user: 'U1', message_id: 'm42', channel_id: 'C7' }]);
  });

  test(`${id} by a non-allowlisted user: Not authorized and no event`, async () => {
    const s = setup();
    const i = fakeInteraction({ customId: id, user: 'U9', messageId: 'm42', channelId: 'C7' });
    await s.bridge.onInteraction(i);
    assert.strictEqual(i.replies[0].content, 'Not authorized.');
    assert.deepStrictEqual(s.events(), []);
  });
}
```

- [ ] **Step 2: Update the payload assertion in `tools/discord-bridge/test/commands.test.js`** — replace (occurs once):

Edit 1 of 1 in `tools/discord-bridge/test/commands.test.js` — old:

```js
  // /source: the agent-board project bot only, never the ops bot or another project's bot
  assert.deepStrictEqual(commands.payload(false, 'agent-board').map((c) => c.name), [...names.filter((n) => n !== 'new-project'), 'source']);
```

new:

```js
  // /source and /sources: the agent-board project bot only, never the ops bot or another project's bot
  assert.deepStrictEqual(commands.payload(false, 'agent-board').map((c) => c.name), [...names.filter((n) => n !== 'new-project'), 'source', 'sources']);
```


- [ ] **Step 3: Run them to verify they fail**

Run: `cd tools/discord-bridge && node --test test/sources.test.js test/commands.test.js`
Expected: `# fail 4`: `payload: 8 chat-input commands…` in commands.test.js, and the registration, `/sources` event and other-project tests in sources.test.js (the click tests pass already: the bridge's generic click path forwards every `ab:` id).

- [ ] **Step 4: Add `/sources` to `tools/discord-bridge/lib/commands.js`** — make these replacements (each occurs once):

Edit 1 of 4 in `tools/discord-bridge/lib/commands.js` — old:

```js
  source: 'Add a scout source from a URL',
};
```

new:

```js
  source: 'Add a scout source from a URL',
  sources: 'List the scout sources, with a Remove button each',
};
```

Edit 2 of 4 in `tools/discord-bridge/lib/commands.js` — old:

```js
  // /new-project runs in the command center: project bots do not register it. /source is the agent-board project bot's alone.
  const skip = (name) => (name === 'new-project' && !ops) || (name === 'source' && (ops || project !== SOURCE_PROJECT));
```

new:

```js
  // /new-project runs in the command center: project bots do not register it. /source and /sources are the agent-board project bot's alone.
  const skip = (name) => (name === 'new-project' && !ops) || ((name === 'source' || name === 'sources') && (ops || project !== SOURCE_PROJECT));
```

Edit 3 of 4 in `tools/discord-bridge/lib/commands.js` — old:

```js
    } else if (name !== 'approvals') {
```

new:

```js
    } else if (name !== 'approvals' && name !== 'sources') {
```

Edit 4 of 4 in `tools/discord-bridge/lib/commands.js` — old:

```js
  if (name === 'queue' && ctx.ops && !project) {
```

new:

```js
  if (name === 'sources') { // the board answers with the list (an ireply op); its Remove / Prev / Next edits arrive as edit ops keyed scout-src:<message id>
    if (ctx.ops || own !== SOURCE_PROJECT) { await ctx.answer(i, 'Not available here.'); return; }
    await i.deferReply(); // public, like /source: an edit op fetches the message by id in its channel
    ctx.keep(i);
    let mid;
    try { mid = String((await i.fetchReply()).id); } catch (e) {
      ctx.say(`/sources: reply not readable: ${ctx.snip(e?.message)}`);
      try { await i.editReply({ content: 'Could not read the reply; run /sources again.', allowedMentions: ctx.NO_MENTIONS }); } catch { /* nothing more to say */ }
      return;
    }
    ctx.notePrompt(mid, i.channelId);
    event({ type: 'sources', iid: String(i.id), channel_id: String(i.channelId), message_id: mid });
    return;
  }
  if (name === 'queue' && ctx.ops && !project) {
```


- [ ] **Step 5: Run the tests, then the mutation**

Run: `cd tools/discord-bridge && node --test test/sources.test.js test/commands.test.js` → `# fail 0`.
Mutation (revert after): change the skip rule back to `(name === 'source' && (ops || project !== SOURCE_PROJECT))` → `/sources is registered by the agent-board project bot only` fails.

- [ ] **Step 6: Run the Verify command** → `# fail 0` (280 tests on main before this task, 288 after, about 16 s).

- [ ] **Step 7: Commit**

```bash
git add tools/discord-bridge/lib/commands.js tools/discord-bridge/test/commands.test.js tools/discord-bridge/test/sources.test.js
git commit -m "feat(bridge): register /sources on the agent-board bot"   # end the message with your harness's attribution trailer
```

```json:metadata
{"files": ["tools/discord-bridge/lib/commands.js", "tools/discord-bridge/test/commands.test.js", "tools/discord-bridge/test/sources.test.js"], "verifyCommand": "cd tools/discord-bridge && npm test", "acceptanceCriteria": ["payload: /sources on the agent-board project bot only, no options", "/sources by U1: public deferred reply, one sources event, edit op scout-src:<reply id> edits it", "/sources by U9: Not authorized + rejected event; other project bot: Not available here", "src-pg / src-rm clicks: one click event for U1, Not authorized and no event for U9", "bridge suite green"], "modelTier": "mechanical"}
```

---

## After all tasks

Tasks 1–3 touch disjoint files and can run in any order. When all three are done, run the Python suites the plan touched together, then the bridge suite:

- `python3 -m unittest board/tests/test_discover_filed.py board/tests/test_scout_list.py board/tests/test_discord_controls.py board/tests/test_improve_adapters.py board/tests/test_scout_sources.py` → `OK`
- `cd tools/discord-bridge && npm test` → `# fail 0`

The full board suite (`python3 -m unittest discover -s board/tests`) takes over 30 minutes under load: run it through `tmux-ctl run -t 2400 tests "…; echo rc=$?"` if the final review asks for it. The running board and bridges keep the code they started with: the change reaches Discord after the board server and the agent-board bridge restart, and `/sources` appears once the bridge re-registers its commands on connect.
