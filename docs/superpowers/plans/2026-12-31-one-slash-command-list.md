# One Slash-Command List Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Discord lists each slash command once, and a command acts on the project of the channel it is typed in.

**Architecture:** Only the `agent-board` ("host") bridge registers commands. It finds the project from the interaction's channel and runs the existing command code with that project's folder, allowlist and events. The board still takes each event in the project's own step, and writes every interaction answer to the host's outbox, whose bridge holds the interaction.

**Tech Stack:** Node (`node --test`, the fake client), Python 3.9 (`unittest`).

**Spec:** docs/superpowers/specs/2026-12-31-one-slash-command-list-design.md

## Global Constraints

- "Host" is the project `agent-board` (`commands.SOURCE_PROJECT`, `tc_env.HOST_PROJECT`).
- No path in `docs/superpowers/improve/protected.txt` is written.
- No test makes a real Discord call, reads a real token, or touches live state: scratch `TC_STATE` and `HOME`, the fake client.
- No interaction token is written to disk or handed to another process. A `/gauth` URL, code or result is never posted as a message.
- Typed Discord text never approves a hold.
- Python runs on 3.9 (CI).
- The repo is public: no other project's name in code, tests or commits; tests use `alpha` and `beta`.
- Do not restart, stop or signal the live board, engine, bridges or any session.
- Who may act, as the exact shape accepted: the interaction's channel, or its thread's parent, is the `channel` of exactly one folder under `discord/` whose name matches `^[A-Za-z0-9][A-Za-z0-9._-]*$`; the user id is in that folder's `access.json` `allowFrom`; and a form's or button's id names that same folder. Anything else is refused.
- Delivery of events: each is one uniquely named file, renamed into place, so two bridges may write into one folder at once; the board handles a file once. A repeated Confirm is stopped in the bridge (`ctx.consumed`).

**User decisions (already made):**
- 2026-12-31, approved: one list, on the `agent-board` bot; slash commands stop while its bridge is down.
- 2026-12-31, the lead: no user gate and no live step in this plan; the live check goes in the PR text.

**Assumptions (the planner's):**
- A channel without exactly one project has no project folder to audit in, so the refusal is a private reply and a log line for anyone, allowlisted or not.
- Another bridge refuses slash commands instead of acting on its own project: its commands stay listed when its empty registration fails, and acting would break "never another project than the channel's".
- The bridge keeps the channel of each interaction in `bridge-state.json` (`asked_in`), so a late answer finds it after a restart too.
- `/ideas` with a stale or `down` lead state keeps today's up-front answer, `no lead running for <project>`.

**Unchanged limits (not in this plan):**
- The board takes a project's events only while its session is open (the host's always). `/pause`, `/resume`, `/idea`, `/new-spec` and `/gauth` in a closed project's channel wait for the session, as they do today.
- A `claude-next` window counts as the lead for the board but not for `views.json`, so during a handoff swap the preview can offer a start where the board then restarts that lead.

## Review Focus

- A thread discord.js has not cached (`i.channel` is null): its parent is fetched, and the command still finds the project (Task 7).
- A project's bot failed to clear its commands and its `/pause` is picked in another project's channel: refused, no event (Task 7).
- The lead dies between "asked the lead" and the typed line: one message, no later "the lead didn't answer" (Task 2).
- The bridge restarts between a command and its late answer: the answer still goes to the command's channel (Task 6).
- The host bot may not post in a project's channel: the late answer is set aside and logged, not posted in `#agent-board` (Task 6).

## For the PR text

Going live (the user's or the lead's, after the merge; it does not hold the PR): restart the board and all bridges together. Then, in Discord, check that each command is listed once and that `/status` in another project's channel is about that project. An old project bridge keeps its commands listed until it restarts; an old board answers into the project's outbox.

```json:manifest
{
 "spec": "docs/superpowers/specs/2026-12-31-one-slash-command-list-design.md",
 "base": "bb2c5d3b961c00b94e5b0690734bd61c1c54fd70",
 "depends_on": [],
 "writes": [
  {
   "path": "board/discord_commands.py",
   "mode": "modify"
  },
  {
   "path": "board/discord_controls.py",
   "mode": "modify"
  },
  {
   "path": "board/discord_ideas.py",
   "mode": "modify"
  },
  {
   "path": "board/discord_views.py",
   "mode": "modify"
  },
  {
   "path": "board/server.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_discord_commands.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_discord_controls.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_discord_lead_line.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_discord_wiring.py",
   "mode": "modify"
  },
  {
   "path": "docs/ARCHITECTURE.md",
   "mode": "modify"
  },
  {
   "path": "docs/INSTALL.md",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/bridge.js",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/lib/commands.js",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/lib/projects.js",
   "mode": "create"
  },
  {
   "path": "tools/discord-bridge/test/commands.test.js",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/test/host_commands.test.js",
   "mode": "create"
  },
  {
   "path": "tools/discord-bridge/test/outbox.test.js",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/test/own_commands.test.js",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/test/projects.test.js",
   "mode": "create"
  },
  {
   "path": "tools/discord-bridge/test/roundtrip_commands.test.js",
   "mode": "create"
  }
 ],
 "reads": [
  "board/newproject.py",
  "board/sessions.py",
  "board/tc_env.py",
  "tools/discord-bridge/test/fake-client.js",
  "tools/discord-bridge/test/newproject.test.js",
  "tools/discord-bridge/test/sources.test.js"
 ],
 "produces": [
  "lib/projects.js withChannel",
  "ctx.projectsAt / ctx.forProject / ctx.consumed",
  "bridge-state.json asked_in",
  "discord_views.closed_projects",
  "discord_ideas.request_of / close",
  "discord_controls.say"
 ],
 "consumes": [],
 "tests": [
  "board/tests/test_discord_commands.py",
  "board/tests/test_discord_controls.py",
  "board/tests/test_discord_lead_line.py",
  "board/tests/test_discord_wiring.py",
  "tools/discord-bridge/test/commands.test.js",
  "tools/discord-bridge/test/host_commands.test.js",
  "tools/discord-bridge/test/outbox.test.js",
  "tools/discord-bridge/test/own_commands.test.js",
  "tools/discord-bridge/test/projects.test.js",
  "tools/discord-bridge/test/roundtrip_commands.test.js"
 ]
}
```

## Order

Tasks 1, 4, 5, 6 and 9 start at once and share no file. 2 follows 1, and 3 follows 2 (`board/discord_commands.py`, `board/server.py`). 7 follows 4, 5 and 6. 8 follows 3 and 7. Every task carries its complete change as a patch, generated from a prototype in which each task's Verify and the named mutations were run.

---

### Task 1: Answers go to the agent-board outbox

**Goal:** Every `ireply` of `board/discord_commands.py` is written to the host's outbox; the audit row stays with the project.

**Files:**
- Modify: `board/discord_commands.py`
- Test: `board/tests/test_discord_commands.py`
- Test: `board/tests/test_discord_controls.py`

**Acceptance Criteria:**
- [ ] `_ireply(iid, content, **kw)` has no folder argument and writes to `tc_env.discord_dir(tc_env.HOST_PROJECT)`
- [ ] After `/lead` and `/gauth` of project `a`, `a`'s outbox holds no `ireply`, and the audit row is in `a`'s `audit.jsonl`
- [ ] `gauth_sweep` answers both of two projects' timed-out sign-ins in the host's outbox, `private`, and audits each in its own project
- [ ] No sign-in code appears in an audit row, a log line or an op of the host's outbox

**Verify:** `python3 -m unittest discover -s board/tests -p 'test_discord_co*.py'` → exit 0, `OK`

**Steps:**

- [ ] **Step 1:** Apply the patch below. The patch changes `_ireply` and its callers, and points the tests' `ireplies()` at the host's outbox while checking that the project's has none.
- [ ] **Step 2:** Check that the tests bite, one change at a time, and undo each: write the op to the project's folder → `ireplies()` fails in every `/lead` and `/gauth` test.
- [ ] **Step 3:** Run the Verify command.
- [ ] **Step 4:** Commit only this task's files, ending with the attribution trailer your harness specifies: `git commit -m "fix(board): interaction answers go to the agent-board outbox"`.

**Patch:**

```diff
diff --git a/board/discord_commands.py b/board/discord_commands.py
index 275f40e3..71754941 100644
--- a/board/discord_commands.py
+++ b/board/discord_commands.py
@@ -1,7 +1,8 @@
-"""discord_commands: a project bot's slash, form, read and rejected events, for that bot's own project.
+"""discord_commands: the slash, form, read and rejected events of one project.
 
-handle_event() acts and audits in the project's <dir>/audit.jsonl (discord_controls calls it after reading the bot's events);
-an event that names another project is refused. The slow steps of /lead and /gauth run in a worker. Pending sign-ins live in
+The agent-board bot's bridge writes them into the folder of the project whose channel the command was typed in.
+handle_event() acts and audits in that project's <dir>/audit.jsonl (discord_controls calls it after reading the events);
+an event that names another project is refused. Answers to an interaction (`ireply`) go to the agent-board outbox. The slow steps of /lead and /gauth run in a worker. Pending sign-ins live in
 _shared/gauth-pending.json; gauth_sweep() closes the ones whose code window has passed. Test: tests/test_discord_commands.py."""
 import json
 import os
@@ -64,9 +65,10 @@ def _spawn_thread(fn):
     threading.Thread(target=fn, daemon=True).start()
 
 
-def _ireply(d, iid, content, **kw):
+def _ireply(iid, content, **kw):
+    """Answer a kept interaction. Only the process that received it can: the host's bridge, whatever the project."""
     if iid:
-        discord_feed.outbox_write(d, {"op": "ireply", "iid": str(iid), "content": _shaped(content), **kw})
+        discord_feed.outbox_write(tc_env.discord_dir(tc_env.HOST_PROJECT), {"op": "ireply", "iid": str(iid), "content": _shaped(content), **kw})
 
 
 def _pending_path():
@@ -106,7 +108,7 @@ def _worker(d, user, kind, target, iid, fn):
         result, reply, kw = "failed", f"failed ({type(e).__name__})", {}
     try:
         if reply:
-            _ireply(d, iid, reply, **kw)
+            _ireply(iid, reply, **kw)
     finally:
         discord_feed.audit_append(d, user, kind, target, result)
 
@@ -120,7 +122,7 @@ def _lead_event(d, project, user, ev, run, spawn):
     if action not in ("restart", "handoff"):
         return "ignored"
     if run is None:
-        _ireply(d, iid, "not available here")
+        _ireply(iid, "not available here")
         return "ignored"
     try:
         found = sessions.lead_pane(_tmux, project)
@@ -132,7 +134,7 @@ def _lead_event(d, project, user, ev, run, spawn):
             try:
                 _tmux("has-session", "-t", f"={project}", check=True)
             except Exception:   # noqa: BLE001 -- no session, or no tmux server: both are closed
-                _ireply(d, iid, f"the {project} session is closed; open it with `agent-board dev` and retry")
+                _ireply(iid, f"the {project} session is closed; open it with `agent-board dev` and retry")
                 return "no session"
         if found:
             argv = [ctl, "engine", "pane", "restart", found[1], "--project", project]
@@ -141,10 +143,10 @@ def _lead_event(d, project, user, ev, run, spawn):
     else:
         doc = ((_load(tc_env.shared_dir() / "views.json").get("leads") or {}).get(project) or {}).get("doc")
         if not doc:
-            _ireply(d, iid, f"no handoff doc for {project}")
+            _ireply(iid, f"no handoff doc for {project}")
             return "no handoff doc"
         if not found:
-            _ireply(d, iid, f"no lead pane for {project}")
+            _ireply(iid, f"no lead pane for {project}")
             return "no lead pane"
         argv = [ctl, "engine", "pane", "swap", found[1], "--doc", str(doc), "--project", project]
 
@@ -171,18 +173,18 @@ def _gauth_slash(d, project, user, ev, spawn):
     try:
         gauth.load_config(project)
     except gauth.GauthError as e:
-        _ireply(d, iid, str(e), private=True)
+        _ireply(iid, str(e), private=True)
         return "no config"
     except Exception as e:   # noqa: BLE001
-        _ireply(d, iid, f"gauth failed ({type(e).__name__})", private=True)
+        _ireply(iid, f"gauth failed ({type(e).__name__})", private=True)
         return "failed"
     try:
         busy = gauth.status(project) == "waiting" or project in _pending_load()
     except Exception as e:   # noqa: BLE001
-        _ireply(d, iid, f"gauth failed ({type(e).__name__})", private=True)
+        _ireply(iid, f"gauth failed ({type(e).__name__})", private=True)
         return "failed"
     if busy:
-        _ireply(d, iid, f"a /gauth for {project} is already waiting for its code", private=True)
+        _ireply(iid, f"a /gauth for {project} is already waiting for its code", private=True)
         return "busy"
     # the record exists before the worker runs: a worker that dies leaves it for the sweep to close
     _pending_update(project, lambda r: {"project": project, "user": user, "iid": str(iid or ""), "url_ts": _clock()})
@@ -226,7 +228,7 @@ def _gauth_modal(d, project, user, ev, spawn):
     iid = rec.get("iid")
     if late:
         _gauth_close(project)
-        _ireply(d, iid, f"gauth for {project} timed out; run /gauth again", private=True)
+        _ireply(iid, f"gauth for {project} timed out; run /gauth again", private=True)
         return "timed out"
     code = str(ev.get("text") or "").strip()
 
@@ -254,7 +256,7 @@ def _gauth_modal(d, project, user, ev, spawn):
 
 
 def gauth_sweep(now):
-    """Close every waiting sign-in whose code window has passed, tell its interaction on the bot of its project, audit it there."""
+    """Close every waiting sign-in whose code window has passed, tell its interaction, audit it in its project."""
     with _PEND_LOCK:
         pend = _pending_load()
     for project, rec in pend.items():
@@ -266,7 +268,7 @@ def gauth_sweep(now):
                 continue
             d = tc_env.discord_dir(project)
             _gauth_close(project)
-            _ireply(d, rec.get("iid"), f"gauth for {project} timed out; run /gauth again", private=True)
+            _ireply(rec.get("iid"), f"gauth for {project} timed out; run /gauth again", private=True)
             discord_feed.audit_append(d, str(rec.get("user") or ""), "gauth", f"{project}:gauth", "timed out")
         except Exception as e:   # noqa: BLE001 -- one bad record never stops the others
             print(f"discord_commands: gauth sweep skipped a record: {type(e).__name__}", file=sys.stderr, flush=True)
@@ -282,7 +284,7 @@ def _passed(add_line, project, line):
 
 
 def handle_event(project, d, ev, add_line, allow, run=None, spawn=None):
-    """One slash / modal / read / rejected / np_token event of the bot of `project`, whose dir is `d`: act, audit there, return the result."""
+    """One slash / modal / read / rejected / np_token event of `project`, whose dir is `d`: act, audit there, return the result."""
     user, kind = str(ev.get("user") or ""), str(ev.get("type") or "")
     what = str(ev.get("command") or ev.get("form") or ev.get("what") or "")
     target = what
@@ -304,7 +306,7 @@ def handle_event(project, d, ev, add_line, allow, run=None, spawn=None):
     elif not discord_views.known(project):
         result = "unknown project"
         if kind == "slash" and ev.get("command") in ("lead", "gauth"):
-            _ireply(d, ev.get("iid"), "unknown project")
+            _ireply(ev.get("iid"), "unknown project")
     elif kind == "slash" and ev.get("command") == "lead":
         result = _lead_event(d, project, user, ev, run, spawn)
         target = f"lead:{ev.get('action')}"
diff --git a/board/tests/test_discord_commands.py b/board/tests/test_discord_commands.py
index f8e43f3b..d0ba55ec 100644
--- a/board/tests/test_discord_commands.py
+++ b/board/tests/test_discord_commands.py
@@ -157,8 +157,11 @@ class Base(unittest.TestCase):
     def results(self):
         return [a["result"] for a in self.audit()]
 
-    def ireplies(self, d=None):
-        return [o for o in self.outbox(d) if o["op"] == "ireply"]
+    def ireplies(self):
+        """The answers to interactions: all in the agent-board outbox, none in the project's."""
+        # mutation: write them to the project's folder -> both checks fail
+        self.assertEqual([o for o in self.outbox() if o["op"] == "ireply"], [])
+        return [o for o in self.outbox(tc_env.discord_dir(tc_env.HOST_PROJECT)) if o["op"] == "ireply"]
 
     def lead(self, action="restart", user="U1", project="a", **kw):
         return {"type": "slash", "command": "lead", "action": action, "project": project, "user": user, "iid": "I1", "ts": NOW, **kw}
@@ -413,7 +416,8 @@ class Gauth(Base):
         self.g.res = ("error", f"ERROR: bad code {CODE}")
         with contextlib.redirect_stderr(err), contextlib.redirect_stdout(err):
             self.send(self.modal())
-        files = [self.pd / "audit.jsonl", self.pending_file] + list((self.pd / "outbox").glob("*.json"))
+        files = [self.pd / "audit.jsonl", self.pending_file] + list((tc_env.discord_dir(tc_env.HOST_PROJECT) / "outbox").glob("*.json"))
+        self.assertEqual(len(files), 4)
         for f in files:
             self.assertEqual(f.read_text().count(CODE), 0, f.name)
         self.assertEqual(err.getvalue().count(CODE), 0)
@@ -482,16 +486,16 @@ class Sweep(Base):
         self.assertIn(("close", "a"), self.g.calls)
         self.assertEqual(self.results()[-1], "timed out")
 
-    def test_timeout_is_answered_on_the_projects_own_bot(self):
-        # mutation: write the answer to one shared or fixed folder -> a project's outbox is empty
+    def test_timeouts_are_answered_by_the_host_and_audited_in_their_project(self):
+        # mutation: answer in the project's outbox -> the host's has none
         bd = self.project("b")
         self.seed_pending(url_ts=NOW - 601, projects=("a", "b"))
         cmds.gauth_sweep(NOW)
         self.assertEqual(self.pending(), {})
+        self.assertEqual([(r["content"], r["private"]) for r in self.ireplies()],
+                         [(f"ℹ️ gauth for {name} timed out; run /gauth again", True) for name in ("a", "b")])
+        self.assertEqual(self.outbox(bd), [])
         for name, d in (("a", self.pd), ("b", bd)):
-            (r,) = self.ireplies(d)
-            self.assertIn(f"gauth for {name} timed out", r["content"])
-            self.assertTrue(r.get("private"))
             self.assertEqual([(a["target"], a["result"]) for a in self.audit(d)], [(f"{name}:gauth", "timed out")])
 
     def test_a_fresh_gauth_is_left_alone(self):
diff --git a/board/tests/test_discord_controls.py b/board/tests/test_discord_controls.py
index 5114092b..00a766f8 100644
--- a/board/tests/test_discord_controls.py
+++ b/board/tests/test_discord_controls.py
@@ -517,6 +517,11 @@ class ProjectBotLeadGauthTest(Base):
         self.runs.append(argv)
         return "restarted p: pane %5"
 
+    def answers(self):
+        """The interaction answers: the agent-board bridge received the command, so they are in its outbox."""
+        box = tc_env.discord_dir(tc_env.HOST_PROJECT) / "outbox"
+        return [json.loads(f.read_text())["content"] for f in sorted(box.glob("*.json"))]
+
     def slash(self, name="1.json", **ev):
         self.event(name, {"type": "slash", "user": "U1", "iid": "I1", "ts": 1, "project": "p", **ev})
 
@@ -531,7 +536,7 @@ class ProjectBotLeadGauthTest(Base):
         self.slash(command="lead", action="restart")
         dc.step("p", self.rec(), 100.0, Runner(), self.add, lead_run=self.lead_run, spawn=lambda f: f())
         self.assertEqual(self.runs, [[str(dc.BIN / "tmux-ctl"), "engine", "pane", "restart", "%5", "--project", "p"]])
-        self.assertEqual([o["content"] for o in self.ops() if o["op"] == "ireply"], ["ℹ️ restarted p: pane %5"])
+        self.assertEqual((self.answers(), self.ops()), (["ℹ️ restarted p: pane %5"], []))
         self.assertEqual((self.audit()[-1]["target"], self.audit()[-1]["result"]), ("p:lead:restart", "restarted"))
 
     def test_lead_falls_back_to_run_without_a_lead_runner(self):
@@ -540,7 +545,7 @@ class ProjectBotLeadGauthTest(Base):
         r = Runner(approve="restarted p")
         dc.step("p", self.rec(), 100.0, r, self.add, spawn=lambda f: f())
         self.assertEqual(r.calls, [[str(dc.BIN / "tmux-ctl"), "engine", "pane", "restart", "%5", "--project", "p"]])
-        self.assertNotIn("not available here", [o.get("content") for o in self.ops()])
+        self.assertEqual(self.answers(), ["ℹ️ restarted p"])
 
     def test_gauth_slash_reaches_the_spawn_seam(self):
         self.slash(command="gauth")
```

```json:metadata
{"files": ["board/discord_commands.py", "board/tests/test_discord_commands.py", "board/tests/test_discord_controls.py"], "verifyCommand": "python3 -m unittest discover -s board/tests -p 'test_discord_co*.py'", "acceptanceCriteria": ["`_ireply(iid, content, **kw)` has no folder argument and writes to `tc_env.discord_dir(tc_env.HOST_PROJECT)`", "After `/lead` and `/gauth` of project `a`, `a`'s outbox holds no `ireply`, and the audit row is in `a`'s `audit.jsonl`", "`gauth_sweep` answers both of two projects' timed-out sign-ins in the host's outbox, `private`, and audits each in its own project", "No sign-in code appears in an audit row, a log line or an op of the host's outbox"], "modelTier": "mechanical"}
```

---

### Task 2: /ideas that is not sent says so once

**Goal:** When `/ideas` fails after the "asked the lead" answer, the user gets one message in the project's channel, and the request is closed and audited.

**Files:**
- Modify: `board/discord_commands.py`
- Modify: `board/discord_controls.py`
- Modify: `board/discord_ideas.py`
- Modify: `board/server.py`
- Test: `board/tests/test_discord_commands.py`
- Test: `board/tests/test_discord_lead_line.py`

**Acceptance Criteria:**
- [ ] No lead running: one post `ℹ️ no lead is running, so /ideas was not sent; start one with `/lead restart`, then run /ideas again`; no text quotes the `[Discord] /ideas … tmux-ctl …` line
- [ ] `add_line` raises, or the request cannot be stored: one post that it was not sent and what to do; the audit result is `failed`
- [ ] A line queued for a lead that is gone before it was typed: the same message as with no lead, and one audit row `ideas:<project>` / `no lead running`
- [ ] In each case the request is closed, and `discord_ideas.expire` posts nothing later
- [ ] Every other refused line keeps its text `no lead is running; not passed on: <line>`

**Verify:** `python3 -m unittest discover -s board/tests -p 'test_discord_[cil]*.py'` → exit 0, `OK`

**Steps:**

- [ ] **Step 1:** Apply the patch below. `refuse()` knows an `/ideas` line by `discord_ideas.request_of(line)`; `say(project, text)` is the posting half of the old `refuse()`; `_ideas()` in `discord_commands.py` catches what `request()` raises.
- [ ] **Step 2:** Check that the tests bite, one change at a time, and undo each: audit in `refuse()` whatever `held` is → two rows; drop `held=True` in `deliver_comments` → no row; do not close the request in `refuse()` → `expire` posts a second message.
- [ ] **Step 3:** Run the Verify command.
- [ ] **Step 4:** Commit only this task's files, ending with the attribution trailer your harness specifies: `git commit -m "fix(board): /ideas that is not sent says so once"`.

**Patch:**

```diff
diff --git a/board/discord_commands.py b/board/discord_commands.py
index 71754941..834573dd 100644
--- a/board/discord_commands.py
+++ b/board/discord_commands.py
@@ -283,6 +283,19 @@ def _passed(add_line, project, line):
     return True
 
 
+def _ideas(project, add_line):
+    """/ideas: the user was told "asked the lead", so a request that fails is told too, once. With no lead running the
+    refusal (discord_controls.refuse) has told them."""
+    try:
+        result = discord_ideas.request(project, project, lambda p, line: _passed(add_line, p, line), time.time())
+    except Exception as e:   # noqa: BLE001 -- request() has closed it
+        print(f"discord_commands: /ideas failed ({project}): {type(e).__name__}", file=sys.stderr, flush=True)
+        result = "failed"
+    if result not in ("asked", "no lead running"):
+        discord_controls.say(project, discord_controls.IDEAS_FAILED)
+    return result
+
+
 def handle_event(project, d, ev, add_line, allow, run=None, spawn=None):
     """One slash / modal / read / rejected / np_token event of `project`, whose dir is `d`: act, audit there, return the result."""
     user, kind = str(ev.get("user") or ""), str(ev.get("type") or "")
@@ -300,7 +313,7 @@ def handle_event(project, d, ev, add_line, allow, run=None, spawn=None):
     elif kind == "read":
         result = "answered"
     elif kind == "slash" and ev.get("command") == "ideas":
-        result = discord_ideas.request(project, project, lambda p, line: _passed(add_line, p, line), time.time())
+        result = _ideas(project, add_line)
         discord_feed.audit_append(d, user, kind, f"ideas:{ev.get('project') or 'all'}", result)
         return result
     elif not discord_views.known(project):
diff --git a/board/discord_controls.py b/board/discord_controls.py
index 16719127..703d04d9 100644
--- a/board/discord_controls.py
+++ b/board/discord_controls.py
@@ -46,11 +46,31 @@ class NoLead(RuntimeError):
         super().__init__("no lead is running")
 
 
-def refuse(project, line):
-    """The reply for a line that is not passed on, in the project's home channel. A failed post is logged, never raised."""
+IDEAS_NO_LEAD = "no lead is running, so /ideas was not sent; start one with `/lead restart`, then run /ideas again"
+IDEAS_FAILED = "/ideas was not sent: the board could not pass it to the lead; run it again, or ask the lead in this channel"
+
+
+def refuse(project, line, held=False):
+    """The reply for a line that is not passed on. An /ideas line is the board's own text: it is not quoted, and its request
+    is closed. `held`: the line had waited for a lead that is gone, after its event was audited, so /ideas gets its row here."""
+    rid = discord_ideas.request_of(line)
+    if rid is None:
+        say(project, f"no lead is running; not passed on: {line}")
+        return
+    say(project, IDEAS_NO_LEAD)
+    try:
+        discord_ideas.close(rid)
+        if held:
+            discord_feed.audit_append(tc_env.discord_dir(project), "", "ideas", f"ideas:{project}", "no lead running")
+    except Exception as e:  # noqa: BLE001
+        print(f"discord_controls: /ideas request not closed ({project}): {type(e).__name__}", file=sys.stderr, flush=True)
+
+
+def say(project, text):
+    """One line in the project's home channel. A failed post is logged, never raised."""
     try:
         d = tc_env.discord_dir(project)
-        r = discord_shape.fit(f"no lead is running; not passed on: {line}", "info")
+        r = discord_shape.fit(text, "info")
         op = {"op": "post", "tier": "progress", "mention_user": False, "text": r["body"]}
         if r["files"]:
             tmp = Path(d) / "tmp"
diff --git a/board/discord_ideas.py b/board/discord_ideas.py
index 1cd0edf7..9d1af13a 100644
--- a/board/discord_ideas.py
+++ b/board/discord_ideas.py
@@ -93,7 +93,16 @@ def _valid_bridge(bridge):
     return (isinstance(bridge, str) and PROJECT_RE.match(bridge) is not None and tc_env.discord_dir(bridge).is_dir())
 
 
-def _close(rid):
+REQUEST_LINE_RE = re.compile(r"^\[Discord\] /ideas ([0-9a-f]{8}): ")   # the line request() makes for the lead
+
+
+def request_of(line):
+    """The request id of an /ideas line, else None."""
+    m = REQUEST_LINE_RE.match(str(line))
+    return m[1] if m else None
+
+
+def close(rid):
     with _locked() as d:
         rf = d / f"req-{rid}.json"
         r = _read(rf)
@@ -117,10 +126,10 @@ def request(project, bridge, add_line, now):
         passed = add_line(project, f"[Discord] /ideas {rid}: group the open ideas of {project}, "
                                    "then run tmux-ctl discord ideas-post with the groups JSON")
     except Exception:
-        _close(rid)
+        close(rid)
         raise
     if passed is False:
-        _close(rid)
+        close(rid)
         return "no lead running"
     return "asked"
 
diff --git a/board/server.py b/board/server.py
index 955a61cd..ea01e007 100644
--- a/board/server.py
+++ b/board/server.py
@@ -315,7 +315,7 @@ def deliver_comments(sessions):
         lead = next((w["panes"][0] for w in s["windows"] if w["name"] == "claude" and w["panes"]), None)
         if (lead is None or lead["kind"] != "claude") and tc_env.desk_on(s["name"]):   # the lead it was queued for is gone
             for line in COMMENTS.drop_discord(s["name"]):
-                discord_controls.refuse(s["name"], line)
+                discord_controls.refuse(s["name"], line, held=True)
         for w in s["windows"]:
             if w["name"] == "claude" and w["panes"]:
                 p = w["panes"][0]
diff --git a/board/tests/test_discord_commands.py b/board/tests/test_discord_commands.py
index d0ba55ec..eb81bc5e 100644
--- a/board/tests/test_discord_commands.py
+++ b/board/tests/test_discord_commands.py
@@ -186,6 +186,10 @@ class Base(unittest.TestCase):
         self.pending_file.parent.mkdir(parents=True, exist_ok=True)
         self.pending_file.write_text(json.dumps({p: {"project": p, "user": user, "iid": "I2", "url_ts": url_ts} for p in projects}))
 
+    def requests(self):
+        """The states of the /ideas requests."""
+        return [json.loads(f.read_text())["state"] for f in (tc_env.shared_dir() / "ideas").glob("req-*.json")]
+
     def ctl(self, *rest):
         return [str(cmds.discord_dialogs.BIN / "tmux-ctl"), "engine", "pane", *rest]
 
@@ -563,6 +567,33 @@ class Commands(Base):
         self.assertEqual(cmds.discord_ideas.expire(NOW * 2), 0)
         self.assertEqual(self.outbox(), [])
 
+    def test_ideas_refused_by_the_board_is_told_once_without_the_line(self):
+        # mutation: quote the line in refuse() -> the text holds "tmux-ctl"; audit there whatever `held` -> two rows
+        def refused(p, t):
+            dc.refuse(p, t)
+            raise dc.NoLead()
+        self.send(self.slash("ideas", bridge="a"), add=refused)
+        self.assertEqual([o["text"] for o in self.outbox()],
+                         ["ℹ️ no lead is running, so /ideas was not sent; start one with `/lead restart`, then run /ideas again"])
+        self.assertEqual([(a["user"], a["target"], a["result"]) for a in self.audit()], [("U1", "ideas:a", "no lead running")])
+        self.assertEqual((self.requests(), cmds.discord_ideas.expire(NOW * 2)), (["closed"], 0))
+
+    def test_ideas_that_fails_is_told_closed_and_audited(self):
+        # mutation: drop the except in _ideas -> no post and no audit row
+        def broken(p, t):
+            raise OSError("disk gone")
+        with contextlib.redirect_stderr(io.StringIO()):
+            self.send(self.slash("ideas", bridge="a"), add=broken)
+        self.assertEqual([o["text"] for o in self.outbox()],
+                         ["ℹ️ /ideas was not sent: the board could not pass it to the lead; run it again, or ask the lead in this channel"])
+        self.assertEqual([(a["target"], a["result"]) for a in self.audit()], [("ideas:a", "failed")])
+        self.assertEqual((self.requests(), cmds.discord_ideas.expire(NOW * 2)), (["closed"], 0))
+
+    def test_ideas_that_cannot_be_stored_is_told_and_audited(self):
+        with mock.patch.object(cmds.discord_ideas, "_write", side_effect=OSError("disk full")), contextlib.redirect_stderr(io.StringIO()):
+            self.send(self.slash("ideas", bridge="a"))
+        self.assertEqual((len(self.outbox()), self.results(), self.lines), (1, ["failed"], []))
+
     def test_a_failing_handler_never_stops_the_step(self):
         # mutation: drop the try around handle_event -> the first event's error ends the step
         def add(p, t):
diff --git a/board/tests/test_discord_lead_line.py b/board/tests/test_discord_lead_line.py
index fbfb4ae4..a085e85a 100644
--- a/board/tests/test_discord_lead_line.py
+++ b/board/tests/test_discord_lead_line.py
@@ -27,7 +27,7 @@ class Base(unittest.TestCase):
     def setUp(self):
         tmp = tempfile.TemporaryDirectory()
         self.addCleanup(tmp.cleanup)
-        env = mock.patch.dict(os.environ, {"TC_STATE": tmp.name, "TC_ENGINE_DIR": tmp.name})   # questions.tick reads no real database
+        env = mock.patch.dict(os.environ, {"TC_STATE": tmp.name, "TC_ENGINE_DIR": tmp.name, "TC_IDEAS_DIR": tmp.name})   # questions.tick reads no real database
         env.start()
         self.addCleanup(env.stop)
         os.environ.pop("TC_DESK", None)
@@ -100,6 +100,18 @@ class Held(Base):
             self.assertEqual(self.pending(), ["[Board] not from Discord"])
         self.assertEqual([p["text"] for p in self.replies()], [f"ℹ️ no lead is running; not passed on: {LINE}"])
 
+    def test_a_held_ideas_line_is_told_closed_and_audited_when_the_lead_is_gone(self):
+        # mutation: drop held=True in deliver_comments -> no audit row; leave the request open -> expire posts a second message
+        self.command = CLAUDE
+        self.assertEqual(dc.discord_ideas.request("p", "p", server.discord_line, 100.0), "asked")
+        for _ in range(2):
+            server.deliver_comments(self.sessions("shell"))
+        self.assertEqual([p["text"] for p in self.replies()],
+                         ["ℹ️ no lead is running, so /ideas was not sent; start one with `/lead restart`, then run /ideas again"])
+        self.assertEqual(dc.discord_ideas.expire(10_000.0), 0)
+        rows = [json.loads(x) for x in (self.d / "audit.jsonl").read_text().splitlines()]
+        self.assertEqual([(r["target"], r["result"]) for r in rows], [("ideas:p", "no lead running")])
+
     def test_a_held_line_stays_for_a_lead_that_is_busy_and_with_the_desk_off(self):
         self.command = CLAUDE
         server.discord_line("p", LINE)
```

```json:metadata
{"files": ["board/discord_commands.py", "board/discord_controls.py", "board/discord_ideas.py", "board/server.py", "board/tests/test_discord_commands.py", "board/tests/test_discord_lead_line.py"], "verifyCommand": "python3 -m unittest discover -s board/tests -p 'test_discord_[cil]*.py'", "acceptanceCriteria": ["No lead running: one post `ℹ️ no lead is running, so /ideas was not sent; start one with `/lead restart`, then run /ideas again`; no text quotes the `[Discord] /ideas … tmux-ctl …` line", "`add_line` raises, or the request cannot be stored: one post that it was not sent and what to do; the audit result is `failed`", "A line queued for a lead that is gone before it was typed: the same message as with no lead, and one audit row `ideas:<project>` / `no lead running`", "In each case the request is closed, and `discord_ideas.expire` posts nothing later", "Every other refused line keeps its text `no lead is running; not passed on: <line>`"], "modelTier": "mechanical"}
```

---

### Task 3: Every closed project is in the views

**Goal:** `views.json` marks each project that has a home channel and no open session as `closed`, not only the host.

**Files:**
- Modify: `board/discord_views.py`
- Modify: `board/server.py`
- Test: `board/tests/test_discord_wiring.py`

**Acceptance Criteria:**
- [ ] `discord_views.closed_projects(records)` names the folders under `discord/` with a channel that `records` does not name; a folder starting with `_` or without a channel is never in it
- [ ] A closed project has `status` `**q** · session closed` and `approvals.closed` true, and loses both when its session opens
- [ ] The controls step still serves only open projects and the host (`sessionless_host` is unchanged)

**Verify:** `python3 -m unittest discover -s board/tests -p 'test_discord_[vw]*.py'` → exit 0, `OK`

**Steps:**

- [ ] **Step 1:** Apply the patch below. `closed_projects()` lists the folders; `shared_tick` passes it in place of the host alone.
- [ ] **Step 2:** Check that the tests bite, one change at a time, and undo each: pass `closed=()` or only the host → `test_every_closed_project_with_a_channel_is_in_the_views` fails.
- [ ] **Step 3:** Run the Verify command.
- [ ] **Step 4:** Commit only this task's files, ending with the attribution trailer your harness specifies: `git commit -m "feat(board): the views mark every closed project"`.

**Patch:**

```diff
diff --git a/board/discord_views.py b/board/discord_views.py
index 3bf6d7cd..0841ac88 100644
--- a/board/discord_views.py
+++ b/board/discord_views.py
@@ -209,6 +209,16 @@ def _leads(lead_info, now, holder_panes, handoffs):
     return out
 
 
+def closed_projects(records):
+    """The projects with a home channel that `records` (the open sessions) does not name, by name."""
+    seen = {r.get("project") for r in records if isinstance(r, dict)}
+    try:
+        names = sorted(p.name for p in (tc_env.agent_base() / "discord").iterdir())
+    except OSError:
+        return []
+    return [n for n in names if n not in seen and PROJECT_RE.match(n) and discord_feed.channel_of(n)]
+
+
 def _build(records, tasks_by_project, now, lead_info, holder_panes, handoffs, closed):
     listed = _listed(records)
     tasks_by_project = tasks_by_project or {}
@@ -237,7 +247,7 @@ def _build(records, tasks_by_project, now, lead_info, holder_panes, handoffs, cl
 
 def write(records, tasks_by_project, now, lead_info=None, holder_panes=None, handoffs=None, closed=()):
     """Write _shared/views.json; False, writing nothing, when another writer holds the lock.
-    `closed`: projects served without a session; each with a channel gets a status line and an approvals entry."""
+    `closed`: projects without a session (closed_projects); each with a channel gets a status line and an approvals entry."""
     d = tc_env.ensure_shared_dir()
     with open(d / "views.lock", "w") as lock:
         try:
diff --git a/board/server.py b/board/server.py
index ea01e007..ce3df15a 100644
--- a/board/server.py
+++ b/board/server.py
@@ -656,9 +656,8 @@ def shared_tick(records, tasks_by_project, now, lead_info):
         tasks_by_project.setdefault(p, [])   # a project whose lead list could not be read still appears
 
     def views():
-        host = sessionless_host(records)
         discord_views.write(records, tasks_by_project, now, lead_info=lead_info, holder_panes=discord_leads,
-                            closed=(host,) if host else ())
+                            closed=discord_views.closed_projects(records))
 
     for what, job in (
             ("views", views),
diff --git a/board/tests/test_discord_wiring.py b/board/tests/test_discord_wiring.py
index 1b8bae9a..f627a10b 100644
--- a/board/tests/test_discord_wiring.py
+++ b/board/tests/test_discord_wiring.py
@@ -464,6 +464,23 @@ class SharedTickTest(Base):
         self.assertEqual(list(self.views()["leads"]), ["p"])
         self.assertFalse((tc_env.agent_base() / "discord" / "_ops").exists())   # old ops folder
 
+    def test_every_closed_project_with_a_channel_is_in_the_views(self):
+        # mutation: pass only sessionless_host() as `closed` -> "q" is missing
+        home = Path(self.tmp.name) / "home"
+        for patcher in (mock.patch.dict(os.environ, {"HOME": str(home)}), mock.patch.object(server, "HOME", home)):
+            patcher.start()
+            self.addCleanup(patcher.stop)
+        for p in ("p", "q"):
+            self.configure(p)
+        self.configure("nochan", channel="")
+        self.configure("_spare")
+        server.feed_tick([rec("p")], 1000.0, live=[], limits={})
+        v = self.views()
+        self.assertEqual({p for p, a in v["approvals"].items() if a.get("closed")}, {"q"})
+        self.assertEqual((v["status"]["q"], v["projects"]), ("**q** · session closed", ["p"]))
+        server.feed_tick([rec("p"), rec("q")], 1001.0, live=[], limits={})
+        self.assertNotIn("closed", self.views()["approvals"]["q"])
+
     def test_a_closed_host_is_in_the_views_only_while_it_has_no_session(self):
         # mutation: drop `closed` in shared_tick -> fails
         home = Path(self.tmp.name) / "home"
```

```json:metadata
{"files": ["board/discord_views.py", "board/server.py", "board/tests/test_discord_wiring.py"], "verifyCommand": "python3 -m unittest discover -s board/tests -p 'test_discord_[vw]*.py'", "acceptanceCriteria": ["`discord_views.closed_projects(records)` names the folders under `discord/` with a channel that `records` does not name; a folder starting with `_` or without a channel is never in it", "A closed project has `status` `**q** · session closed` and `approvals.closed` true, and loses both when its session opens", "The controls step still serves only open projects and the host (`sessionless_host` is unchanged)"], "modelTier": "mechanical"}
```

---

### Task 4: Find the project of a channel

**Goal:** `lib/projects.js` `withChannel(root, channel)` names the project folders whose `bridge.json` claims a channel.

**Files:**
- Create: `tools/discord-bridge/lib/projects.js`
- Create: `tools/discord-bridge/test/projects.test.js`

**Acceptance Criteria:**
- [ ] Returns every claiming name, sorted: `[]` for none, two names for two claims
- [ ] Reads the files at each call: a folder added later is found
- [ ] Folders starting with `_`, unreadable `bridge.json` files and empty channels never match; a missing channel id matches nothing

**Verify:** `node --test --test-reporter=tap tools/discord-bridge/test/projects.test.js` → exit 0, `# fail 0`

**Steps:**

- [ ] **Step 1:** Apply the patch below. Two new files.
- [ ] **Step 2:** Check that the tests bite, one change at a time, and undo each: drop the `PROJECT_RE` filter → `_spare` is named; drop the empty-id check → folders without a channel match.
- [ ] **Step 3:** Run the Verify command.
- [ ] **Step 4:** Commit only this task's files, ending with the attribution trailer your harness specifies: `git commit -m "feat(bridge): find the project of a channel"`.

**Patch:**

```diff
diff --git a/tools/discord-bridge/lib/projects.js b/tools/discord-bridge/lib/projects.js
new file mode 100644
index 00000000..e9c97fed
--- /dev/null
+++ b/tools/discord-bridge/lib/projects.js
@@ -0,0 +1,20 @@
+'use strict';
+// Which project a Discord channel belongs to. withChannel(root, channel) -> the names of the project folders under `root`
+// (the discord/ folder) whose bridge.json `channel` is that id. Read from disk at every call: a project added by
+// /new-project counts at once. More than one name is the caller's to refuse, never to pick from.
+const fs = require('node:fs');
+const path = require('node:path');
+
+const PROJECT_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/; // board/discord_views.py PROJECT_RE: no folder starting with "_"
+
+function withChannel(root, channel) {
+  const id = String(channel ?? '');
+  if (!id) return [];
+  let names;
+  try { names = fs.readdirSync(root); } catch { return []; }
+  return names.filter((n) => PROJECT_RE.test(n)).sort().filter((n) => {
+    try { return String(JSON.parse(fs.readFileSync(path.join(root, n, 'bridge.json'), 'utf8')).channel ?? '') === id; } catch { return false; }
+  });
+}
+
+module.exports = { withChannel };
diff --git a/tools/discord-bridge/test/projects.test.js b/tools/discord-bridge/test/projects.test.js
new file mode 100644
index 00000000..d9ce8d1f
--- /dev/null
+++ b/tools/discord-bridge/test/projects.test.js
@@ -0,0 +1,50 @@
+'use strict';
+// lib/projects.js: the project folders that claim a channel.
+const test = require('node:test');
+const assert = require('node:assert');
+const fs = require('node:fs');
+const os = require('node:os');
+const path = require('node:path');
+const { withChannel } = require('../lib/projects');
+
+function root(t, folders) {
+  const r = fs.mkdtempSync(path.join(os.tmpdir(), 'dbp-'));
+  t.after(() => fs.rmSync(r, { recursive: true, force: true }));
+  for (const [name, bridge] of Object.entries(folders)) {
+    fs.mkdirSync(path.join(r, name));
+    if (bridge !== null) fs.writeFileSync(path.join(r, name, 'bridge.json'), typeof bridge === 'string' ? bridge : JSON.stringify(bridge));
+  }
+  return r;
+}
+
+test('the folder whose bridge.json names the channel, whatever its type', (t) => {
+  const r = root(t, { alpha: { channel: '11' }, 'be.ta-2': { channel: 22 } });
+  assert.deepStrictEqual([withChannel(r, '11'), withChannel(r, '22'), withChannel(r, '33')], [['alpha'], ['be.ta-2'], []]);
+});
+
+test('a folder added later is found by the next call', (t) => {
+  // mutation: read the folders once and keep them -> the second call finds nothing
+  const r = root(t, { alpha: { channel: '11' } });
+  assert.deepStrictEqual(withChannel(r, '22'), []);
+  fs.mkdirSync(path.join(r, 'beta'));
+  fs.writeFileSync(path.join(r, 'beta', 'bridge.json'), JSON.stringify({ channel: '22' }));
+  assert.deepStrictEqual(withChannel(r, '22'), ['beta']);
+});
+
+test('two folders with the channel are both named', (t) => {
+  const r = root(t, { beta: { channel: '11' }, alpha: { channel: '11' } });
+  assert.deepStrictEqual(withChannel(r, '11'), ['alpha', 'beta']);
+});
+
+test('shared folders are no projects', (t) => {
+  // mutation: drop the PROJECT_RE filter -> _spare is named
+  const r = root(t, { _spare: { channel: '11' } });
+  assert.deepStrictEqual(withChannel(r, '11'), []);
+});
+
+test('a folder without a readable channel never matches, and no channel matches nothing', (t) => {
+  // mutation: drop the empty-id check -> the folders without a channel match a missing id
+  const r = root(t, { a: {}, b: null, c: 'not json', d: 'null', e: { channel: '' } });
+  for (const id of [undefined, null, '', '11']) assert.deepStrictEqual(withChannel(r, id), [], String(id));
+  assert.deepStrictEqual(withChannel(path.join(r, 'gone'), '11'), []);
+});
```

```json:metadata
{"files": ["tools/discord-bridge/lib/projects.js", "tools/discord-bridge/test/projects.test.js"], "verifyCommand": "node --test --test-reporter=tap tools/discord-bridge/test/projects.test.js", "acceptanceCriteria": ["Returns every claiming name, sorted: `[]` for none, two names for two claims", "Reads the files at each call: a folder added later is found", "Folders starting with `_`, unreadable `bridge.json` files and empty channels never match; a missing channel id matches nothing"], "modelTier": "mechanical"}
```

---

### Task 5: /lead restart offers a start

**Goal:** With the session open and no lead pane, the `/lead restart` preview offers to start a new lead, with Confirm and Cancel.

**Files:**
- Modify: `tools/discord-bridge/lib/commands.js`
- Test: `tools/discord-bridge/test/commands.test.js`

**Acceptance Criteria:**
- [ ] No pane, or no `leads` entry: `beta has no lead; start a new one in its session` with Confirm and Cancel; Confirm writes the same `lead`/`restart` event as before, once
- [ ] A lead pane without a session id is still refused: `cannot restart alpha: no session id`
- [ ] A closed session is still answered with the closed text, before the preview

**Verify:** `node --test --test-reporter=tap tools/discord-bridge/test/commands.test.js tools/discord-bridge/test/own_commands.test.js` → exit 0, `# fail 0`

**Steps:**

- [ ] **Step 1:** Apply the patch below. Only `leadPreview` changes. The board already starts a lead for this event (`_lead_event`), so there is no board change.
- [ ] **Step 2:** Check that the tests bite, one change at a time, and undo each: keep the `no lead pane` refusal → the test finds no buttons.
- [ ] **Step 3:** Run the Verify command.
- [ ] **Step 4:** Commit only this task's files, ending with the attribution trailer your harness specifies: `git commit -m "feat(bridge): /lead restart offers a start when no lead runs"`.

**Patch:**

```diff
diff --git a/tools/discord-bridge/lib/commands.js b/tools/discord-bridge/lib/commands.js
index 2ca20330..cbd1fcd1 100644
--- a/tools/discord-bridge/lib/commands.js
+++ b/tools/discord-bridge/lib/commands.js
@@ -95,12 +95,13 @@ function leadStatus(l) {
   ].join('\n');
 }
 
-// restart|handoff: a private preview with Confirm and Cancel, or why it cannot be done.
+// restart|handoff: a private preview with Confirm and Cancel, or why it cannot be done. A restart with no lead pane offers a
+// start: the board's _lead_event runs `engine pane start --role lead` for it.
 async function leadPreview(i, ctx, action, project, l) {
-  const miss = action === 'restart' ? (!l.pane ? 'no lead pane' : !l.session_id ? 'no session id' : null) : (!l.doc ? 'no handoff doc' : null);
+  const miss = action === 'restart' ? (l.pane && !l.session_id ? 'no session id' : null) : (!l.doc ? 'no handoff doc' : null);
   if (miss) { await ctx.answer(i, `cannot ${action} ${project}: ${miss}`); return; }
-  const text = action === 'restart'
-    ? `restart the ${project} lead in window ${l.window} with --resume ${l.session_id}${l.state && l.state !== 'idle' ? `; it is ${l.state} right now` : ''}`
+  const text = action === 'restart' && !l.pane ? `${project} has no lead; start a new one in its session`
+    : action === 'restart' ? `restart the ${project} lead in window ${l.window} with --resume ${l.session_id}${l.state && l.state !== 'idle' ? `; it is ${l.state} right now` : ''}`
     : `start a fresh lead from ${base(l.doc)}, written ${Math.round((l.doc_age_s ?? 0) / 60)} min ago`;
   const ms = ctx.now();
   await ctx.answer(i, text, [{ type: 1, components: [btn(3, 'Confirm', `ab:lead:${action}:${project}:${ms}`), btn(2, 'Cancel', `ab:lead:cancel:${project}:${ms}`)] }]);
diff --git a/tools/discord-bridge/test/commands.test.js b/tools/discord-bridge/test/commands.test.js
index 7ab193df..e79d1306 100644
--- a/tools/discord-bridge/test/commands.test.js
+++ b/tools/discord-bridge/test/commands.test.js
@@ -380,8 +380,6 @@ test('/lead handoff: preview names the doc and its age', async () => {
 
 test('/lead restart|handoff with a missing field: cannot <action> <p>, no buttons', async () => {
   const s = setup({ project: 'beta' });
-  const a = await s.run(fakeCommand({ name: 'lead', options: { action: 'restart', project: 'beta' } }));
-  assert.deepStrictEqual([reply0(a).content, reply0(a).components], ['cannot restart beta: no lead pane', undefined]);
   const noSess = setup({ views: { ...VIEWS, leads: { alpha: { ...VIEWS.leads.alpha, session_id: null } } } });
   const b = await noSess.run(fakeCommand({ name: 'lead', options: { action: 'restart', project: 'alpha' } }));
   assert.strictEqual(reply0(b).content, 'cannot restart alpha: no session id');
@@ -390,6 +388,19 @@ test('/lead restart|handoff with a missing field: cannot <action> <p>, no button
   assert.ok(!reply0(c).components);
 });
 
+test('/lead restart with the session open and no lead pane offers a start; Confirm writes the restart event once', async () => {
+  // mutation: keep the "no lead pane" refusal -> no buttons
+  for (const leads of [VIEWS.leads, {}]) { // an entry without a pane, and no entry at all
+    const s = setup({ project: 'beta', views: { ...VIEWS, leads } });
+    const a = await s.run(fakeCommand({ name: 'lead', options: { action: 'restart' } }));
+    assert.deepStrictEqual([reply0(a).content, reply0(a).flags], ['beta has no lead; start a new one in its session', 64]);
+    assert.deepStrictEqual(btns(reply0(a)).map((b) => b.label), ['Confirm', 'Cancel']);
+    assert.deepStrictEqual(s.events(), []);
+    for (const id of ['iid-a', 'iid-b']) await s.run(fakeInteraction({ customId: btns(reply0(a))[0].custom_id, user: 'U1', ephemeral: true, id }));
+    assert.deepStrictEqual(evShape(s), [{ type: 'slash', command: 'lead', action: 'restart', project: 'beta', user: 'U1', iid: 'iid-a' }]);
+  }
+});
+
 test('/lead Cancel answers cancelled and writes no event', async () => {
   const s = setup();
   const i = await s.run(fakeInteraction({ customId: 'ab:lead:cancel:alpha:1700000000000', user: 'U1', ephemeral: true }));
```

```json:metadata
{"files": ["tools/discord-bridge/lib/commands.js", "tools/discord-bridge/test/commands.test.js"], "verifyCommand": "node --test --test-reporter=tap tools/discord-bridge/test/commands.test.js tools/discord-bridge/test/own_commands.test.js", "acceptanceCriteria": ["No pane, or no `leads` entry: `beta has no lead; start a new one in its session` with Confirm and Cancel; Confirm writes the same `lead`/`restart` event as before, once", "A lead pane without a session id is still refused: `cannot restart alpha: no session id`", "A closed session is still answered with the closed text, before the preview"], "modelTier": "mechanical"}
```

---

### Task 6: A late answer goes to its own channel

**Goal:** An `ireply` more than 14 minutes old is posted in the channel the command was typed in, not in the host's home channel.

**Files:**
- Modify: `tools/discord-bridge/bridge.js`
- Test: `tools/discord-bridge/test/outbox.test.js`

**Acceptance Criteria:**
- [ ] `keep(i)` records `st.asked_in[<interaction id>] = <channel id>` (the newest 200): an id, never a token
- [ ] The channel is known after the kept entry was dropped, and after a bridge restart
- [ ] An archived thread is opened again for the post
- [ ] A private answer is still dropped; a post Discord refuses ends in `outbox/failed` and is never sent to the home channel
- [ ] An interaction id the bridge never saw still goes to the home channel, as now

**Verify:** `node --test --test-reporter=tap tools/discord-bridge/test/outbox.test.js tools/discord-bridge/test/bridge.test.js` → exit 0, `# fail 0`

**Steps:**

- [ ] **Step 1:** Apply the patch below. `keep` and the last lines of `opIreply` change.
- [ ] **Step 2:** Check that the tests bite, one change at a time, and undo each: read the channel from the kept entry → the answers after the drop and the restart land in `C1`.
- [ ] **Step 3:** Run the Verify command.
- [ ] **Step 4:** Commit only this task's files, ending with the attribution trailer your harness specifies: `git commit -m "fix(bridge): a late answer goes to the channel it was asked in"`.

**Patch:**

```diff
diff --git a/tools/discord-bridge/bridge.js b/tools/discord-bridge/bridge.js
index 16cf6a19..895a1f5a 100644
--- a/tools/discord-bridge/bridge.js
+++ b/tools/discord-bridge/bridge.js
@@ -144,6 +144,7 @@ function createBridge({ dir, client, log = () => {}, now = Date.now, sleep = (ms
   st.liveness ||= { target: null, shown: null, added: null, bot_after: [] };
   st.own_sent ||= [];
   st.source_prompts ||= {}; // 'scout-src:<message id>' -> {id, channel}: the /source replies, so an edit op reaches them in any channel
+  st.asked_in ||= {}; // interaction id -> the channel it came from (the newest 200): a late ireply is posted there
   st.home_last_id ||= null; // the newest home-channel message id seen (any author): a reconnect catches up after it
   st.missed_sent ||= []; // ids already written as a `missed` event (the newest 200)
   st.desk_msgs ||= {}; // Discord message id -> desk card id (the newest 200): a reply to a card names it to the engine
@@ -854,6 +855,7 @@ function createBridge({ dir, client, log = () => {}, now = Date.now, sleep = (ms
     const t = now();
     for (const [k, v] of kept) if (t - v.at > IREPLY_TTL_MS) kept.delete(k);
     kept.set(String(i.id), { i, at: t });
+    if (i.channelId) { st.asked_in[String(i.id)] = String(i.channelId); trim(st.asked_in, PROMPTS_KEEP); save(); }
   }
 
   async function opIreply(op) {
@@ -874,8 +876,8 @@ function createBridge({ dir, client, log = () => {}, now = Date.now, sleep = (ms
       }
       if (op.private === true) { kept.delete(iid); say(`ireply ${snip(iid)} dropped (private)`); return; }
       kept.delete(iid);
-      const ch = await home();
-      await sendOwn(ch, { content, allowedMentions: { parse: [] }, ...fl, ...(Array.isArray(op.components) && op.components.length ? { components: toRows(op.components) } : {}) }, 'bridge');
+      const ch = Object.hasOwn(st.asked_in, iid) ? await client.channels.fetch(st.asked_in[iid]) : await home();
+      await unarchiving(ch, () => sendOwn(ch, { content, allowedMentions: { parse: [] }, ...fl, ...(Array.isArray(op.components) && op.components.length ? { components: toRows(op.components) } : {}) }, 'bridge'));
     } finally { sp.done(); }
     say(`ireply ${snip(iid)} fell back to post`);
   }
diff --git a/tools/discord-bridge/test/outbox.test.js b/tools/discord-bridge/test/outbox.test.js
index 10925aa9..b2c784eb 100644
--- a/tools/discord-bridge/test/outbox.test.js
+++ b/tools/discord-bridge/test/outbox.test.js
@@ -50,13 +50,12 @@ test('state.write is atomic (tmp + rename) and state.read defaults when absent',
 const { createBridge } = require('../bridge');
 const { FakeClient } = require('./fake-client');
 
-function postSetup() {
-  const dir = tmp();
+function postSetup({ dir = tmp(), clock = () => 1700000000000 } = {}) {
   fs.mkdirSync(path.join(dir, 'outbox'), { recursive: true });
   fs.writeFileSync(path.join(dir, 'bridge.json'), JSON.stringify({ channel: 'C1', user: 'U1' }));
   fs.writeFileSync(path.join(dir, '.env'), 'DISCORD_BOT_TOKEN=TESTTOKEN.abc123.SECRETSECRETSECRET\n');
   const client = new FakeClient({ guildId: 'G1' });
-  const bridge = createBridge({ dir, client, log: () => {}, now: () => 1700000000000, sleep: async () => {} });
+  const bridge = createBridge({ dir, client, log: () => {}, now: clock, sleep: async () => {} });
   const put = (name, op) => fs.writeFileSync(path.join(dir, 'outbox', name), JSON.stringify(op));
   return { dir, client, bridge, put };
 }
@@ -95,3 +94,54 @@ test('post with rows and a select: the select row comes after the button rows',
   assert.deepStrictEqual(c.payload.components[2], { type: 1, components: [{ type: 3, custom_id: 'ab:x:spec:alpha', placeholder: 'Pick', options: select.options }] });
   assert.deepStrictEqual(c.payload.components.slice(0, 2).map((r) => r.components[0].custom_id), ['ab:discover:file:proj:k1', 'ab:discover:file:proj:k2']);
 });
+
+// ---- an ireply more than 14 minutes after its interaction: a message in the channel the command was typed in ----
+const LATE = 840 * 1000 + 1;
+const sent = (s) => s.client.callsOf('send').map((c) => [c.target, c.payload.content]);
+
+test('a late ireply goes to the channel of its interaction, also after the kept entry is dropped or the bridge restarted', async () => {
+  // mutation: read the channel from the kept entry -> the second and third answers land in C1
+  let t = 1700000000000;
+  const s = postSetup({ clock: () => t });
+  for (const [id, channelId] of [['i1', 'P1'], ['i2', 'P2'], ['i3', 'P3']]) s.bridge.ctx.keep({ id, channelId });
+  t += LATE;
+  s.put('1700000000001-00000001.json', { op: 'ireply', iid: 'i1', content: 'one' });
+  await s.bridge.tick();
+  s.bridge.ctx.keep({ id: 'i4', channelId: 'P4' }); // drops every entry older than 14 minutes
+  s.put('1700000000002-00000002.json', { op: 'ireply', iid: 'i2', content: 'two' });
+  await s.bridge.tick();
+  assert.deepStrictEqual(sent(s), [['P1', 'one'], ['P2', 'two']]);
+  const again = postSetup({ dir: s.dir, clock: () => t });
+  again.put('1700000000003-00000003.json', { op: 'ireply', iid: 'i3', content: 'three' });
+  await again.bridge.tick();
+  assert.deepStrictEqual(sent(again), [['P3', 'three']]);
+});
+
+test('a late ireply into an archived thread opens it again', async () => {
+  // mutation: send without unarchiving() -> the op ends in outbox/failed
+  let t = 1700000000000;
+  const s = postSetup({ clock: () => t });
+  const thread = s.client._makeChannel('T1', true, 'P1');
+  s.bridge.ctx.keep({ id: 'i1', channelId: 'T1' });
+  thread.archived = true;
+  t += LATE;
+  s.put('1700000000001-00000001.json', { op: 'ireply', iid: 'i1', content: 'late' });
+  await s.bridge.tick();
+  assert.deepStrictEqual([thread.archived, sent(s).at(-1)], [false, ['T1', 'late']]);
+});
+
+test('a late private ireply is dropped; one the bridge cannot post is set aside and never goes home', async () => {
+  // mutation: fall back to home() when the send fails -> a send to C1
+  let t = 1700000000000;
+  const s = postSetup({ clock: () => t });
+  for (const id of ['i1', 'i2']) s.bridge.ctx.keep({ id, channelId: 'P1' });
+  t += LATE;
+  s.put('1700000000001-00000001.json', { op: 'ireply', iid: 'i1', content: 'sign-in URL', private: true });
+  await s.bridge.tick();
+  assert.deepStrictEqual(sent(s), []);
+  s.client.failNext('send', { status: 403, code: 50001, message: 'Missing Access' });
+  s.put('1700000000002-00000002.json', { op: 'ireply', iid: 'i2', content: 'done' });
+  await s.bridge.tick();
+  assert.deepStrictEqual(sent(s), [['P1', 'done']]);
+  assert.ok(fs.existsSync(path.join(s.dir, 'outbox', 'failed', '1700000000002-00000002.json')));
+});
```

```json:metadata
{"files": ["tools/discord-bridge/bridge.js", "tools/discord-bridge/test/outbox.test.js"], "verifyCommand": "node --test --test-reporter=tap tools/discord-bridge/test/outbox.test.js tools/discord-bridge/test/bridge.test.js", "acceptanceCriteria": ["`keep(i)` records `st.asked_in[<interaction id>] = <channel id>` (the newest 200): an id, never a token", "The channel is known after the kept entry was dropped, and after a bridge restart", "An archived thread is opened again for the post", "A private answer is still dropped; a post Discord refuses ends in `outbox/failed` and is never sent to the home channel", "An interaction id the bridge never saw still goes to the home channel, as now"], "modelTier": "mechanical"}
```

---

### Task 7: The host bot has the only slash commands

**Goal:** Only the host registers commands, and its bridge runs each one with the folder, allowlist and events of the channel's project.

**Files:**
- Modify: `tools/discord-bridge/bridge.js`
- Modify: `tools/discord-bridge/lib/commands.js`
- Test: `tools/discord-bridge/test/commands.test.js`
- Create: `tools/discord-bridge/test/host_commands.test.js`
- Test: `tools/discord-bridge/test/own_commands.test.js`

**Acceptance Criteria:**
- [ ] On connect the host registers 14 commands and every other bridge an empty list; a failure is logged and tried again at the next connection
- [ ] A command in alpha's channel, or in a thread under it (cached by discord.js or not), writes its event to alpha's folder and nothing to the host's
- [ ] No project: `Use this in a project's channel.`, private, no event. Two claims: refused and logged with the names, no event
- [ ] The project's allowlist decides: a user of the host's alone gets `Not authorized.` and a `rejected` event in the project's folder
- [ ] A form or button whose id names another project than the channel's is refused, on the host and on a project's own bridge, with a `rejected` event and no code in an event or log
- [ ] A second Confirm, and a Confirm after Cancel, write no event
- [ ] Another bridge answers no command (one a client still shows after a failed registration), and still takes the forms and buttons of its own project
- [ ] `/new-project`, `/source` and `/sources` keep their rules: their test files are unchanged and green
- [ ] Every answer and event literal of `own_commands.test.js` is unchanged; only its setup moves to the host bridge

**Verify:** `node --test --test-reporter=tap tools/discord-bridge/test/*.test.js` → exit 0, `# fail 0` (4 tests skip without `node_modules`)

**Steps:**

- [ ] **Step 1:** Apply the patch below. `handle()` resolves the project first and swaps `ctx` for `ctx.forProject(name)`; everything after it is as before. `commands.test.js` and `own_commands.test.js` now run the host's bridge beside the project's folder; the two cases about a command typed outside the home channel are replaced by `host_commands.test.js`.
- [ ] **Step 2:** Check that the tests bite, one change at a time, and undo each: `names.length < 1` → a doubly claimed channel acts; drop `allowFrom` from `forProject` → the host's allowlist counts; a new `consumed` per context → two events; drop the `named` check → an event naming beta; drop the `NO_COMMANDS` line → alpha's bot acts from beta's channel.
- [ ] **Step 3:** Run the Verify command.
- [ ] **Step 4:** Commit only this task's files, ending with the attribution trailer your harness specifies: `git commit -m "feat(bridge): one slash-command list, for the channel's project"`.

**Patch:**

```diff
diff --git a/tools/discord-bridge/bridge.js b/tools/discord-bridge/bridge.js
index 895a1f5a..952b405b 100644
--- a/tools/discord-bridge/bridge.js
+++ b/tools/discord-bridge/bridge.js
@@ -12,6 +12,7 @@ const watch = require('./lib/watch');
 const liveness = require('./lib/liveness');
 const deskLib = require('./lib/desk');
 const idea = require('./lib/idea');
+const projects = require('./lib/projects');
 const shape = require('../../engine/lib/discord/shape');
 const sentLog = require('../../engine/lib/discord/sent_log');
 const deskMatch = require('../../engine/lib/desk/match'); // the engine's own command words: the bridge keeps no list
@@ -134,7 +135,7 @@ function isRetryable(e) {
 // desk: null (TC_DESK=0, tests that do not inject one) or {add(row), start(), feedFile} (lib/desk.js real()).
 function createBridge({ dir, client, log = () => {}, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), heartbeat = watch.heartbeatFile(), desk = null, download = fetchBytes, Rest = null }) {
   const token = readToken(dir);
-  const isHost = path.basename(dir) === commands.SOURCE_PROJECT; // this bridge runs /new-project
+  const isHost = path.basename(dir) === commands.SOURCE_PROJECT; // this bridge has the slash commands, for every project
   let st = stateLib.read(dir);
   let busy = false;
   let closed = false;
@@ -1250,7 +1251,8 @@ function createBridge({ dir, client, log = () => {}, now = Date.now, sleep = (ms
     } finally { watching = false; }
   }
 
-  // Slash commands: once per connection, in the guild of the home channel. Failure is logged only.
+  // Slash commands: once per connection, in the guild of the home channel: the host's full set, an empty one on any other bot.
+  // Failure is logged only.
   let registered = false;
   async function register(ch) {
     if (registered || !ch?.guildId) return;
@@ -1320,9 +1322,9 @@ function createBridge({ dir, client, log = () => {}, now = Date.now, sleep = (ms
 
   function onDisconnect() { registered = false; st.connected = false; save(); say('disconnected'); }
 
-  // access.json is re-read on every click/reaction; missing or unreadable means nobody.
-  function allowFrom() {
-    const a = readJson(path.join(dir, 'access.json'), null)?.allowFrom;
+  // access.json is re-read on every click/reaction; missing or unreadable means nobody. of: a project folder.
+  function allowFrom(of = dir) {
+    const a = readJson(path.join(of, 'access.json'), null)?.allowFrom;
     return new Set(Array.isArray(a) ? a.map(String) : []);
   }
 
@@ -1332,8 +1334,9 @@ function createBridge({ dir, client, log = () => {}, now = Date.now, sleep = (ms
     return v && typeof v === 'object' ? v : null;
   };
 
-  function writeEvent(ev) {
-    const evDir = path.join(dir, 'events');
+  // One file, renamed into place: the host writing into another project's folder is a safe second writer.
+  function writeEvent(ev, of = dir) {
+    const evDir = path.join(of, 'events');
     fs.mkdirSync(evDir, { recursive: true });
     const name = `${ev.ts}-${crypto.randomBytes(4).toString('hex')}.json`;
     fs.writeFileSync(path.join(evDir, `${name}.tmp`), JSON.stringify(ev));
@@ -1696,7 +1699,20 @@ function createBridge({ dir, client, log = () => {}, now = Date.now, sleep = (ms
   // `edit` op with key scout-src:<message id> changes that message in place.
   const notePrompt = (mid, channel) => { st.source_prompts[`scout-src:${mid}`] = { id: String(mid), channel: String(channel) }; trim(st.source_prompts, PROMPTS_KEEP); save(); };
 
-  const ctx = { dir, notePrompt, homeChannel: () => cfg().channel, writeTokenFile, dropTokenFile, views, allowFrom, writeEvent, now, say, snip, answer, keep, logged, NO_MENTIONS };
+  // The projects that claim the channel of an interaction, or the channel its thread is in. i.channel is null when discord.js has
+  // not cached it: then the channel is fetched for its parent.
+  const root = path.dirname(dir);
+  async function projectsAt(i) {
+    const here = projects.withChannel(root, i.channelId);
+    if (here.length || !i.channelId) return here;
+    let ch = i.channel;
+    if (!ch) { try { ch = await client.channels.fetch(i.channelId); } catch (e) { say(`channel ${snip(i.channelId)} not readable: ${snip(e?.message)}`); } }
+    return projects.withChannel(root, ch?.parentId);
+  }
+  // ctx with another project's folder, allowlist and events; the rest, `consumed` too, is shared.
+  const forProject = (name) => { const of = path.join(root, name); return { ...ctx, dir: of, allowFrom: () => allowFrom(of), writeEvent: (ev) => writeEvent(ev, of) }; };
+
+  const ctx = { dir, projectsAt, forProject, consumed: new Set(), notePrompt, homeChannel: () => cfg().channel, writeTokenFile, dropTokenFile, views, allowFrom, writeEvent, now, say, snip, answer, keep, logged, NO_MENTIONS };
   return { ctx, tick, watchTick, onInteraction, onReaction, onMessage, onReady, onDisconnect, attach, close, TICK_MS };
 }
 
diff --git a/tools/discord-bridge/lib/commands.js b/tools/discord-bridge/lib/commands.js
index cbd1fcd1..beac2ca1 100644
--- a/tools/discord-bridge/lib/commands.js
+++ b/tools/discord-bridge/lib/commands.js
@@ -1,9 +1,12 @@
 'use strict';
-// Slash commands and idea/new-spec forms of a project bridge.
+// Slash commands, and the forms and buttons they make.
 // Exports: payload(project), handle(i, ctx), SOURCE_PROJECT.
-// /new-project, /source and /sources belong to the bridge of the SOURCE_PROJECT folder alone.
-// Every command acts on the bridge's own project (the folder name), in any channel.
-// handle(i, ctx) gets the bridge's ctx: {dir, views, allowFrom, writeEvent, now, say, snip, answer, keep, notePrompt}.
+// Only the bridge of the SOURCE_PROJECT folder (the host) registers commands. A command acts on the project whose channel it
+// is typed in (or whose channel's thread): handle() runs with that project's folder, allowlist and events.
+// /new-project, /source and /sources (HOME_ONLY) act on the host itself. Any other bridge answers the forms and buttons of its
+// own bot's messages, for its own project, and no command.
+// handle(i, ctx) gets the bridge's ctx: {dir, views, allowFrom, writeEvent, now, say, snip, answer, keep, notePrompt, consumed,
+// projectsAt(i) -> project names, forProject(name) -> the ctx of that project}.
 const path = require('node:path');
 const { readState, stale } = require('./liveness');
 const shape = require('../../../engine/lib/discord/shape');
@@ -21,6 +24,11 @@ const NP_BAD_NAME = "Bad name: letters, digits, '_' and '-', starting with a let
 // /source (a scout source from a URL): registered and served only by the scout's own project bot. The board detects the
 // kind and answers; the bridge only hands the URL and name over.
 const SOURCE_PROJECT = 'agent-board';
+const HOME_ONLY = ['new-project', 'source', 'sources'];
+const NO_PROJECT = "Use this in a project's channel.";
+const MANY_PROJECTS = 'More than one project uses this channel, so nothing was done. Give each its own: `tmux-ctl discord channel <channel id>`.';
+const OTHER_PROJECT = 'This belongs to another project; run the command again in this channel.';
+const NO_COMMANDS = `This bot has no commands any more; use the ${SOURCE_PROJECT} bot's.`;
 const NP_ELSEWHERE = `Use /new-project in #${SOURCE_PROJECT}.`;
 const SOURCE_URL_MAX = 500;
 const SOURCE_NAME_MAX = 40; // scout_sources.NAME_RE
@@ -40,11 +48,11 @@ const FORMS = {
   'new-spec': { title: 'New spec request', inputs: [['what', 'What', 1, 100], ['why', 'Why', 2, 1000]], ack: (p) => `Sent to ${p}'s lead.` },
 };
 
-// project: the base name of the bridge's dir.
+// project: the base name of the bridge's dir. Every bridge but the host's sets an empty list, which removes the commands its bot
+// registered before.
 function payload(project) {
-  // /new-project, /source and /sources are the agent-board project bot's alone.
-  const skip = (name) => ['new-project', 'source', 'sources'].includes(name) && project !== SOURCE_PROJECT;
-  return Object.keys(DESCRIPTIONS).filter((name) => !skip(name)).map((name) => {
+  if (project !== SOURCE_PROJECT) return [];
+  return Object.keys(DESCRIPTIONS).map((name) => {
     const c = { name, description: DESCRIPTIONS[name], type: 1 };
     if (name === 'source') {
       c.options = [{ name: 'url', description: 'Page, feed, repository or package URL', type: 3, max_length: SOURCE_URL_MAX, required: true },
@@ -288,8 +296,6 @@ async function handleModal(i, ctx, m) {
   ctx.writeEvent({ type: 'modal', form, project, fields, user: String(i.user?.id), ts: ctx.now() });
 }
 
-const consumedByCtx = new WeakMap(); // ctx -> Set of /lead Confirm and Cancel custom ids already clicked (a second click is a no-op)
-
 // A click on a /lead Confirm or Cancel, or the /gauth Enter code button.
 async function handleComponent(i, ctx, c) {
   const user = String(i.user?.id);
@@ -303,8 +309,7 @@ async function handleComponent(i, ctx, c) {
     return;
   }
   const [, action, project, ms] = c;
-  if (!consumedByCtx.has(ctx)) consumedByCtx.set(ctx, new Set());
-  const consumed = consumedByCtx.get(ctx);
+  const consumed = ctx.consumed; // the /lead Confirm and Cancel ids already clicked, one Set per bridge: a second click is a no-op
   if (consumed.has(i.customId)) { await ctx.answer(i, 'already confirmed', []); return; }
   consumed.add(i.customId);
   if (action === 'cancel') {
@@ -325,12 +330,31 @@ async function handle(i, ctx) {
   const c = !isCmd && !m && typeof i?.customId === 'string' ? COMPONENT_RE.exec(i.customId) : null;
   if (!isCmd && !m && !c) return false;
   const what = isCmd ? `/${i.commandName}` : i.customId;
+  const homeOnly = isCmd ? HOME_ONLY.includes(i.commandName) : m ? ['new-project', 'np-token'].includes(m[1]) : Boolean(c[5]);
+  const host = path.basename(ctx.dir) === SOURCE_PROJECT;
+  if (host && !homeOnly) {
+    const names = await ctx.projectsAt(i);
+    if (names.length !== 1) {
+      await ctx.answer(i, names.length ? MANY_PROJECTS : NO_PROJECT, c ? [] : undefined);
+      ctx.say(`${ctx.snip(what)}: ${names.length ? `channel claimed by ${names.join(', ')}` : 'no project has this channel'}`);
+      return true;
+    }
+    ctx = ctx.forProject(names[0]);
+  }
   if (!ctx.allowFrom().has(String(i.user?.id))) {
     try { const no = { content: 'Not authorized.', flags: 64 }; await i.reply(no); ctx.logged('bridge', no); } catch (e) { ctx.say(`reply failed: ${ctx.snip(e?.message)}`); }
     ctx.writeEvent({ type: 'rejected', what, user: String(i.user?.id), ts: ctx.now() });
     ctx.say(`${ctx.snip(what)}: not authorized`);
     return true;
   }
+  if (isCmd && !host && !homeOnly) { await ctx.answer(i, NO_COMMANDS); ctx.say(`${ctx.snip(what)}: not this bot's`); return true; }
+  const named = homeOnly || isCmd ? null : m ? m[2] : c[2] ?? c[4]; // the project a form or button was made for
+  if (named !== null && named !== path.basename(ctx.dir)) {
+    await ctx.answer(i, OTHER_PROJECT, c ? [] : undefined);
+    ctx.writeEvent({ type: 'rejected', what, user: String(i.user?.id), ts: ctx.now() });
+    ctx.say(`${ctx.snip(what)}: another project's`);
+    return true;
+  }
   if (isCmd) await handleCommand(i, ctx); else if (m) await handleModal(i, ctx, m); else await handleComponent(i, ctx, c);
   ctx.say(`command ${ctx.snip(what)}`);
   return true;
diff --git a/tools/discord-bridge/test/commands.test.js b/tools/discord-bridge/test/commands.test.js
index e79d1306..05bf0682 100644
--- a/tools/discord-bridge/test/commands.test.js
+++ b/tools/discord-bridge/test/commands.test.js
@@ -23,50 +23,46 @@ const VIEWS = {
   },
 };
 
-// dir is <root>/<project>, its home channel `channel`; views.json lies in the sibling folder the bridge reads.
+// The bridge under test is the host's (agent-board, home channel H1). `dir` is <root>/<project>, whose home channel is `channel`:
+// its access.json, lead-state.json and events/ are the ones a command typed there uses. `host` holds the outbox and tmp/.
 function setup({ project = 'alpha', views = VIEWS, channel = 'C1', clock } = {}) {
   const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dbc-'));
-  const dir = path.join(root, project);
-  fs.mkdirSync(path.join(dir, 'outbox'), { recursive: true });
-  fs.writeFileSync(path.join(dir, 'bridge.json'), JSON.stringify({ ...(channel ? { channel } : {}), user: 'U1' }));
-  fs.writeFileSync(path.join(dir, '.env'), 'DISCORD_BOT_TOKEN=TOK.abc.SECRETSECRETSECRET\n');
-  fs.writeFileSync(path.join(dir, 'access.json'), JSON.stringify({ allowFrom: ['U1'] }));
+  const [dir, host] = [path.join(root, project), path.join(root, 'agent-board')];
+  for (const [d, home] of [[host, 'H1'], [dir, channel]]) {
+    fs.mkdirSync(path.join(d, 'outbox'), { recursive: true });
+    fs.writeFileSync(path.join(d, 'bridge.json'), JSON.stringify({ channel: home, user: 'U1' }));
+    fs.writeFileSync(path.join(d, '.env'), 'DISCORD_BOT_TOKEN=TOK.abc.SECRETSECRETSECRET\n');
+    fs.writeFileSync(path.join(d, 'access.json'), JSON.stringify({ allowFrom: ['U1'] }));
+  }
   if (views) { fs.mkdirSync(path.join(root, '_shared'), { recursive: true }); fs.writeFileSync(path.join(root, '_shared', 'views.json'), JSON.stringify(views)); }
   const client = new FakeClient({ guildId: 'G1' });
   const logs = []; let tick = 0;
-  const bridge = createBridge({ dir, client, log: (l) => logs.push(l), now: clock || (() => 1700000000000 + (tick += 1)), sleep: async () => {} });
+  const bridge = createBridge({ dir: host, client, log: (l) => logs.push(l), now: clock || (() => 1700000000000 + (tick += 1)), sleep: async () => {} });
   const events = () => { try { return fs.readdirSync(path.join(dir, 'events')).filter((n) => n.endsWith('.json')).sort().map((n) => JSON.parse(fs.readFileSync(path.join(dir, 'events', n), 'utf8'))); } catch { return []; } };
   const run = async (i) => { await bridge.onInteraction(i); return i; };
-  return { dir, client, logs, bridge, events, run };
+  return { dir, host, client, logs, bridge, events, run };
 }
 const evShape = (s) => s.events().map((e) => { const { ts, ...r } = e; return r; });
 
-test('payload: chat-input commands; none has a project option', () => {
-  const names = ['status', 'queue', 'pause', 'resume', 'idea', 'new-spec', 'ideas', 'approvals', 'tasks', 'lead', 'gauth'];
-  const o = commands.payload('myproj');
-  assert.deepStrictEqual(o.map((c) => c.name), names);
-  // /new-project, /source and /sources: the agent-board project bot only, never another project's bot
-  assert.deepStrictEqual(commands.payload('agent-board').map((c) => c.name), [...names, 'new-project', 'source', 'sources']);
+test('payload: the host has every command, none with a project option; any other bot has none', () => {
+  const o = commands.payload('agent-board');
+  assert.deepStrictEqual(o.map((c) => c.name), ['status', 'queue', 'pause', 'resume', 'idea', 'new-spec', 'ideas', 'approvals', 'tasks', 'lead', 'gauth', 'new-project', 'source', 'sources']);
   assert.ok(o.every((c) => c.type === 1));
-  for (const c of commands.payload('agent-board')) assert.ok(!(c.options || []).some((x) => x.name === 'project'), c.name);
+  for (const c of o) assert.ok(!(c.options || []).some((x) => x.name === 'project'), c.name);
   const act = o.find((c) => c.name === 'lead').options.find((x) => x.name === 'action');
   assert.deepStrictEqual([act.type, act.required, act.choices.map((c) => c.value)], [3, true, ['status', 'restart', 'handoff']]);
   assert.ok(o.every((c) => (c.options || []).every((x) => x.type === 3)));
+  assert.deepStrictEqual(commands.payload('myproj'), []);
 });
 
 test('ready registers the commands once for the guild; a resume after disconnect registers again', async () => {
   const s = setup();
   await s.bridge.onReady(); await s.bridge.onReady();
   const c = s.client.callsOf('setCommands');
-  assert.strictEqual(c.length, 1);
-  assert.strictEqual(c[0].target, 'G1');
-  assert.strictEqual(c[0].payload.length, 11);
+  assert.deepStrictEqual(c.map((x) => [x.target, x.payload.length]), [['G1', 14]]);
   s.bridge.onDisconnect();
   await s.bridge.onReady();
   assert.strictEqual(s.client.callsOf('setCommands').length, 2);
-  const p = setup({ project: 'myproj' }); // a project bot that is not agent-board: 11 commands, no /source
-  await p.bridge.onReady();
-  assert.deepStrictEqual([p.client.callsOf('setCommands')[0].payload.length, p.client.callsOf('setCommands')[0].payload.some((x) => x.name === 'source')], [11, false]);
 });
 
 test('registration failure is logged and onReady still completes', async () => {
@@ -74,7 +70,7 @@ test('registration failure is logged and onReady still completes', async () => {
   s.client.failNext('setCommands', { status: 403, message: 'Missing Access' });
   await s.bridge.onReady();
   assert.ok(s.logs.some((l) => /commands/.test(l) && /Missing Access/.test(l)));
-  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(s.dir, 'bridge-state.json'), 'utf8')).connected, true);
+  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(s.host, 'bridge-state.json'), 'utf8')).connected, true);
 });
 
 test('non-allowlisted command: ephemeral Not authorized. and a rejected event, nothing else', async () => {
@@ -91,11 +87,11 @@ test('non-allowlisted modal submit is rejected too', async () => {
   assert.deepStrictEqual(evShape(s), [{ type: 'rejected', what: 'ab:modal:idea:alpha', user: 'U7' }]);
 });
 
-test('/status is the own block in any channel, with or without the own project named', async () => {
+test('/status is the block of the channel\'s project, with or without that project named', async () => {
   const s = setup();
-  const a = await s.run(fakeCommand({ name: 'status', channelId: 'CC' }));
+  const a = await s.run(fakeCommand({ name: 'status' }));
   const b = await s.run(fakeCommand({ name: 'status', options: { project: 'alpha' } }));
-  const c = await s.run(fakeCommand({ name: 'status' }));
+  const c = await s.run(fakeCommand({ name: 'status', channelId: 'T1', channel: { id: 'T1', parentId: 'C1' } }));
   assert.deepStrictEqual([a.replies[0].content, a.replies[0].flags], ['ℹ️ alpha block', 64]);
   assert.deepStrictEqual([b.replies[0].content, c.replies[0].content], ['ℹ️ alpha block', 'ℹ️ alpha block']);
   assert.deepStrictEqual(a.replies[0].allowedMentions, { parse: [] });
@@ -123,7 +119,7 @@ const ITEM = { title: 'alpha · user gate: check', link: '' };
 const DESK_OFF = "The desk is off: open decisions are in this channel's messages.";
 const UNREAD = 'The question table could not be read; open the board.';
 
-test('approvals: own project only', async () => {
+test('approvals: the channel\'s project only', async () => {
   assert.strictEqual(await answer(VIEWS), 'ℹ️ open decisions: 2\n• spec-x: merge it? https://d/1\n• alpha · user gate: check');
   assert.strictEqual(await answer(VIEWS, 'beta'), 'ℹ️ open decisions: 1\n• beta: other question https://d/2');
   assert.strictEqual(await answer(entry({ desk: true, read: true, items: [] })), 'No open decisions.');
@@ -193,7 +189,7 @@ test('new-spec submit: modal event and Sent to <project>\'s lead.', async () =>
   assert.strictEqual(evShape(s)[0].project, 'my.proj-1');
 });
 
-test('project mode: project defaults to the dir name; actions go to its own events dir', async () => {
+test('the project is the folder of the channel; actions go to its events dir', async () => {
   const s = setup({ project: 'myproj' });
   const i = await s.run(fakeCommand({ name: 'pause' }));
   assert.strictEqual(i.replies[0].content, 'Sent to myproj.');
@@ -223,7 +219,7 @@ test('/queue over 900: a detail.md file, nothing cut', async () => {
   assert.ok(Array.from(i.replies[0].content).length <= 900);
   assert.strictEqual(seen[0][0].name, 'detail.md');
   assert.ok(seen[0][0].text.includes('q'.repeat(5000)));
-  assert.deepStrictEqual(fs.readdirSync(path.join(s.dir, 'tmp')), []); // deleted after the reply
+  assert.deepStrictEqual(fs.readdirSync(path.join(s.host, 'tmp')), []); // deleted after the reply
 });
 
 test('attach wires command and modal interactions through the same handler', async () => {
@@ -266,7 +262,7 @@ function leadState(s, project, ageMs = 0, state = 'ready') {
   fs.writeFileSync(path.join(d, 'lead-state.json'), JSON.stringify({ state, at: new Date(1700000000000 - ageMs).toISOString() }));
 }
 
-test('/ideas on a project bot covers its own project in any channel', async () => {
+test('/ideas covers the channel\'s project', async () => {
   const s = setup({ project: 'myproj' });
   leadState(s, 'myproj');
   const i = await s.run(fakeCommand({ name: 'ideas' }));
@@ -336,9 +332,9 @@ test('/tasks <p>: private bulleted reply from views.tasks, or no task list', asy
   assert.strictEqual(reply0(b).content, 'no task list for beta');
 });
 
-test('/tasks alone outside the home channel: the own list, no menu', async () => {
+test('/tasks: the list of the channel\'s project, no menu', async () => {
   const s = setup({ views: { ...VIEWS, tasks: { alpha: 'M1', beta: 'T1' } } });
-  const a = await s.run(fakeCommand({ name: 'tasks', channelId: 'CC' }));
+  const a = await s.run(fakeCommand({ name: 'tasks' }));
   assert.strictEqual(reply0(a).content, 'ℹ️ alpha tasks: 1 lines\n• M1');
   assert.ok(!reply0(a).components);
 });
@@ -424,7 +420,7 @@ test('/lead Confirm in time: deferUpdate, event with iid, the interaction is kep
   const i = await s.run(fakeInteraction({ customId: `ab:lead:restart:alpha:${t0}`, user: 'U1', ephemeral: true, id: 'iid-77' }));
   assert.deepStrictEqual(i.updates.map((u) => [u.content, u.components]), [['running…', []]]);
   assert.deepStrictEqual(evShape(s), [{ type: 'slash', command: 'lead', action: 'restart', project: 'alpha', user: 'U1', iid: 'iid-77' }]);
-  fs.writeFileSync(path.join(s.dir, 'outbox', '1.json'), JSON.stringify({ op: 'ireply', iid: 'iid-77', content: 'restarted' }));
+  fs.writeFileSync(path.join(s.host, 'outbox', '1.json'), JSON.stringify({ op: 'ireply', iid: 'iid-77', content: 'restarted' }));
   await s.bridge.tick();
   assert.strictEqual(i.edits[0].content, 'restarted');
   assert.strictEqual(s.client.callsOf('send').length, 0);
@@ -458,14 +454,14 @@ test('/gauth modal with an empty code sends no event', async () => {
 test('ireply: components become rows; unknown iid falls back to a channel post and logs it', async () => {
   const s = setup();
   const g = await s.run(fakeCommand({ name: 'gauth', options: { project: 'alpha' }, id: 'iid-g' }));
-  const put = (n, op) => fs.writeFileSync(path.join(s.dir, 'outbox', `${n}.json`), JSON.stringify(op));
+  const put = (n, op) => fs.writeFileSync(path.join(s.host, 'outbox', `${n}.json`), JSON.stringify(op));
   put(1, { op: 'ireply', iid: 'iid-g', content: 'open the link', components: [[{ label: 'Enter code', style: 1, custom_id: 'ab:gauth:code:alpha' }]] });
   put(2, { op: 'ireply', iid: 'nope', content: 'lost reply' });
   await s.bridge.tick();
   assert.strictEqual(g.edits[0].content, 'open the link');
   assert.deepStrictEqual(g.edits[0].components[0].components.map((b) => [b.label, b.custom_id]), [['Enter code', 'ab:gauth:code:alpha']]);
   const sent = s.client.callsOf('send');
-  assert.deepStrictEqual(sent.map((c) => [c.target, c.payload.content]), [['C1', 'lost reply']]);
+  assert.deepStrictEqual(sent.map((c) => [c.target, c.payload.content]), [['H1', 'lost reply']]);
   assert.ok(s.logs.some((l) => l.includes('ireply nope fell back to post')));
 });
 
@@ -474,7 +470,7 @@ test('ireply: an interaction kept more than 14 minutes is expired and falls back
   const s = setup({ clock: () => t });
   const g = await s.run(fakeCommand({ name: 'gauth', options: { project: 'alpha' }, id: 'iid-old' }));
   t += 840 * 1000 + 1;
-  fs.writeFileSync(path.join(s.dir, 'outbox', '1.json'), JSON.stringify({ op: 'ireply', iid: 'iid-old', content: 'late' }));
+  fs.writeFileSync(path.join(s.host, 'outbox', '1.json'), JSON.stringify({ op: 'ireply', iid: 'iid-old', content: 'late' }));
   await s.bridge.tick();
   assert.strictEqual(g.edits.length, 0);
   assert.deepStrictEqual(s.client.callsOf('send').map((c) => c.payload.content), ['late']);
@@ -490,7 +486,7 @@ test('/lead Confirm twice on the same custom id: one event, the second says alre
   assert.strictEqual(evShape(s).length, 1);
   assert.strictEqual(b.updates[0].content, 'already confirmed');
   assert.deepStrictEqual(b.updates[0].components, []);
-  fs.writeFileSync(path.join(s.dir, 'outbox', '1.json'), JSON.stringify({ op: 'ireply', iid: 'iid-a', content: 'restarted' }));
+  fs.writeFileSync(path.join(s.host, 'outbox', '1.json'), JSON.stringify({ op: 'ireply', iid: 'iid-a', content: 'restarted' }));
   await s.bridge.tick();
   assert.strictEqual(a.edits[0].content, 'restarted');
   assert.strictEqual(b.edits.length, 0);
@@ -507,7 +503,7 @@ test('/lead Cancel consumes the id: a later Confirm on it writes no event', asyn
 
 test('ireply with private: true and an unknown iid posts nothing and logs dropped (private)', async () => {
   const s = setup();
-  fs.writeFileSync(path.join(s.dir, 'outbox', '1.json'), JSON.stringify({ op: 'ireply', iid: 'nope', content: 'secret link', private: true }));
+  fs.writeFileSync(path.join(s.host, 'outbox', '1.json'), JSON.stringify({ op: 'ireply', iid: 'nope', content: 'secret link', private: true }));
   await s.bridge.tick();
   assert.strictEqual(s.client.callsOf('send').length, 0);
   assert.ok(s.logs.some((l) => l.includes('ireply nope dropped (private)')));
@@ -517,7 +513,7 @@ test('ireply: editReply throws -> no channel post, logs the failure', async () =
   const s = setup();
   const g = await s.run(fakeCommand({ name: 'gauth', options: { project: 'alpha' }, id: 'iid-t' }));
   g.editReply = async () => { throw new Error('boom 503'); };
-  fs.writeFileSync(path.join(s.dir, 'outbox', '1.json'), JSON.stringify({ op: 'ireply', iid: 'iid-t', content: 'x' }));
+  fs.writeFileSync(path.join(s.host, 'outbox', '1.json'), JSON.stringify({ op: 'ireply', iid: 'iid-t', content: 'x' }));
   await s.bridge.tick();
   assert.strictEqual(s.client.callsOf('send').length, 0);
   assert.ok(s.logs.some((l) => l.includes('ireply iid-t failed: boom 503')));
@@ -534,31 +530,17 @@ test('/gauth modal: the answer follows the write; a failed write answers could n
   assert.strictEqual(bad.replies[0].content, 'could not send the code; run /gauth again');
 });
 
-test('outside the home channel, in a DM and with no channel in bridge.json a command acts on the own project', async () => {
-  for (const [channel, extra] of [['C1', { channelId: 'CC' }], ['C1', { channelId: 'D1', channel: { id: 'D1', parentId: null } }], [null, {}]]) {
-    const s = setup({ project: 'myproj', channel });
-    const p = await s.run(fakeCommand({ name: 'pause', ...extra }));
-    assert.strictEqual(p.replies[0].content, 'Sent to myproj.');
-    const m = await s.run(fakeCommand({ name: 'idea', ...extra }));
-    assert.strictEqual(m.modals[0].custom_id, 'ab:modal:idea:myproj');
-    await s.run(fakeCommand({ name: 'gauth', ...extra }));
-    assert.deepStrictEqual(evShape(s).map((e) => [e.command, e.project]), [['pause', 'myproj'], ['gauth', 'myproj']]);
-  }
-});
-
 test('a named other project is refused', async () => {
   const s = setup({ project: 'myproj', views: { ...VIEWS, projects: ['beta', 'myproj'] } });
   leadState(s, 'beta');
   const asks = [['status'], ['queue'], ['tasks'], ['pause'], ['resume'], ['idea'], ['new-spec'], ['ideas'], ['approvals'],
     ['lead', { action: 'status' }], ['lead', { action: 'restart' }], ['lead', { action: 'handoff' }], ['gauth']];
-  for (const channelId of ['C1', 'CC']) {
-    for (const [name, options] of asks) {
-      const i = await s.run(fakeCommand({ name, options: { ...options, project: 'beta' }, channelId }));
-      assert.deepStrictEqual(i.replies.map((r) => [r.content, r.flags]), [['This bot covers only myproj.', 64]], name);
-      assert.deepStrictEqual([i.deferredReplies.length, i.modals.length], [0, 0], name);
-    }
+  for (const [name, options] of asks) {
+    const i = await s.run(fakeCommand({ name, options: { ...options, project: 'beta' } }));
+    assert.deepStrictEqual(i.replies.map((r) => [r.content, r.flags]), [['This bot covers only myproj.', 64]], name);
+    assert.deepStrictEqual([i.deferredReplies.length, i.modals.length], [0, 0], name);
   }
-  assert.deepStrictEqual(evShape(s), [...asks, ...asks].map(([name]) => ({ type: 'rejected', what: `/${name}`, project: 'beta', user: 'U1' })));
+  assert.deepStrictEqual(evShape(s), asks.map(([name]) => ({ type: 'rejected', what: `/${name}`, project: 'beta', user: 'U1' })));
 });
 
 // The board drops an event that names another project without answering, so a deferred reply would never complete.
@@ -622,12 +604,12 @@ test('round trip: views.json as the board writes it answers /status, /queue, /ta
     env: { PATH: process.env.PATH, HOME: path.join(root, 'home'), TC_STATE: root, TC_ENGINE_DIR: path.join(root, 'engine') },
     timeout: 10000,
   });
-  const asker = (project) => {
-    const bridge = createBridge({ dir: dirOf(project), client: new FakeClient({ guildId: 'G1' }), now: () => 1800000000000 });
-    return async (name, options) => { const i = fakeCommand({ name, options }); await bridge.onInteraction(i); return i.replies[0].content; };
+  const bridge = createBridge({ dir: dirOf('agent-board'), client: new FakeClient({ guildId: 'G1' }), now: () => 1800000000000 });
+  const asker = (channelId) => {
+    return async (name, options) => { const i = fakeCommand({ name, options, channelId }); await bridge.onInteraction(i); return i.replies[0].content; };
   };
   return (async () => {
-    const open = asker('alpha');
+    const open = asker('C1');
     assert.strictEqual(await open('status'), 'ℹ️ **alpha** · queue: running y (tasks 0/1 · spec 1 of 1) · blockers: none · waiting on you: 0 · <https://discord.com/channels/G1/C1>');
     assert.strictEqual(await open('queue'), 'ℹ️ alpha queue: 2 lines\n• queue: running y (tasks 0/1 · spec 1 of 1)\n• ▶ y');
     assert.strictEqual(await open('tasks'), 'ℹ️ alpha tasks: 1 lines\n• #2 pending - - do it');
@@ -635,7 +617,7 @@ test('round trip: views.json as the board writes it answers /status, /queue, /ta
     assert.strictEqual(await open('lead', { action: 'status' }), 'ℹ️ alpha lead: status\n• window claude · pane %3 · pid 4242\n• state idle · bot held\n• context 41%\n• newest handoff h.md (9m ago)');
     assert.strictEqual(await open('lead', { action: 'restart' }), 'restart the alpha lead in window claude with --resume sess-abc');
 
-    const closed = asker('agent-board');
+    const closed = asker('C2');
     assert.strictEqual(await closed('status'), 'ℹ️ **agent-board** · session closed');
     assert.strictEqual(await closed('queue'), 'No queue for agent-board.');
     assert.strictEqual(await closed('tasks'), 'no task list for agent-board');
diff --git a/tools/discord-bridge/test/host_commands.test.js b/tools/discord-bridge/test/host_commands.test.js
new file mode 100644
index 00000000..ff556a92
--- /dev/null
+++ b/tools/discord-bridge/test/host_commands.test.js
@@ -0,0 +1,169 @@
+'use strict';
+// The agent-board (host) bot has the only slash commands: which project one acts on, who may use it there, and what is refused.
+const test = require('node:test');
+const assert = require('node:assert');
+const fs = require('node:fs');
+const os = require('node:os');
+const path = require('node:path');
+const { createBridge } = require('../bridge');
+const { FakeClient, fakeCommand, fakeModal, fakeInteraction } = require('./fake-client');
+
+const T0 = 1700000000000;
+// project -> [home channel, allowlist]; each folder is a project, `bot` the one whose bridge runs.
+const PROJECTS = { 'agent-board': ['H1', ['U1', 'UH']], alpha: ['C1', ['U1', 'UA']], beta: ['C2', ['U1']] };
+function setup(t, { bot = 'agent-board', projects = PROJECTS } = {}) {
+  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dbh-'));
+  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
+  const add = (name, [channel, allowFrom]) => {
+    fs.mkdirSync(path.join(root, name, 'outbox'), { recursive: true });
+    fs.writeFileSync(path.join(root, name, 'bridge.json'), JSON.stringify({ channel, user: 'U1' }));
+    fs.writeFileSync(path.join(root, name, 'access.json'), JSON.stringify({ allowFrom }));
+    fs.writeFileSync(path.join(root, name, '.env'), 'DISCORD_BOT_TOKEN=TOK.abc.SECRETSECRETSECRET\n');
+  };
+  for (const [name, p] of Object.entries(projects)) add(name, p);
+  const client = new FakeClient({ guildId: 'G1' });
+  const logs = [];
+  const bridge = createBridge({ dir: path.join(root, bot), client, log: (l) => logs.push(l), now: () => T0, sleep: async () => {} });
+  const events = (name) => { try { return fs.readdirSync(path.join(root, name, 'events')).map((n) => JSON.parse(fs.readFileSync(path.join(root, name, 'events', n), 'utf8'))); } catch { return []; } };
+  // {project: [event, without ts]}, only the folders that have one
+  const all = () => Object.fromEntries(fs.readdirSync(root).map((n) => [n, events(n).map(({ ts, ...e }) => e)]).filter(([, e]) => e.length));
+  const run = async (i) => { await bridge.onInteraction(i); return i; };
+  return { add, client, logs, bridge, all, run };
+}
+const PAUSE = (project, user = 'U1') => ({ type: 'slash', command: 'pause', project, user });
+const inThread = (id, parentId) => ({ channelId: id, channel: { id, parentId } });
+const only = (i) => { assert.strictEqual(i.replies.length + i.updates.length, 1); return (i.replies[0] ?? i.updates[0]).content; };
+const NO_PROJECT = "Use this in a project's channel.";
+const OTHER = 'This belongs to another project; run the command again in this channel.';
+
+test('the host registers the full set, any other bridge an empty one', async (t) => {
+  // mutation: payload() of another project returns the set -> alpha registers 14
+  for (const [bot, n] of [['agent-board', 14], ['alpha', 0]]) {
+    const s = setup(t, { bot });
+    await s.bridge.onReady();
+    assert.deepStrictEqual(s.client.callsOf('setCommands').map((c) => [c.target, c.payload.length]), [['G1', n]], bot);
+  }
+});
+
+test('a failed empty registration is logged and tried again at the next connection', async (t) => {
+  const s = setup(t, { bot: 'alpha' });
+  s.client.failNext('setCommands', { status: 403, message: 'Missing Access' });
+  await s.bridge.onReady();
+  assert.ok(s.logs.some((l) => /commands registration failed: Missing Access/.test(l)));
+  s.bridge.onDisconnect();
+  await s.bridge.onReady();
+  assert.deepStrictEqual(s.client.callsOf('setCommands').map((c) => c.payload), [[], []]);
+});
+
+test('a command acts on the project of its channel, or of the channel its thread is in', async (t) => {
+  // mutation: act on the bridge's own project -> the events are in agent-board
+  const s = setup(t);
+  await s.run(fakeCommand({ name: 'pause', channelId: 'C1' }));
+  await s.run(fakeCommand({ name: 'pause', ...inThread('T2', 'C2') }));
+  await s.run(fakeCommand({ name: 'pause', channelId: 'H1' }));
+  assert.deepStrictEqual(s.all(), { alpha: [PAUSE('alpha')], beta: [PAUSE('beta')], 'agent-board': [PAUSE('agent-board')] });
+});
+
+test('a thread discord.js has not cached is fetched for its parent; one that cannot be read has no project', async (t) => {
+  // mutation: read only i.channel -> the first answer is NO_PROJECT
+  const s = setup(t);
+  s.client._makeChannel('T1', true, 'C1');
+  const at = () => fakeCommand({ name: 'pause', channelId: 'T1', channel: null });
+  assert.strictEqual(only(await s.run(at())), 'Sent to alpha.');
+  s.client.failNext('fetchChannel', { status: 403, code: 50001, message: 'Missing Access' });
+  assert.strictEqual(only(await s.run(at())), NO_PROJECT);
+  assert.deepStrictEqual(s.all(), { alpha: [PAUSE('alpha')] });
+});
+
+test('a project added while the bridge runs has its commands at once', async (t) => {
+  const s = setup(t);
+  assert.strictEqual(only(await s.run(fakeCommand({ name: 'pause', channelId: 'C9' }))), NO_PROJECT);
+  s.add('gamma', ['C9', ['U1']]);
+  assert.strictEqual(only(await s.run(fakeCommand({ name: 'pause', channelId: 'C9' }))), 'Sent to gamma.');
+});
+
+test('a channel of no project and a direct message: a private reply, no event', async (t) => {
+  // mutation: fall back to the host's project -> an event in agent-board
+  const s = setup(t);
+  for (const where of [{ channelId: 'SCOUT' }, inThread('T9', 'SCOUT'), { channelId: 'D1', channel: { id: 'D1' } }]) {
+    const i = await s.run(fakeCommand({ name: 'gauth', ...where }));
+    assert.deepStrictEqual([only(i), i.replies[0].flags, i.deferredReplies.length], [NO_PROJECT, 64, 0]);
+  }
+  assert.deepStrictEqual(s.all(), {});
+});
+
+test('a channel two projects claim is refused and logged, never guessed', async (t) => {
+  // mutation: take the first name -> an event in alpha
+  const s = setup(t, { projects: { ...PROJECTS, beta: ['C1', ['U1']] } });
+  const i = await s.run(fakeCommand({ name: 'pause', channelId: 'C1' }));
+  assert.match(only(i), /^More than one project uses this channel, so nothing was done\./);
+  assert.ok(s.logs.some((l) => l.includes('/pause: channel claimed by alpha, beta')));
+  assert.deepStrictEqual(s.all(), {});
+});
+
+test('the allowlist is the project\'s: a user of the host alone is refused there, a user of the project alone is served', async (t) => {
+  // mutation: check the host's access.json -> UH's pause is taken and UA's refused
+  const s = setup(t);
+  assert.strictEqual(only(await s.run(fakeCommand({ name: 'pause', channelId: 'C1', user: 'UH' }))), 'Not authorized.');
+  assert.strictEqual(only(await s.run(fakeModal({ customId: 'ab:modal:idea:alpha', channelId: 'C1', user: 'UH', fields: { title: 't', text: 'x' } }))), 'Not authorized.');
+  assert.strictEqual(only(await s.run(fakeInteraction({ customId: `ab:lead:restart:alpha:${T0}`, channelId: 'C1', user: 'UH' }))), 'Not authorized.');
+  assert.strictEqual(only(await s.run(fakeCommand({ name: 'pause', channelId: 'C1', user: 'UA' }))), 'Sent to alpha.');
+  const { alpha, ...rest } = s.all();
+  assert.deepStrictEqual(rest, {});
+  assert.deepStrictEqual(alpha.map((e) => [e.type, e.user]).sort(), [['rejected', 'UH'], ['rejected', 'UH'], ['rejected', 'UH'], ['slash', 'UA']]);
+});
+
+test('a form or button of another project is refused on the host and on a project\'s own bridge', async (t) => {
+  // mutation: drop the `named` check -> an event naming beta
+  const made = [
+    () => fakeModal({ customId: 'ab:modal:idea:beta', channelId: 'C1', fields: { title: 't', text: 'x' } }),
+    () => fakeModal({ customId: 'ab:modal:new-spec:beta', channelId: 'C1', fields: { what: 'w', why: 'y' } }),
+    () => fakeModal({ customId: 'ab:modal:gauth:beta', channelId: 'C1', fields: { code: 'SECRET-CODE' } }),
+    () => fakeInteraction({ customId: 'ab:gauth:code:beta', channelId: 'C1', user: 'U1', ephemeral: true }),
+    () => fakeInteraction({ customId: `ab:lead:restart:beta:${T0}`, channelId: 'C1', user: 'U1', ephemeral: true }),
+    () => fakeInteraction({ customId: `ab:lead:cancel:beta:${T0}`, channelId: 'C1', user: 'U1', ephemeral: true }),
+  ];
+  for (const bot of ['agent-board', 'alpha']) {
+    const s = setup(t, { bot });
+    for (const make of made) {
+      const i = await s.run(make());
+      assert.strictEqual(only(i), OTHER, i.customId);
+      assert.deepStrictEqual(i.modals ?? [], [], i.customId);
+    }
+    const { alpha, ...rest } = s.all();
+    assert.deepStrictEqual(rest, {}, bot);
+    assert.deepStrictEqual(alpha.map((e) => e.type), made.map(() => 'rejected'), bot);
+    assert.ok(!JSON.stringify([alpha, s.logs]).includes('SECRET-CODE'));
+  }
+});
+
+test('a second /lead Confirm, and a Confirm after Cancel, do nothing', async (t) => {
+  // mutation: a new consumed Set in forProject() -> two events
+  const s = setup(t);
+  const click = (action, ms) => s.run(fakeInteraction({ customId: `ab:lead:${action}:alpha:${ms}`, channelId: 'C1', user: 'U1', ephemeral: true }));
+  assert.strictEqual(only(await click('restart', T0)), 'running…');
+  assert.strictEqual(only(await click('restart', T0)), 'already confirmed');
+  assert.strictEqual(only(await click('cancel', T0 - 1)), 'cancelled');
+  assert.strictEqual(only(await click('restart', T0 - 1)), 'already confirmed');
+  assert.deepStrictEqual(Object.entries(s.all()).map(([p, e]) => [p, e.length]), [['alpha', 1]]);
+});
+
+test('another bridge answers no command, and still takes the forms and buttons of its own project', async (t) => {
+  // mutation: drop the NO_COMMANDS refusal -> a pause typed in beta's channel reaches alpha
+  const s = setup(t, { bot: 'alpha' });
+  for (const name of ['pause', 'status', 'gauth']) {
+    const i = await s.run(fakeCommand({ name, channelId: 'C2' }));
+    assert.deepStrictEqual([only(i), i.deferredReplies.length], ["This bot has no commands any more; use the agent-board bot's.", 0]);
+  }
+  assert.deepStrictEqual(s.all(), {});
+  assert.strictEqual(only(await s.run(fakeInteraction({ customId: `ab:lead:restart:alpha:${T0}`, user: 'U1', ephemeral: true }))), 'running…');
+  assert.strictEqual(only(await s.run(fakeModal({ customId: 'ab:modal:idea:alpha', fields: { title: 't', text: 'x' } }))), '💡 noted for alpha');
+  assert.strictEqual(s.all().alpha.length, 2);
+});
+
+test('/new-project keeps its own rule: the host\'s home channel, whatever project a channel has', async (t) => {
+  const s = setup(t);
+  assert.strictEqual(only(await s.run(fakeCommand({ name: 'new-project', channelId: 'C1' }))), 'Use /new-project in #agent-board.');
+  assert.strictEqual((await s.run(fakeCommand({ name: 'new-project', channelId: 'H1' }))).modals.length, 1);
+  assert.deepStrictEqual(Object.keys(s.all()), ['agent-board']);
+});
diff --git a/tools/discord-bridge/test/own_commands.test.js b/tools/discord-bridge/test/own_commands.test.js
index e3e9c96c..2a6eca84 100644
--- a/tools/discord-bridge/test/own_commands.test.js
+++ b/tools/discord-bridge/test/own_commands.test.js
@@ -1,6 +1,6 @@
 'use strict';
-// What a project bot answers to every command it keeps, in its home channel and without a `project` option, and the
-// event each one writes. Every expected text, form and event is a literal. /approvals is not here.
+// What the agent-board bot answers to every command typed in the channel of another project (alpha), and the event each one
+// writes into that project's folder. Nothing goes to the agent-board folder's events. Every expected text, form and event is a literal. /approvals is not here.
 const test = require('node:test');
 const assert = require('node:assert');
 const fs = require('node:fs');
@@ -17,21 +17,25 @@ const VIEWS = {
   leads: { alpha: { window: 'claude', pane: '%3', pid: 4242, state: 'idle', holds_bot: true, context_pct: 41, session_id: 'sess-abc', doc: DOC, doc_age_s: 540 } },
 };
 
-// <root>/alpha is the project bot's folder; views.json is in the shared one.
+// <root>/alpha is the channel's project, <root>/agent-board the bridge's own folder; views.json is in the shared one.
 function setup(t) {
   const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dbo-'));
   t.after(() => fs.rmSync(root, { recursive: true, force: true }));
   const dir = path.join(root, 'alpha');
-  for (const d of [dir, path.join(root, '_shared')]) fs.mkdirSync(d, { recursive: true });
+  const host = path.join(root, 'agent-board');
+  for (const d of [dir, host, path.join(root, '_shared')]) fs.mkdirSync(d, { recursive: true });
   fs.writeFileSync(path.join(root, '_shared', 'views.json'), JSON.stringify(VIEWS));
   fs.writeFileSync(path.join(dir, 'bridge.json'), JSON.stringify({ channel: 'C1', user: 'U1' }));
-  fs.writeFileSync(path.join(dir, '.env'), 'DISCORD_BOT_TOKEN=TOK.abc.SECRETSECRETSECRET\n');
+  fs.writeFileSync(path.join(host, 'bridge.json'), JSON.stringify({ channel: 'H1', user: 'U1' }));
+  fs.writeFileSync(path.join(host, 'access.json'), JSON.stringify({ allowFrom: ['U1', 'U7'] })); // U7: the host's allowlist is not alpha's
+  fs.writeFileSync(path.join(host, '.env'), 'DISCORD_BOT_TOKEN=TOK.abc.SECRETSECRETSECRET\n');
   fs.writeFileSync(path.join(dir, 'access.json'), JSON.stringify({ allowFrom: ['U1'] }));
   fs.writeFileSync(path.join(dir, 'lead-state.json'), JSON.stringify({ at: '2023-11-14T22:13:20.000Z', state: 'ready' })); // NOW
-  const bridge = createBridge({ dir, client: new FakeClient({ guildId: 'G1' }), now: () => NOW, sleep: async () => {} });
+  const bridge = createBridge({ dir: host, client: new FakeClient({ guildId: 'G1' }), now: () => NOW, sleep: async () => {} });
   const events = () => {
     try { return fs.readdirSync(path.join(dir, 'events')).sort().map((n) => JSON.parse(fs.readFileSync(path.join(dir, 'events', n), 'utf8'))); } catch { return []; }
   };
+  t.after(() => assert.ok(!fs.existsSync(path.join(host, 'events')), 'an event in the agent-board folder'));
   const run = async (i) => { await bridge.onInteraction(i); return i; };
   return { events, run };
 }
```

```json:metadata
{"files": ["tools/discord-bridge/bridge.js", "tools/discord-bridge/lib/commands.js", "tools/discord-bridge/test/commands.test.js", "tools/discord-bridge/test/host_commands.test.js", "tools/discord-bridge/test/own_commands.test.js"], "verifyCommand": "node --test --test-reporter=tap tools/discord-bridge/test/*.test.js", "acceptanceCriteria": ["On connect the host registers 14 commands and every other bridge an empty list; a failure is logged and tried again at the next connection", "A command in alpha's channel, or in a thread under it (cached by discord.js or not), writes its event to alpha's folder and nothing to the host's", "No project: `Use this in a project's channel.`, private, no event. Two claims: refused and logged with the names, no event", "The project's allowlist decides: a user of the host's alone gets `Not authorized.` and a `rejected` event in the project's folder", "A form or button whose id names another project than the channel's is refused, on the host and on a project's own bridge, with a `rejected` event and no code in an event or log", "A second Confirm, and a Confirm after Cancel, write no event", "Another bridge answers no command (one a client still shows after a failed registration), and still takes the forms and buttons of its own project", "`/new-project`, `/source` and `/sources` keep their rules: their test files are unchanged and green", "Every answer and event literal of `own_commands.test.js` is unchanged; only its setup moves to the host bridge"], "modelTier": "mechanical"}
```

---

### Task 8: Round trip: command, board, answer

**Goal:** Tests that run a command through the real bridge and the real board code and back to the interaction.

**Files:**
- Create: `tools/discord-bridge/test/roundtrip_commands.test.js`

**Acceptance Criteria:**
- [ ] `/lead restart` with no lead pane: two Confirms, one `engine pane start --role lead --session alpha --project alpha`, its output on the clicked interaction, alpha's outbox empty, the audit row in alpha's folder
- [ ] `/gauth`: the URL, the result and the sweep's timeout reach the same interaction; an answer after 14 minutes is dropped and nothing is posted
- [ ] `/ideas` with a failing board: one post in alpha's outbox and one audit row
- [ ] Alpha's session closed: `/status`, `/approvals` and `/lead restart` say so in alpha's channel
- [ ] The driver's tmux, tmux-ctl and gcloud are fakes; `TC_STATE`, `HOME`, `TC_IDEAS_DIR` and `TC_ENGINE_DIR` are scratch

**Verify:** `node --test --test-reporter=tap tools/discord-bridge/test/roundtrip_commands.test.js` → exit 0, `# pass 5`, `# fail 0`

**Steps:**

- [ ] **Step 1:** Apply the patch below. One new test file; its Python driver loads the real `board/` modules.
- [ ] **Step 2:** Check that the tests bite, one change at a time, and undo each: undo Task 1 → the first three tests fail; undo Task 2's `except` → the fourth; undo Task 3 → the fifth.
- [ ] **Step 3:** Run the Verify command.
- [ ] **Step 4:** Commit only this task's files, ending with the attribution trailer your harness specifies: `git commit -m "test(discord): round trip of the commands of another project"`.

**Patch:**

```diff
diff --git a/tools/discord-bridge/test/roundtrip_commands.test.js b/tools/discord-bridge/test/roundtrip_commands.test.js
new file mode 100644
index 00000000..eeb29a99
--- /dev/null
+++ b/tools/discord-bridge/test/roundtrip_commands.test.js
@@ -0,0 +1,140 @@
+'use strict';
+// The whole route of a slash command: typed in alpha's channel, received by the agent-board bridge, its event taken from
+// alpha's folder by the real board code (python3), the answer written to the agent-board outbox and put on the kept interaction.
+// tmux, tmux-ctl and gcloud are fakes in the driver; Discord is the fake client; TC_STATE and HOME are scratch.
+const test = require('node:test');
+const assert = require('node:assert');
+const fs = require('node:fs');
+const os = require('node:os');
+const path = require('node:path');
+const { execFileSync } = require('node:child_process');
+const { createBridge } = require('../bridge');
+const { FakeClient, fakeCommand, fakeModal, fakeInteraction } = require('./fake-client');
+
+const BOARD = path.join(__dirname, '..', '..', '..', 'board');
+// argv: board dir, step, clock in s. Prints {ran: the tmux-ctl argvs, lines: the lines for the lead}.
+const DRIVER = `
+import json, sys
+sys.path.insert(0, sys.argv[1])
+import discord_commands as cmds, discord_controls as dc, discord_views, tc_env
+step, now = sys.argv[2], float(sys.argv[3])
+ran, lines = [], []
+class Gauth:
+    GauthError = type("GauthError", (Exception,), {})
+    load_config = staticmethod(lambda p: {})
+    status = staticmethod(lambda p: "idle")
+    start = close = staticmethod(lambda p: None)
+    read_url = staticmethod(lambda p, timeout=0: "https://accounts.example/sign-in")
+    send_code = staticmethod(lambda p, code: None)
+    result = staticmethod(lambda p: ("ok", ""))
+    token_check = staticmethod(lambda cfg: "token ok")
+def tmux(*a, check=False):   # alpha's session is open and has no lead pane
+    return {"list-sessions": "alpha~|~~|~\\n", "list-windows": "shell~|~@1~|~%1\\n"}.get(a[0], "")
+def run(argv):
+    ran.append([str(x) for x in argv[1:]])
+    return "started alpha: pane %9"
+def add(project, line):
+    if step == "broken":
+        raise OSError("disk gone")
+    lines.append([project, line])
+cmds.gauth, cmds._tmux, cmds._clock, cmds._sleep = Gauth, tmux, lambda: now, lambda s: None
+if step == "sweep":
+    cmds.gauth_sweep(now)
+elif step == "views":   # no session at all
+    discord_views.write([], {}, now, closed=discord_views.closed_projects([]))
+else:
+    dc.consume_events(tc_env.discord_dir("alpha"), "alpha", {}, run, add, spawn=lambda fn: fn())
+print(json.dumps({"ran": ran, "lines": lines}))
+`;
+
+function setup(t) {
+  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dbrc-'));
+  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
+  const dirOf = (p) => path.join(root, 'discord', p);
+  for (const [project, channel] of [['agent-board', 'H1'], ['alpha', 'C1']]) {
+    fs.mkdirSync(path.join(dirOf(project), 'outbox'), { recursive: true });
+    fs.writeFileSync(path.join(dirOf(project), 'bridge.json'), JSON.stringify({ channel, user: 'U1' }));
+    fs.writeFileSync(path.join(dirOf(project), 'access.json'), JSON.stringify({ allowFrom: ['U1'] }));
+    fs.writeFileSync(path.join(dirOf(project), '.env'), 'DISCORD_BOT_TOKEN=TOK.abc.SECRETSECRETSECRET\n');
+  }
+  fs.mkdirSync(path.join(root, 'home'));
+  const clock = { ms: 1800000000000 };
+  const views = (v) => { fs.mkdirSync(path.join(root, 'discord', '_shared'), { recursive: true }); fs.writeFileSync(path.join(root, 'discord', '_shared', 'views.json'), JSON.stringify(v)); };
+  const client = new FakeClient({ guildId: 'G1' });
+  const bridge = createBridge({ dir: dirOf('agent-board'), client, now: () => clock.ms, sleep: async () => {} });
+  const board = (step) => JSON.parse(execFileSync('python3', ['-I', '-B', '-c', DRIVER, BOARD, step, String(clock.ms / 1000)], {
+    env: { PATH: process.env.PATH, HOME: path.join(root, 'home'), TC_STATE: root, TC_IDEAS_DIR: path.join(root, 'ideas'), TC_ENGINE_DIR: path.join(root, 'engine') },
+    encoding: 'utf8', timeout: 10000, stdio: 'pipe',
+  }));
+  const ops = (p) => fs.readdirSync(path.join(dirOf(p), 'outbox')).filter((n) => n.endsWith('.json')).sort().map((n) => JSON.parse(fs.readFileSync(path.join(dirOf(p), 'outbox', n), 'utf8')));
+  const audit = (p) => { try { return fs.readFileSync(path.join(dirOf(p), 'audit.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).map((r) => [r.target, r.result]); } catch { return []; } };
+  const run = async (i) => { await bridge.onInteraction(i); return i; };
+  return { dirOf, clock, views, client, bridge, board, ops, audit, run };
+}
+const sends = (s) => s.client.callsOf('send').map((c) => [c.target, c.payload.content]);
+
+test('/lead restart in alpha\'s channel, no lead pane: a start is offered, run once and answered on the click', async (t) => {
+  const s = setup(t);
+  s.views({ projects: ['alpha'], approvals: { alpha: { desk: true, read: true, items: [] } }, leads: {} });
+  const ask = await s.run(fakeCommand({ name: 'lead', options: { action: 'restart' }, channelId: 'C1' }));
+  const confirm = ask.replies[0].components[0].components[0].custom_id;
+  const click = await s.run(fakeInteraction({ customId: confirm, channelId: 'C1', user: 'U1', ephemeral: true, id: 'iid-1' }));
+  await s.run(fakeInteraction({ customId: confirm, channelId: 'C1', user: 'U1', ephemeral: true, id: 'iid-2' }));
+  assert.deepStrictEqual(s.board('consume').ran, [['engine', 'pane', 'start', '--role', 'lead', '--session', 'alpha', '--project', 'alpha']]);
+  assert.deepStrictEqual([s.ops('alpha'), s.ops('agent-board').map((o) => [o.op, o.iid])], [[], [['ireply', 'iid-1']]]);
+  await s.bridge.tick();
+  assert.deepStrictEqual(click.edits.map((e) => e.content), ['ℹ️ started alpha: pane %9']);
+  assert.deepStrictEqual([sends(s), s.audit('alpha'), s.audit('agent-board')], [[], [['alpha:lead:restart', 'restarted']], []]);
+});
+
+test('/gauth in alpha\'s channel: the URL and the result reach the same interaction, privately', async (t) => {
+  const s = setup(t);
+  const ask = await s.run(fakeCommand({ name: 'gauth', channelId: 'C1', id: 'iid-g' }));
+  s.board('consume');
+  await s.bridge.tick();
+  assert.match(ask.edits[0].content, /https:\/\/accounts\.example\/sign-in/);
+  const button = ask.edits[0].components[0].components[0].custom_id;
+  const form = await s.run(fakeInteraction({ customId: button, channelId: 'C1', user: 'U1', ephemeral: true }));
+  await s.run(fakeModal({ customId: form.modals[0].custom_id, channelId: 'C1', fields: { code: 'abc' } }));
+  s.board('consume');
+  await s.bridge.tick();
+  assert.match(ask.edits[1].content, /authenticated: token ok/);
+  assert.deepStrictEqual([sends(s), s.ops('alpha')], [[], []]);
+  assert.deepStrictEqual(s.audit('alpha').map(([, r]) => r), ['url sent', 'authenticated']);
+});
+
+test('/gauth answers: the sweep\'s reaches the interaction; one after 14 minutes is dropped, never posted', async (t) => {
+  const s = setup(t);
+  const ask = await s.run(fakeCommand({ name: 'gauth', channelId: 'C1', id: 'iid-g' }));
+  s.board('consume');
+  await s.bridge.tick();
+  s.clock.ms += 601 * 1000;
+  s.board('sweep');
+  await s.bridge.tick();
+  assert.match(ask.edits[1].content, /gauth for alpha timed out/);
+  const late = await s.run(fakeCommand({ name: 'gauth', channelId: 'C1', id: 'iid-h' }));
+  s.board('consume'); // the URL is in the outbox; the bridge gets to it too late
+  s.clock.ms += 841 * 1000;
+  await s.bridge.tick();
+  assert.deepStrictEqual([late.edits, sends(s), s.ops('agent-board')], [[], [], []]);
+});
+
+test('/ideas that the board cannot pass on: one line for alpha\'s own channel, one audit row', async (t) => {
+  const s = setup(t);
+  fs.writeFileSync(path.join(s.dirOf('alpha'), 'lead-state.json'), JSON.stringify({ state: 'ready', at: new Date(s.clock.ms).toISOString() }));
+  const ask = await s.run(fakeCommand({ name: 'ideas', channelId: 'C1' }));
+  assert.strictEqual(ask.replies[0].content, 'asked the alpha lead, about 1 min');
+  s.board('broken');
+  assert.deepStrictEqual(s.ops('alpha').map((o) => [o.op, o.text]),
+    [['post', 'ℹ️ /ideas was not sent: the board could not pass it to the lead; run it again, or ask the lead in this channel']]);
+  assert.deepStrictEqual([s.ops('agent-board'), s.audit('alpha')], [[], [['ideas:alpha', 'failed']]]);
+});
+
+test('with alpha\'s session closed, /status, /approvals and /lead restart say so in its channel', async (t) => {
+  const s = setup(t);
+  s.board('views');
+  const say = async (name, options) => (await s.run(fakeCommand({ name, options, channelId: 'C1' }))).replies[0].content;
+  assert.strictEqual(await say('status'), 'ℹ️ **alpha** · session closed');
+  assert.strictEqual(await say('approvals'), 'The alpha session is closed.');
+  assert.strictEqual(await say('lead', { action: 'restart' }), 'ℹ️ the alpha session is closed; open it with `agent-board dev` and retry');
+});
```

```json:metadata
{"files": ["tools/discord-bridge/test/roundtrip_commands.test.js"], "verifyCommand": "node --test --test-reporter=tap tools/discord-bridge/test/roundtrip_commands.test.js", "acceptanceCriteria": ["`/lead restart` with no lead pane: two Confirms, one `engine pane start --role lead --session alpha --project alpha`, its output on the clicked interaction, alpha's outbox empty, the audit row in alpha's folder", "`/gauth`: the URL, the result and the sweep's timeout reach the same interaction; an answer after 14 minutes is dropped and nothing is posted", "`/ideas` with a failing board: one post in alpha's outbox and one audit row", "Alpha's session closed: `/status`, `/approvals` and `/lead restart` say so in alpha's channel", "The driver's tmux, tmux-ctl and gcloud are fakes; `TC_STATE`, `HOME`, `TC_IDEAS_DIR` and `TC_ENGINE_DIR` are scratch"], "modelTier": "mechanical", "review": "skip"}
```

---

### Task 9: Documents

**Goal:** INSTALL and ARCHITECTURE say who registers, how the project is found, and when slash commands stop.

**Files:**
- Modify: `docs/ARCHITECTURE.md`
- Modify: `docs/INSTALL.md`

**Acceptance Criteria:**
- [ ] `docs/INSTALL.md` "Slash commands" says which bot has them, which project they act on, that they stop while the `agent-board` bridge is down, and that an upgrade restarts the board and all bridges together
- [ ] `docs/ARCHITECTURE.md` has a "Slash commands" section on the lookup, the acting project and the answer route, and its state-file rows name the second writer of `events/`

**Verify:** `grep -q '^## Slash commands' docs/ARCHITECTURE.md && grep -q 'Only the .agent-board. bot has slash commands' docs/INSTALL.md && ! grep -q 'bot answers slash commands' docs/INSTALL.md` → exit 0

**Steps:**

- [ ] **Step 1:** Apply the patch below. Two documents.
- [ ] **Step 2:** Run the Verify command.
- [ ] **Step 3:** Commit only this task's files, ending with the attribution trailer your harness specifies: `git commit -m "docs: one slash-command list on the agent-board bot"`.

**Patch:**

```diff
diff --git a/docs/ARCHITECTURE.md b/docs/ARCHITECTURE.md
index 98533b75..f9db06fe 100644
--- a/docs/ARCHITECTURE.md
+++ b/docs/ARCHITECTURE.md
@@ -306,6 +306,16 @@ The remote-ask guard (`claude/plugin/scripts/remote-ask-guard.sh`, rule 2b) trea
 
 The remote marker is `<state>/remote/<session id>`, where `<state>` is the tmux-ctl state directory (`TC_STATE`), a different base from the discord dir above. A fresh lead after a swap has a new session id, and the old marker is not copied to it.
 
+## Slash commands
+
+Only the bridge of `agent-board` (`tc_env.HOST_PROJECT`, `commands.SOURCE_PROJECT`) registers slash commands (spec `docs/superpowers/specs/2026-12-31-one-slash-command-list-design.md`). Every other bridge sets an empty list for its bot at each connection, which removes what it registered before. No slash command works while the `agent-board` bridge is down.
+
+1. **Which project.** `tools/discord-bridge/lib/projects.js` looks for the project folder whose `bridge.json` `channel` is the interaction's channel, or the parent of its thread. It reads the files at every interaction, so a new project needs no restart. No folder, or more than one: refused. `/new-project`, `/source` and `/sources` skip this step and act on `agent-board`.
+2. **Acting.** `lib/commands.js` runs with that project's `access.json`, `lead-state.json` and `events/`. The board takes the event in that project's controls step and audits it in its `audit.jsonl`. A form or button carries its project in its id; when that is not the channel's project it is refused.
+3. **Answering.** Only the process that received an interaction can answer it, so `board/discord_commands.py` writes every `ireply` op to the outbox of `agent-board`. After 14 minutes a private answer is dropped and any other is posted in the channel the command came from (`asked_in` in `bridge-state.json`).
+
+A project that has a home channel and no open session is marked `closed` in `views.json` (`discord_views.closed_projects`); `/status`, `/approvals` and `/lead restart` say so.
+
 ## Ideas inbox
 
 `board/ideas.py` owns `${TC_IDEAS_DIR:-~/.local/state/agent-board/ideas}/<project>.md` (an older `~/.claude/ideas/<project>.md` is copied across on first use, and the original stays). Each idea is `- [ ] YYYY-MM-DD HH:MM · text` with indented detail lines; `[x]` means taken up (`→ <spec>`), `[-]` dropped (or `→ moved to <project>`). Ideas are never deleted. Writers take an exclusive `fcntl` lock on `<file>.lock`. Edits address an idea by a key and raise `Stale` (HTTP 409) if the file changed underneath. The lead files `idea:` messages here and only reads the file once a plan is finished.
@@ -492,7 +502,7 @@ Runtime state lives in `TC_STATE`, default `${TMPDIR:-/tmp}/tmux-ctl-$UID/`. It
 | `~/.local/state/agent-board/discord/<p>/bridge-state.json` | bridge | board, `tmux-ctl discord status`. Also `prompts: {"<key>": "<message id>"}`, the newest 200 prompt posts |
 | `~/.local/state/agent-board/discord/<p>/feed-state.json` | board (dedupe, card throttle) | board |
 | `~/.local/state/agent-board/discord/<p>/controls-state.json` (+ `controls-state.lock`) | board (`discord_controls`, under `flock`, written via `.tmp` + rename) | board. Open prompts: `{"prompts": {"<key>": {"window","pane","tool","lines","ts"}}}`. Kept apart from `feed-state.json` because `discord_feed.tick` rewrites that file whole |
-| `~/.local/state/agent-board/discord/<p>/events/<ts>-<id>.json` | bridge (`.tmp` + rename) | board (inbound). Each file is handled once and deleted. Shapes: `{"type":"perm","key","choice":"allow"\|"deny","user","message_id","ts"}` for a prompt button; `{"type":"click","custom_id","user","message_id","channel_id","ts"}` for any other `ab:` button; `{"type":"react","emoji","message_id","excerpt","user","ts"}` for one of the five reactions (`✅ ❌ 🛑 ▶️ ⏭️`) |
+| `~/.local/state/agent-board/discord/<p>/events/<ts>-<id>.json` | bridge, and the `agent-board` bridge for a slash command typed in `<p>`'s channel (`.tmp` + rename) | board (inbound). Each file is handled once and deleted. Shapes: `{"type":"perm","key","choice":"allow"\|"deny","user","message_id","ts"}` for a prompt button; `{"type":"click","custom_id","user","message_id","channel_id","ts"}` for any other `ab:` button; `{"type":"react","emoji","message_id","excerpt","user","ts"}` for one of the five reactions (`✅ ❌ 🛑 ▶️ ⏭️`) |
 | `~/.local/state/agent-board/discord/<p>/events/failed/<name>` | board | an event file that does not parse, or is not a JSON object, is moved here |
 | `~/.local/state/agent-board/discord/<p>/bridge.json`, `bridge.pid`, `bridge.log`, `audit.jsonl` | `tmux-ctl discord channel`, bridge, board audit | bridge, `tmux-ctl discord audit` |
 | `~/.local/state/agent-board/discord/<p>/watch-state.json` | bridge (`watchTick`) | bridge. `{"armed", "down", "last"}`: whether the project was in queue mode in the last heartbeat read and whether the down post was made |
@@ -501,7 +511,7 @@ Runtime state lives in `TC_STATE`, default `${TMPDIR:-/tmp}/tmux-ctl-$UID/`. It
 | `~/.local/state/agent-board/discord/sent.jsonl` (+ `.1`) | bridge (`engine/lib/discord/sent_log.js`) and `remote-ask-guard.sh` (`board/discord_shape.py` `log_sent`) | nobody yet; kept to measure the message shape. One row per sent message, never its text: `{"ts","path":"engine"\|"board"\|"bridge"\|"reply","writer","length","hash","headline","passed","refusals","forced"}`. Rotated to `.1` at 1,000,000 bytes; `AB_SENT_LOG` overrides the path |
 | `~/.local/state/agent-board/discord/sent-state.json` | `remote-ask-guard.sh` | `remote-ask-guard.sh`. Refusals per reply text hash, `{"<hash>": {"n", "ts"}}`, for the third-send pass; entries older than a day do not count |
 | `~/.local/state/agent-board/discord/_shared/` (mode 700) | the rows below | what the project bots share; no bot runs on it, and `bridge.js` refuses a folder starting with `_` |
-| `…/_shared/views.json` (+ `views.lock`) | board (`discord_views.write`, once per tick) | the bridges (`/status`, `/queue`, `/approvals` and the other listing commands), board (`discord_commands`, `discord_views.known`) |
+| `…/_shared/views.json` (+ `views.lock`) | board (`discord_views.write`, once per tick) | the `agent-board` bridge (`/status`, `/queue`, `/approvals` and the other listing commands), board (`discord_commands`, `discord_views.known`) |
 | `…/_shared/ideas/` (`req-<id>.json`, `post-<id>.json`, `state.lock`) | `discord_ideas` (board: `/ideas`, clicks, expiry; `tmux-ctl discord ideas-post`) | `discord_ideas` |
 | `…/_shared/gauth-pending.json` | board (`discord_commands`, `/gauth`) | board (`discord_commands.gauth_sweep`, which closes expired ones) |
 | `…/_shared/evidence/<project>-<task>.json` | `tmux-ctl discord merge-request` (`discord_merge`), with the desk on | `discord_merge` when the merge question is answered |
diff --git a/docs/INSTALL.md b/docs/INSTALL.md
index 0f052cfd..9a3ba7cb 100644
--- a/docs/INSTALL.md
+++ b/docs/INSTALL.md
@@ -339,7 +339,7 @@ Reach a dev lead from your phone through a Discord bot. One bot per project; onl
 5. `tmux-ctl discord audit [--since <ISO>]` prints the bridge's audit log as `<ts> <user> <action> <target> <result>` (`audit: none` when there is none).
 6. Restart what is already running. The bridge and the engine decide about the engine desk when they start, so after you install or upgrade the desk restart the bridge (`tmux-ctl discord bridge stop`, then `tmux-ctl discord bridge start`); a running engine takes it at its next start. A lead takes the Discord plugin when it starts, so restart one that runs without it (`agent-board lead --continue`, or Restart orchestrator on the board); the engine's watchdog does that for an idle one while nobody holds the bot.
 
-**Slash commands.** Each project's bot answers slash commands, from allowlisted users only, about its own project. `/new-project`, `/source` and `/sources` exist on the `agent-board` bot alone.
+**Slash commands.** Only the `agent-board` bot has slash commands, so Discord lists each one once. A command acts on the project whose home channel you type it in, or whose channel's thread; you must be on that project's allowlist. In any other channel, and in a direct message, the answer is `Use this in a project's channel.` `/new-project` works in `#agent-board` only; `/source` and `/sources` are the scout's. While the bridge of `agent-board` is down, no slash command works in any channel; buttons, cards and typed messages go through each project's own bot and still do. When you upgrade from a version in which every bot had commands, restart the board and every project's bridge together: an old bridge keeps its commands listed until it restarts, and an old board sends its answers to the wrong bot.
 
 **New project from the phone (`/new-project`).** It runs on the bot of the project named `agent-board`, in that project's home channel (`#agent-board`); elsewhere it answers `Use /new-project in #agent-board.` The board serves that bot whether or not the `agent-board` session is open, so the Mac only has to be on with the board running. The bot needs **Manage Channels** and the eight home-channel permissions on its role, server-wide: it grants those eight to the new bot, and Discord lets a bot grant only permissions it holds in the server. A grant in `#agent-board` alone is not enough.
 
```

```json:metadata
{"files": ["docs/ARCHITECTURE.md", "docs/INSTALL.md"], "verifyCommand": "grep -q '^## Slash commands' docs/ARCHITECTURE.md && grep -q 'Only the .agent-board. bot has slash commands' docs/INSTALL.md && ! grep -q 'bot answers slash commands' docs/INSTALL.md", "acceptanceCriteria": ["`docs/INSTALL.md` \"Slash commands\" says which bot has them, which project they act on, that they stop while the `agent-board` bridge is down, and that an upgrade restarts the board and all bridges together", "`docs/ARCHITECTURE.md` has a \"Slash commands\" section on the lookup, the acting project and the answer route, and its state-file rows name the second writer of `events/`"], "modelTier": "mechanical", "review": "skip"}
```
