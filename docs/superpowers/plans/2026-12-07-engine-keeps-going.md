# Engine keeps going Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An overnight engine queue that does not stop on a worker's scratch work, where one answer settles one decision, that idles (not exits) while specs wait on the user, and whose approval holds are answerable from Discord buttons.

**Architecture:** The hold hook (`engine/lib/engine/hold.js`) learns a scratch-path shape and file passes keyed by (spec, rule, realpath). The core (`engine/lib/engine/core.js`) stamps a policy approval in the answer's own transaction, idles on parked specs until a true end or an `engine stop`, records metrics once per spec end without blocking, and treats a held answer as settled. The desk (`engine/lib/desk/`) gives hold cards Approve/Deny buttons bound to the wait and its call hash; the bridge passes those taps and applies card edits. `board/metrics.py` `find_plan` reads each branch's plans in two git processes.

**Tech Stack:** node ≥ 22.13 (`node:test`, `node:sqlite`), python 3 (`unittest`), zsh/bash test scripts, discord.js fakes in `tools/discord-bridge/test`.

**Spec:** `docs/superpowers/specs/2026-12-07-engine-keeps-going-design.md` (read it whole, including §7–§9 and "Lead's calls" 1–9: every lead's call stands as written).

**How this plan is run:** lead-run by teammates, never through the engine. `engine/lib/engine/hold.js`, `engine/bin/hold.js`, `claude/plugin/scripts/engine-hold.sh`, `board/metrics.py` and `claude/plugin/skills/queue-mode/**` are on the protected list (`docs/superpowers/improve/protected.txt`); an engine-run worker would hold on them by design. Task 20 is lead-only.

**Planner's assumptions (1–4, 6, 7 confirmed by the lead on 2026-12-07; 5 was overruled and is now the lead's ruling; 8 and 9 are new):**
1. `tmux-ctl engine stop` is refused while any spec is running, integrating or queued (the spec calls it "the way to end an idling engine"; a stop mid-job would write a morning report over unfinished work). It ends an engine that is idle on parked specs, or has nothing left.
2. The spec says the lead's Engine queue lines are in `claude/orchestrator.md`; commit d2bcc7f1 moved them to `claude/plugin/skills/queue-mode/SKILL.md` (lines 66–71). Task 17 edits them there.
3. "The board's needs-you list drops it" (§7): the only board surface that lists engine waits is `<project>.stale.json` in the tasks window (`board/taskwin.py` `_read_stale`); no other board file reads the engine's `waits`. Task 12 drops the entry there; no board code changes.
4. A hold card has two buttons, Approve and Deny. `fail` stays a terminal answer (`tmux-ctl engine signal <spec> fail`).
5. Lead's ruling (2026-12-07): `git_clean` holds need the confirm tap too, like `git_push`, `pr_merge`, `git_reset_hard` and `git_branch_force_delete`: five confirm-first rules.
6. The scratch shape is "strictly below the scratchpad directory" for writes as for `rm` (the spec's `(/|$)` would also match the directory itself, which no file write can target).
7. Signals gain the wait id they answer (Task 13): a signal drained after its spec re-parked on another question is dropped, never applied to the newer question (spec anti-goal: an approval that covers a different call).
8. §8's size check lives in the core's one resume site (`core.js` dispatch, the `backend.resume` call), not in `strategy/spec_driven.js`: the strategy is pure (it reads no disk) and keeps `RESUME_FIX_ROUNDS`; the core decides resume or fresh for whatever job the strategy asked to resume. That one site serves fix rounds, bounces and a held worker's restart. `engine pane restart`, which §8 also names, does not exist at this base (grep finds no such command); the spec that adds it must route its resume through the same check.
9. §9's "counted in the morning report" is one line per spec, `- Agent calls denied: <n>`, in `queue_report.js` `render`.

```json:manifest
{"spec": "docs/superpowers/specs/2026-12-07-engine-keeps-going-design.md", "base": "5428bb796b4c455095cbf81a4d9e75c1254e6a06",
 "depends_on": [],
 "writes": [
  {"path": "engine/lib/engine/hold.js", "mode": "modify"},
  {"path": "engine/lib/engine/policy.js", "mode": "modify"},
  {"path": "engine/lib/engine/core.js", "mode": "modify"},
  {"path": "engine/lib/engine/db.js", "mode": "modify"},
  {"path": "engine/lib/engine/queue.js", "mode": "modify"},
  {"path": "engine/lib/engine/cli.js", "mode": "modify"},
  {"path": "engine/lib/engine/lead.js", "mode": "modify"},
  {"path": "engine/lib/engine/inbox.js", "mode": "modify"},
  {"path": "engine/lib/engine/integrate.js", "mode": "modify"},
  {"path": "engine/lib/engine/queue_report.js", "mode": "modify"},
  {"path": "engine/test/engine_hold.test.js", "mode": "modify"},
  {"path": "engine/test/engine_queue_report.test.js", "mode": "modify"},
  {"path": "engine/test/engine_fix_session.test.js", "mode": "create"},
  {"path": "engine/lib/desk/cards.js", "mode": "modify"},
  {"path": "engine/lib/desk/index.js", "mode": "modify"},
  {"path": "engine/lib/desk/actions.js", "mode": "modify"},
  {"path": "bin/tmux-ctl", "mode": "modify"},
  {"path": "board/metrics.py", "mode": "modify"},
  {"path": "tools/discord-bridge/lib/desk.js", "mode": "modify"},
  {"path": "tools/discord-bridge/bridge.js", "mode": "modify"},
  {"path": "tools/discord-bridge/test/desk.test.js", "mode": "modify"},
  {"path": "claude/hooks/tests/test-engine-hold.sh", "mode": "modify"},
  {"path": "claude/plugin/skills/queue-mode/SKILL.md", "mode": "modify"},
  {"path": "docs/superpowers/specs/2026-11-25-engine-desk-design.md", "mode": "modify"},
  {"path": "engine/test/engine_holds_core.test.js", "mode": "modify"},
  {"path": "engine/test/engine_queue_parking.test.js", "mode": "modify"},
  {"path": "engine/test/engine_stale_wait.test.js", "mode": "modify"},
  {"path": "engine/test/desk_core.test.js", "mode": "modify"},
  {"path": "engine/test/engine_scratch.test.js", "mode": "create"},
  {"path": "engine/test/engine_file_pass.test.js", "mode": "create"},
  {"path": "engine/test/engine_policy_answer.test.js", "mode": "create"},
  {"path": "engine/test/engine_idle.test.js", "mode": "create"},
  {"path": "engine/test/engine_stop.test.js", "mode": "create"},
  {"path": "engine/test/engine_metrics_record.test.js", "mode": "create"},
  {"path": "engine/test/desk_hold.test.js", "mode": "create"},
  {"path": "engine/test/engine_answer_held.test.js", "mode": "create"},
  {"path": "engine/test/engine_status_answered.test.js", "mode": "create"},
  {"path": "engine/test/desk_hold_answered.test.js", "mode": "create"},
  {"path": "board/tests/test_metrics_find_plan.py", "mode": "create"}],
 "reads": ["engine/bin/hold.js", "claude/plugin/scripts/engine-hold.sh", "engine/lib/improve.js", "engine/lib/engine/steps.js", "engine/lib/engine/feed.js", "engine/lib/desk/pass.js", "engine/lib/desk/schema.js", "engine/test/engine_helpers.js", "engine/lib/engine/strategy/spec_driven.js", "board/ctxsize.py", "claude/plugin/hooks/hooks.json", "tools/discord-bridge/test/fake-client.js", "tools/tests/test_engine_start.zsh", "tools/tests/all.zsh", "board/tests/metrics_fixtures.py", "board/taskwin.py", "docs/superpowers/engine.json", "docs/superpowers/improve/protected.txt"],
 "produces": ["hold scratch exemption", "engine.json hold_allow_paths", "file hold pass", "engine idle on parked specs", "tmux-ctl engine stop", "desk hold buttons", "desk card edit", "answer_held lead line", "fix_session event", "agent_denied event", "engine.json fix_resume_max_tokens"],
 "consumes": [],
 "tests": ["engine/test/engine_scratch.test.js", "engine/test/engine_file_pass.test.js", "engine/test/engine_policy_answer.test.js", "engine/test/engine_idle.test.js", "engine/test/engine_stop.test.js", "engine/test/engine_metrics_record.test.js", "engine/test/desk_hold.test.js", "engine/test/engine_answer_held.test.js", "engine/test/engine_status_answered.test.js", "engine/test/desk_hold_answered.test.js", "engine/test/engine_fix_session.test.js", "engine/test/engine_hold.test.js", "engine/test/engine_queue_report.test.js", "engine/test/engine_holds_core.test.js", "engine/test/engine_queue_parking.test.js", "engine/test/engine_stale_wait.test.js", "engine/test/desk_core.test.js", "board/tests/test_metrics_find_plan.py", "tools/discord-bridge/test/desk.test.js", "claude/hooks/tests/test-engine-hold.sh"]}
```

## Global Constraints

- **Isolation:** no test touches the real `~/.local/state`, the live engine DB, the live tmux server or real Discord. Engine tests use `tmpEnv()` from `engine/test/engine_helpers.js`; an agent pane's env has `TMUX`, `TMUX_PANE` and `TMUX_DASH_TMUX_ARGS=-L agent-board`: unset all three for anything that could reach tmux. Each new engine test file ends with the leak check the existing ones carry (`engine_holds_core.test.js` "leak check: the real engine directory was not touched").
- **Scratch tests** create their fixture under `path.join(fs.realpathSync("/tmp"), "claude-" + process.getuid(), "s", "hold-test-" + process.pid, "scratchpad")` and remove `…/s/hold-test-<pid>` in `after()`. They never touch another `s/<session>` directory.
- **Pass lifetime:** `PASS_S = 3600` s, counted from the pass row's `created_at` (when the answer is applied), never from `answered_at`.
- **Hold button id, exactly:** `ab:desk:<card id>:hold:<approve|deny>:<tag>`; `<tag>` = the first 12 hex digits of `sha256("<wait id>\n<call_hash>")`, where `call_hash` is the `stored.call_hash` of the park's `awaiting_you` event. The engine's `TAP` (`engine/lib/desk/index.js`) and the bridge's `TAP_RE` (`tools/discord-bridge/lib/desk.js`) are the same regex: `/^ab:desk:(c[0-9]{1,9}):(?:(confirm|cancel):([0-9a-f]{12})|opt:([0-9]{1,2})|hold:(approve|deny):([0-9a-f]{12}))$/`.
- **Confirm-first rules, exactly:** `git_push`, `pr_merge`, `git_reset_hard`, `git_branch_force_delete`, `git_clean`. Every other rule id applies on the first tap.
- **Fix resume limit:** `100000` tokens (`engine.json` `fix_resume_max_tokens` overrides); a session is resumed only when its last recorded context size is strictly below the limit; at or above it, or unreadable, the job starts fresh.
- **Agent deny reason, exactly:** `engine jobs start no agents: the engine reviews your work after this job; do the work yourself and write your report`. **Brief line, exactly:** `You start no agents (no subagents, teammates or reviewers): the engine reviews this job's work in its own review job.`
- **Lines, exactly:** held answer: `[Engine] answered: <spec>: <answer>; resumes after <running spec>`; a replaced one ends with ` (replaces <old answer>)`. Stop: `[Engine] stopped: by the user`. Status: `answered (<answer>), waits for <running spec>`. Edited card text: the card's first line, then `answered <answer> at <HH:MM>Z; resumes when <running spec> is done`. `<running spec>` is the spec id of the turn's holder; `<HH:MM>` is UTC.
- **Typed text never answers a hold:** `schema.js` `NEVER` keeps its hold clause; only a hold button (or the terminal) answers one.
- **Tests to run before reporting a task:** its Verify command, then `zsh tools/tests/all.zsh --tier fast` (the project's engine.json `test`), run through `tmux-ctl run tests "<cmd>; echo rc=$?"` and read from the `rc=` line. macOS has no `timeout` command.
- **Fast-tier header:** a new test file follows the header convention in `tools/tests/all.zsh` lines 3–13 (`tier: fast` only for a file that runs in under 2 s).
- **Commits:** conventional with scope (`feat(engine): …`, `fix(board): …`); stage only the task's files (`git add <paths>`, `git commit -- <paths>`); end with the attribution trailer your harness specifies.
- **A running engine keeps its code:** nothing here is live until Task 20 restarts the engine and the bridge.

**User decisions (already made):**
- "B2": a file-hold approval covers (spec, rule, realpath) for 1 h; a Bash approval stays the exact call, one use.
- "A1": the engine stays up while any spec is `awaiting_you`; it reports and exits only at a true end or a user stop.
- "both kinds": approval holds are answerable from Discord, protected-file edits included; only by buttons.
- "Answered = settled" (2026-12-07 16:30Z): a held answer ends the reminders, shows as answered everywhere, and cannot expire while it waits.
- Lead's calls 1–9 of the spec stand as written.
- "add it to the engine spec" (16:45Z): a fix job resumes a session only when it is small. "add it alongside" (16:55Z): an engine job starts no agents.

## Review Focus

1. An Approve tapped while the engine idles with every spec parked: the spec resumes with no `engine start` (Task 5 test `an answer that arrives while the engine idles is applied on the next tick`; Task 20).
2. A restarted worker rewords its Edit of the approved file within the hour: it passes; an Edit of another file under the same rule is held (Task 3 tests `a reworded edit of the approved path passes`, `another path under the same rule is held`).
3. An answer held for two hours behind another spec, then applied: its pass is good for an hour from then (Task 3 test `a pass from an answer held 2 h is valid for 3600 s from its creation`).
4. A stale Approve button, tapped after the spec re-parked on a different call: "state changed; ask again", nothing approved (Task 9 test `a tap on an old hold card after the call changed approves nothing`).
5. A leftover `stop` row from a stop sent just as the engine died: the next `engine start` must not stop at once (Task 6 test `a stop row older than this start is dropped as stale`).

---

### Task 1: scratch and allow-path targets are not "outside"

**Goal:** `rm -r` and file writes whose literal target is strictly below a scratchpad of this user, or below an `engine.json` `hold_allow_paths` entry, match no `outside_worktree` rule.

**Files:**
- Modify: `engine/lib/engine/hold.js` (`isOutside` callers in `match`, new `isScratch`, `allowRoots`), `engine/lib/engine/policy.js:91-102` (`loadConfig` returns `hold_allow_paths`)
- Test: `engine/test/engine_scratch.test.js` (create), `claude/hooks/tests/test-engine-hold.sh` (two e2e cases)

**The gate, as the exact shape it accepts.** A target (a Bash target word after `~` expansion, or a file tool's path) is exempt only when all of these hold; anything else is judged as today (fail closed):
1. As written it is absolute, and no path segment is `.` or `..`.
2. Bash words only: every segment matches `[A-Za-z0-9._@%+=:,-]+`; the last segment may also contain `*`. No other glob, brace, quote-with-space or expansion character. The word is not `unsafe` (no `$`, backtick, open quote).
3. `realpathDeep(target)` matches `^/(private/)?tmp/claude-<uid>/s/[^/]+/scratchpad/.+` with `<uid>` = `process.getuid()` as a decimal literal in the regex (not `\d+`), **or** is strictly below `realpathDeep(entry)` for an accepted `hold_allow_paths` entry.
4. A `hold_allow_paths` entry is accepted only if it is an absolute string and its realpath is not `/`, not `$HOME` or an ancestor of it, and not the main checkout, the worktree or an ancestor of either; a rejected entry is one stderr line `engine hold: hold_allow_paths entry ignored: <entry>` and exempts nothing. `engine.json` `hold_allow_paths` that is not a list throws as `holds` does.
5. Every target word of the `rm` must be exempt or inside the worktree, else the call is held.
`improve_protected:*` rules (not `outside_worktree`) are untouched.

**Bypass attempts tried by the plan's author** (run 2026-12-07 against today's `hold.js`, uid 503, `realpath(/tmp)=/private/tmp`; `<S>` = `/private/tmp/claude-503/s/<id>/scratchpad`, `<T>` = the same without `/private`, `home` a symlink in `<S>` to `$HOME`, `linkpad` a symlink beside `scratchpad`). Today every row is held (`rm_recursive_outside` / `write_outside`); the last column is the required result after this task:

| Call | Today | After Task 1 |
|---|---|---|
| `rm -rf <S>/x` · `rm -rf <T>/x` · `rm -rf <S>/x/*` | held | pass |
| Write `<S>/x/a.txt` · Write `<T>/x/a.txt` | held | pass |
| `rm -rf <S>` · `rm -rf <S>/` (the root itself) | held | held |
| `rm -rf <S>/..` · `rm -rf <S>/x/../..` · Write `<S>/../a.txt` | held | held (`..` segment) |
| `rm -rf <S>/home/Documents` · `rm -rf <S>/home/` · Write `<S>/home/a.txt` (symlink out) | held | held (realpath leaves the shape) |
| `rm -rf <S>/home/../x` (lexical `..` through a symlink) | held | held |
| `rm -rf <R>/linkpad/x` · Write `<R>/linkpad/a.txt` (sibling symlink) | held | held |
| `rm -rf /tmp/claude-0/s/a/scratchpad/x` (another uid) · `/tmp/claude-503x/s/a/scratchpad/x` | held | held |
| `rm -rf /tmp/claude-503/s/scratchpad/x` (no session segment) · `rm -rf /tmp/x` · Write `/tmp/a.txt` | held | held |
| `rm -rf $TMPDIR/..` | held | held |
| `rm -rf <S>/{a,..}` (brace expands to `..`) | held | held (charset) |
| `rm -rf <S>/x ~/Documents` (second word outside) | held | held |

Known and unchanged (a follow-up, not this branch): `cd <S> && rm -rf x` passes today, because a relative word is resolved against the hook's `cwd`; the gate judges the call's text, so a symlink swapped between check and use, `ssh host rm …` and an interpreter (`python3 -c shutil.rmtree`) are outside it, as they are today.

**Acceptance Criteria:**
- [ ] Every row of the table gives its "After Task 1" result through `hold.match(hold.rulesFor(cfg), …)`, with real directories and symlinks under the test root.
- [ ] `hold_allow_paths: ["<tmp>/allowed"]`: `rm -rf <tmp>/allowed/x` and a Write below it pass; `rm -rf <tmp>/allowed` is held; entries `/`, `$HOME`, the worktree's parent and a relative path are each ignored with the stderr line and exempt nothing.
- [ ] `improve_protected` and the five non-outside default rules give the same results as before (`engine/test/engine_hold.test.js` and `engine/test/improve_holds.test.js` pass unchanged).
- [ ] Hook e2e: `rm -rf <test scratch>/x` prints nothing; `rm -rf <test scratch>/..` prints a deny.

**Verify:** see verifyCommand → every `node --test` summary shows `# fail 0`; the hook test's last line is `pass=<n> fail=0`

**Steps:**

- [ ] **Step 1: Write the failing tests** in `engine/test/engine_scratch.test.js`: one `test()` per table row named `<after result>: <call>` (build the rows from a `[call, tool, held]` table as `engine_hold.test.js` does with `CASES`), plus `an allow path exempts what is below it and not itself` and `a hold_allow_paths entry of /, HOME, an ancestor of the worktree or a relative path is ignored`. Assert the table's length so a dropped row fails (`assert.equal(ROWS.length, 24)`).
- [ ] **Step 2: Run** `cd engine && node --test test/engine_scratch.test.js` → the "pass" rows FAIL (matched `rm_recursive_outside` / `write_outside`), the "held" rows pass.
- [ ] **Step 3: Implement** in `hold.js`: `isScratch(real, uid = process.getuid())` (rule 3's regex), `exemptTarget(written, base, { shell, allow })` (rules 1–3, `shell: true` for Bash words), `allowRoots(config, repo, worktree)` (rule 4). `compile` keeps `outside`; `match(rules, hookInput, worktree, exempt)` takes the exemption from `decide`, which builds it from `configFor(repo)`. `policy.loadConfig` returns `hold_allow_paths: j.hold_allow_paths || []` in both return objects.
- [ ] **Step 4: Mutations to run and report** (each must fail the named test): drop the `..`-segment check → `held: rm -rf <S>/home/../x`; change the uid literal to `\d+` → `held: rm -rf /tmp/claude-0/…`; use `scratchpad(/|$)` → `held: rm -rf <S>`.
- [ ] **Step 5: Add the two e2e cases** to `claude/hooks/tests/test-engine-hold.sh` after "e2e git status" (create and remove the scratch fixture inside the script, same root shape).
- [ ] **Step 6: Run the Verify command, then commit** (`feat(engine): scratch and allow-path targets are not held`).

```json:metadata
{"files": ["engine/lib/engine/hold.js", "engine/lib/engine/policy.js", "engine/test/engine_scratch.test.js", "claude/hooks/tests/test-engine-hold.sh"], "verifyCommand": "cd engine && node --test test/engine_scratch.test.js test/engine_hold.test.js test/improve_holds.test.js | grep -E '^# (pass|fail)'; cd .. && bash claude/hooks/tests/test-engine-hold.sh | tail -1", "acceptanceCriteria": ["every bypass-table row gives its After result with real directories and symlinks", "hold_allow_paths exempts below an accepted entry only; /, HOME, worktree ancestors and relative entries are ignored with a stderr line", "improve_protected and non-outside rules unchanged", "hook e2e: scratch rm prints nothing, scratch/.. is denied"], "modelTier": "standard"}
```

### Task 2: leading literal assignments are substituted

**Goal:** `S=<literal path>; … rm -rf $S` is judged on the real path, and every form that could make `$S` mean something else stays held.

**Files:**
- Modify: `engine/lib/engine/hold.js` (`bashWords` and its caller in `match`)
- Test: `engine/test/engine_scratch.test.js`

**The gate, as the exact shape it accepts.** `$NAME` / `${NAME}` in a target word is replaced by a value only when all of these hold; otherwise the word stays `unsafe` (held), as today:
1. The command text **starts** with a run of assignment statements: `NAME=VALUE` followed by `;`, `&&` or a newline, where `NAME` is `[A-Za-z_][A-Za-z0-9_]*` and `VALUE` is bare, `'…'` or `"…"` with content matching `[A-Za-z0-9._@%+=:,/-]*` (no `$`, backtick, backslash, glob, space, `~`, parenthesis). `S=x cmd` (an env prefix) is not a statement; the run ends at the first statement that is anything else.
2. `NAME` is assigned exactly once in that run.
3. Between the end of the run and the `rm` match, `NAME` does not occur as a whole identifier except as `$NAME` or `${NAME}` (so `read S`, `S+=…`, `export S=…`, `${S:=…}`, `for S in`, `printf -v S` all disqualify it), and the words `eval`, `source` and a `.` command do not occur.
4. The `rm` match is not inside a quote (quote state scanned from the start of the command to the match index).
5. In the target word only whole `$NAME` (followed by a non-identifier character) or `${NAME}` is replaced; any `$` or backtick left afterwards keeps the word `unsafe`. The substituted word then goes through Task 1's rules 1–3.

**Bypass attempts tried by the plan's author** (run 2026-12-07 against today's `hold.js`, which holds every row as `rm_recursive_outside`; the column is the required result after this task):

| Call | After Task 2 |
|---|---|
| `S=<S>/x; rm -rf $S` · `S=<S>/x; rm -rf ${S}` · `S="<S>/x"; rm -rf "$S"` · `S='<S>/x' && rm -rf $S/sub` | pass |
| `S=<S>/x; mkdir -p $S; node t.js; rm -rf $S` · `S=<S>/x; cd /; rm -rf $S` | pass |
| `S=<S>/x; rm -rf ${S}/..` · `S=<S>/x; rm -rf $S/../../..` · `S=<S>/x; rm -rf "$S"/../..` | held (`..`) |
| `S=<S>/x; S=/; rm -rf $S` (later reassignment) | held (assigned twice) |
| `S=<S>/x; S=$(echo /); rm -rf $S` · `S=$(echo <S>/x); rm -rf $S` · ``S=`echo /`; rm -rf $S`` | held (not a literal / bare `S`) |
| `S=<S>/x rm -rf $S` (env prefix: the shell's `$S` is the old one) | held |
| `false && S=<S>/x; rm -rf $S` · `if false; then S=<S>/x; fi; rm -rf $S` · `(S=<S>/x); rm -rf $S` | held (not leading) |
| `S=<S>/x; read S; rm -rf $S` · `S=<S>/x; S+=/../..; rm -rf $S` · `S=<S>/x; export S=/; rm -rf $S` | held (bare `S`) |
| `S=<S>/x; eval "$(printf 'S%s' =/)"; rm -rf $S` · `S=<S>/x; . ./f.sh; rm -rf $S` | held (`eval` / `.`) |
| `S=<S>/x; bash -c 'rm -rf $S/y'` (the inner shell's `$S` is empty) | held (match inside a quote) |
| `S=<S>/x; rm -rf $SS` · `S=<S>/x; rm -rf $S ~/Documents` · `S=<S>/x; rm -rf $S/{a,..}` · `S=<S>/*; rm -rf $S` | held |

Residual, stated: an indirect reassignment that names neither `S`, `eval`, `source` nor `.` (a shell function defined in a profile, `declare -n` through another name) is not seen. The gate guards a cooperating worker's mistakes, as the rest of `hold.js` does.

**Acceptance Criteria:**
- [ ] Every row of the table gives its result through `hold.match`.
- [ ] Task 1's table still gives its results (same test file).
- [ ] A command with no leading assignment behaves exactly as after Task 1 (`engine/test/engine_hold.test.js` passes unchanged).

**Verify:** see verifyCommand → `# fail 0` for each file

**Steps:**

- [ ] **Step 1: Add the table's rows** to `engine/test/engine_scratch.test.js` as a second `[call, held]` table (27 calls; assert its length) and run → the six "pass" calls FAIL.
- [ ] **Step 2: Implement** `leadingAssignments(command, uptoIndex) -> Map<name, value>` (rules 1–4; returns an empty map when rule 4 fails) and apply rule 5 inside `bashWords` before the `unsafe` flag is final. Export `leadingAssignments` for the tests.
- [ ] **Step 3: Mutations to run and report:** accept a non-leading assignment → `held: false && S=…`; skip the bare-identifier scan → `held: S=<S>/x; read S; …`; replace `$S` as a prefix match → `held: … rm -rf $SS`; skip the quote-state check → `held: … bash -c 'rm -rf $S/y'`.
- [ ] **Step 4: Run the Verify command, then commit** (`feat(engine): judge rm targets after leading literal assignments`).

```json:metadata
{"files": ["engine/lib/engine/hold.js", "engine/test/engine_scratch.test.js"], "verifyCommand": "cd engine && node --test test/engine_scratch.test.js test/engine_hold.test.js | grep -E '^# (pass|fail)'", "acceptanceCriteria": ["every assignment bypass-table row gives its result", "Task 1's table still holds", "no leading assignment: behaviour unchanged"], "modelTier": "standard"}
```

### Task 3: passes by (spec, rule, path), an hour from creation

**Goal:** One approval of a file hold lets any job of that spec write that file under that rule for an hour from when the pass is created; a Bash approval stays one exact call; no pass is born expired.

**Files:**
- Modify: `engine/lib/engine/hold.js` (`decide`), `engine/lib/engine/core.js` (`onHold`, `coreSignal`, the `hold_pass` command, `PASS_S` comment), `engine/lib/engine/db.js` (`holds` columns)
- Test: `engine/test/engine_file_pass.test.js` (create), `engine/test/engine_holds_core.test.js` (the one-hour test)

**Constraints:**
- `holds` gains `rule TEXT` and `path TEXT` through `db.js` `ADDED` (old databases migrate on open; `SCHEMA` gets them too); `engine rebuild --check` stays clean (rows travel in events).
- The hook writes the target's realpath (`realpathDeep`) and the rule id into the approval row's payload; the park stores them with the call; the pass row carries them. A file pass is a row whose `tool` is not `Bash` and whose `path` is not null.
- `decide` allows a file call when an unexpired file pass of the same spec has the same rule id and the same realpath; each use emits `hold_pass_used` and the pass stays usable until `expires_at`. A Bash call needs an unused, unexpired pass with its exact `call_hash` (today's query), and uses it up.
- `expires_at = created_at + 3600` for every pass; `answered_at` plays no part.
- A call dropped as `job already held` is recorded with the park: its `hold_skipped` event carries `rule`, `path`, `call_hash` and the hold id it was dropped behind. A dropped file call on the approved (rule, path) is thereby covered by the pass; any other dropped call is held and asked on its own when the resumed worker makes it again.
- Anti-goal: a pass never allows another path, another rule, another spec, or a Bash call it was not made for. A rule id that no longer matches (the protected list changed) means no pass: ask again.
- The hook stays fail-closed: any error after a rule matched is a deny.

**Acceptance Criteria:**
- [ ] `a reworded edit of the approved path passes`: approve an `Edit` hold on `<main checkout>/docs/x.md` (`write_outside`); a second job of the spec edits the same file with different `old_string`/`new_string` 10 min later → allow, `hold_pass_used` event; again at 59 min → allow; at 61 min after the pass's `created_at` → deny and a new approval row.
- [ ] `another path under the same rule is held`, `the same path under another rule is held` (an `improve_protected:N` pass does not cover a `write_outside` call and the reverse), `another spec's job is held`.
- [ ] `a symlink to the approved file resolves to the same pass; a path that only looks the same (a different realpath) is held`.
- [ ] `a pass from an answer held 2 h is valid for 3600 s from its creation`: answer stored as `answer_held` at t, applied at t+7200 → the pass's `expires_at` is its `created_at + 3600` and the held call is allowed at t+7200+60.
- [ ] `a Bash pass allows its exact call once, then the call is held again` (today's behaviour) and `a Bash pass does not allow a different command`.
- [ ] `a second file call on the approved path dropped as job already held needs no second question; a dropped call on another path is asked when retried`; the `hold_skipped` event carries `rule`, `path`, `call_hash`.
- [ ] `a database created before this change opens, gains the columns and its old pass rows still work for their exact call`.
- [ ] `engine/test/engine_holds_core.test.js` passes; its "a pass older than one hour is refused" test measures from the pass's creation.

**Verify:** see verifyCommand → `# fail 0` for each file

```json:metadata
{"files": ["engine/lib/engine/hold.js", "engine/lib/engine/core.js", "engine/lib/engine/db.js", "engine/test/engine_file_pass.test.js", "engine/test/engine_holds_core.test.js"], "verifyCommand": "cd engine && node --test test/engine_file_pass.test.js test/engine_holds_core.test.js test/engine_hold.test.js test/engine_rebuild.test.js test/engine_migrate.test.js | grep -E '^# (pass|fail)'", "acceptanceCriteria": ["a reworded edit of the approved path passes within 3600 s of the pass's creation and is held after", "another path, another rule and another spec are held", "symlink to the approved file uses the pass; a different realpath is held", "a pass from an answer held 2 h is valid for 3600 s from its creation", "Bash pass: exact call, one use", "dropped same-path file call is covered; other dropped calls ask again; hold_skipped carries rule, path, call_hash", "old databases migrate; rebuild --check clean"], "modelTier": "frontier"}
```

### Task 4: a policy approval stamps the spec with the answer

**Goal:** Approving "engine rules changed (…→…): continue under the new rules?" is asked once per policy change: the spec leaves the park already stamped with the policy named in the question.

**Files:**
- Modify: `engine/lib/engine/core.js` (`policyCheck` ~1695, `writeSignal` ~743, the `restamp` command ~1089)
- Test: `engine/test/engine_policy_answer.test.js` (create)

**Acceptance Criteria:**
- [ ] `policyCheck` parks with `stored: { policy_version, policy_hash }` = the engine's policy at that moment (the `→<new>` tag of the question).
- [ ] `writeSignal`, for a `core:policy` wait answered `approve`, writes `policy_version` / `policy_hash` from that `stored` in the same `signal` event's `specs` row that sets the state back. A wait parked before this change (no `stored`) keeps today's path.
- [ ] `restamp` never stamps a policy other than the one the question named: with `stored` present it leaves the spec's stamp alone and writes only the retry-policy rows; with the stamp already current it writes no spec row.
- [ ] Test `approve is asked once`: change the config hash under a running spec, tick (parked), approve, tick three times → exactly one `awaiting_you` event with step `core:policy`, spec `running`, stamp = the new policy.
- [ ] Test `a held policy approval is applied stamped`: the approve is stored as `answer_held` behind another spec; when the turn frees and `startQueued` applies it, the same tick's `policyCheck` does not re-park.
- [ ] Test `a newer change asks again, naming the newer change`: the policy changes a second time between the question and the answer → after approve the stamp is the question's policy, and the next tick parks once more with `(<question's tag>→<newest tag>)`.
- [ ] Test `deny still fails the spec with failed — policy changed`.

**Verify:** see verifyCommand → `# fail 0`

**Steps:**

- [ ] **Step 1: Write the four tests** (names above) with the fake backend and an injected `opts.config` whose `raw` differs between engine instances; run → `approve is asked once` FAILS with two `awaiting_you` events.
- [ ] **Step 2: Implement** the three changes. `park()` already copies `stored` into the `awaiting_you` event and `writeSignal` already reads that event as `asked`.
- [ ] **Step 3: Mutation to run and report:** stamp `policy.POLICY_VERSION`/`hash` (the engine's current policy) in `writeSignal` instead of `stored` → `a newer change asks again…` fails.
- [ ] **Step 4: Run the Verify command, then commit** (`fix(engine): a policy approval stamps the spec with the answer`).

```json:metadata
{"files": ["engine/lib/engine/core.js", "engine/test/engine_policy_answer.test.js"], "verifyCommand": "cd engine && node --test test/engine_policy_answer.test.js test/engine_core.test.js | grep -E '^# (pass|fail)'", "acceptanceCriteria": ["the park stores the policy named in the question", "approve stamps that policy in the signal's own transaction", "restamp never stamps another policy", "approve is asked once; a held approval is applied stamped; a newer change asks again naming it; deny unchanged"], "modelTier": "standard"}
```

### Task 5: the engine idles while specs wait on the user

**Goal:** With nothing runnable and at least one spec `awaiting_you`, the engine stays up, keeps its inbox, desk, timers and reminders working, and resumes on an answer; it writes the report and exits only when no spec is running, queued or parked.

**Files:**
- Modify: `engine/lib/engine/core.js` (`atEnd`, `finish`, `failParked`, comments at 1637–1668 and 1789–1791), `engine/lib/engine/queue.js` (comments; `OPEN` only if a test proves it needs it), `engine/lib/engine/cli.js` (`cmdResume`'s comment and summary at 371–381)
- Test: `engine/test/engine_idle.test.js` (create); rewrite the end-of-queue expectations in `engine/test/engine_queue_parking.test.js`, `engine/test/engine_holds_core.test.js`, `engine/test/engine_stale_wait.test.js`, `engine/test/desk_core.test.js`
- Read: `tools/tests/test_engine_start.zsh` (it starts a real engine process; it must still exit)

**Constraints:**
- `eng.finish()` returns false while any spec, engine-run or lead-run, is `awaiting_you` with no outcome; it writes no `parked_failed`, no metrics step, no `queue_finished` and no report then.
- `eng.finish({ force: true })` is the seam Task 6 uses: it runs the end path (`failParked`, `staleWaits`, report, `queue_finished`) with specs still parked, and still returns false while a spec is running, integrating or queued.
- Parked specs stay `awaiting_you` with `outcome` null while idling. A spec answered `fail` fails at once, as today.
- No new "idle" message, no idle cap. `stale_wait` reminders keep their 30/90/150 min schedule while idling.
- An answer is picked up within one tick (`TICK_S`); the idle loop may keep ticking or wait on the inbox, but must not busy-spin faster than today's tick.
- A killed idle engine restarts with `tmux-ctl engine start` (`start --preflight` exits 0 for a database whose only open specs are parked) and posts no second `awaiting_you` line or question card for a wait that already has one.
- The true end is unchanged: every spec done (or failed, dropped) → report, `queue_finished`, exit 0; the desk linger still applies and still ends.
- Every existing test that relied on "the queue ends and fails the parked spec" is rewritten to reach that state through `finish({ force: true })`, or to assert idling; none is deleted without a replacement that pins the same behaviour.

**Acceptance Criteria:**
- [ ] `a queue whose only open spec is parked does not end`: after the park, 20 ticks later `queue.run` has not resolved, `finish()` returned false each time, the spec is `awaiting_you` with `outcome` null, and there is no `parked_failed`, `queue_finished` or `metrics_record*` row.
- [ ] `an answer that arrives while the engine idles is applied on the next tick`: `inbox.signal(… "approve")` during the idle → the spec runs to `done`, `queue.run` resolves 0, exactly one `queue_finished`.
- [ ] `a desk tap answers an idling engine` (desk on, a question card's option tapped during the idle).
- [ ] `reminders continue while idling`: `stale_wait` events at 30, 90 and 150 min of an idle.
- [ ] `two parked specs: answering one finishes it and the engine goes on idling for the other`.
- [ ] `a parked spec answered fail ends the queue when nothing else is left`.
- [ ] `a restart while idling idles again and repeats no line`: stop the core, start a new one on the same database → no new `awaiting_you` event, no new question card, `finish()` false.
- [ ] `with nothing parked and nothing queued the engine ends` (anti-goal: never up forever) and `the desk linger does not keep an ended queue open past LINGER_S`.
- [ ] `finish({ force: true })` fails the parked specs with their waits kept and writes one `queue_finished`; with a running spec it returns false and writes nothing.
- [ ] `tools/tests/test_engine_start.zsh` passes.

**Verify:** see verifyCommand → `# fail 0`; the last line is `rc=0` (the exit code of `test_engine_start.zsh` alone)

```json:metadata
{"files": ["engine/lib/engine/core.js", "engine/lib/engine/queue.js", "engine/lib/engine/cli.js", "engine/test/engine_idle.test.js", "engine/test/engine_queue_parking.test.js", "engine/test/engine_holds_core.test.js", "engine/test/engine_stale_wait.test.js", "engine/test/desk_core.test.js"], "verifyCommand": "cd engine && node --test test/engine_idle.test.js test/engine_queue_parking.test.js test/engine_holds_core.test.js test/engine_stale_wait.test.js test/desk_core.test.js test/engine_cli.test.js | grep -E '^# (pass|fail)'; cd .. && zsh tools/tests/test_engine_start.zsh > /dev/null 2>&1; echo rc=$?", "acceptanceCriteria": ["a queue whose only open spec is parked does not end and fails nothing", "an answer during the idle is applied on the next tick and the queue then ends once", "desk taps and stale reminders work while idling", "a restart while idling idles again and repeats no line", "nothing parked and nothing queued: the engine ends", "finish({force:true}) runs the end path with parked specs and refuses with a running one"], "modelTier": "frontier"}
```

### Task 6: `tmux-ctl engine stop`

**Goal:** One command ends an idle engine on purpose: parked specs are failed as `failed — awaiting you: …` with their waits kept, the morning report is written, the lead hears `[Engine] stopped: by the user`, and the process exits 0.

**Files:**
- Modify: `engine/lib/engine/cli.js` (`SUBS`, new `cmdStop`, `main`), `engine/lib/engine/core.js` (`handler`: a `user`/`stop` row; `resume`), `engine/lib/engine/queue.js` (`run`), `engine/lib/engine/lead.js` (`TEXT.engine_stopped`), `bin/tmux-ctl` (the usage comment near line 86 only)
- Test: `engine/test/engine_stop.test.js` (create)

**Interfaces:** consumes `eng.finish({ force: true })` (Task 5). Produces the inbox row `{source: "user", kind: "stop", source_id: "stop:<uuid>"}`, the event `engine_stopped` with `{by: "user", text: "by the user"}`, and `eng.stopAsked` (true once a stop row was accepted).

**Acceptance Criteria:**
- [ ] `engine stop [--project P]` with no database or no live engine lock: exit 1, stderr `engine: stop: no engine is running for <project>`, no row.
- [ ] With a spec `running`, `integrating` or `queued`: exit 1, stderr `engine: stop: <spec> is <state>: stop ends an idle engine; skip or drop it first`, no row.
- [ ] Idle on parked specs: exit 0, stdout `stop asked`, one inbox row. On its next tick the engine accepts the row, `queue.run` calls `finish({ force: true })`, and then: each parked engine-run spec has `outcome` `failed — awaiting you: <question>`, state `awaiting_you`, wait open; one `queue_finished`; one `engine_stopped` event after it; `lead.publish` writes `[Engine] stopped: by the user`; `queue.run` resolves 0; the lock file is gone.
- [ ] Delivery, concurrent: a stop row drained when a spec has meanwhile become active is dropped with reason `not idle` and the engine keeps running.
- [ ] Delivery, repeat: two `engine stop` calls before the tick → two rows, one end (`queue_finished` once, `engine_stopped` once).
- [ ] Delivery, stale: `a stop row older than this start is dropped as stale`: a `stop` row whose `received_at` is before the core's start time is dropped with reason `stale stop` at the first drain, and the engine keeps running.
- [ ] After a stop, `engine signal <spec> approve` then `engine start` resumes the spec to its outcome (today's behaviour for a failed parked spec).
- [ ] `engine` with no subcommand lists `stop` in its usage line.

**Verify:** see verifyCommand → `# fail 0` for each file

**Steps:**

- [ ] **Step 1: Write the tests** named after the criteria (`stop with no engine exits 1`, `stop with a running spec is refused`, `stop ends an idle engine with its parked specs failed and the lead line`, `a stop drained after a spec became active is dropped`, `two stops end the queue once`, `a stop row older than this start is dropped as stale`, `a stopped spec resumes on a signal and a start`). Run → all FAIL (`engine: usage`).
- [ ] **Step 2: Implement.** `cmdStop` uses `engineRunning(project)` and the same idle predicate the core uses at drain (export one helper from `queue.js`: `stopRefusal(db) -> string | null`). The core records its start time once in `start()`; the `stop` handler sets the flag exposed as `eng.stopAsked`; `queue.run` passes `{ force: eng.stopAsked }` to `finish` and, when it returns true after a stop, emits `engine_stopped` before the last `publish`.
- [ ] **Step 3: Mutation to run and report:** remove the start-time check → `a stop row older than this start is dropped as stale` fails; remove the drain-time idle check → `a stop drained after a spec became active is dropped` fails.
- [ ] **Step 4: Run the Verify command, then commit** (`feat(engine): engine stop ends an idle engine`).

```json:metadata
{"files": ["engine/lib/engine/cli.js", "engine/lib/engine/core.js", "engine/lib/engine/queue.js", "engine/lib/engine/lead.js", "bin/tmux-ctl", "engine/test/engine_stop.test.js"], "verifyCommand": "cd engine && node --test test/engine_stop.test.js test/engine_idle.test.js test/engine_cli.test.js | grep -E '^# (pass|fail)'", "acceptanceCriteria": ["no engine: exit 1 with the stated line", "a running, integrating or queued spec: refused with the stated line", "idle: parked specs failed with waits kept, one queue_finished, engine_stopped, lead line [Engine] stopped: by the user, exit 0", "a stop drained when not idle is dropped; two stops end once; a stop older than the start is dropped as stale", "a stopped spec resumes on signal plus start"], "modelTier": "standard"}
```

### Task 7: `find_plan` in two git calls per branch, memoised

**Goal:** `board/metrics.py` `find_plan(repo, spec)` returns what it returns today in under 5 s on this repo, and repeats within a process cost one git call.

**Files:**
- Modify: `board/metrics.py:292-321` (`find_plan`; helpers beside it)
- Test: `board/tests/test_metrics_find_plan.py` (create)

**Metric definition (used by this task and Task 20):** *find_plan time* = wall-clock seconds of one `metrics.find_plan("/Users/francisco.ruiz/agent-board", "docs/superpowers/specs/2026-12-04-engine-git-safety-design.md")` call in a fresh python process, read-only, with `uptime` printed before and after. Baseline measured by the plan's author on 2026-12-07 at base 5428bb79: **55.4 s** at load average 5.2–5.8, 13 local branches, result `('docs/superpowers/plans/2026-12-04-engine-git-safety.md', 'refs/heads/engine-git-safety')`. Target: under 5 s at a load average below 8; a run at a higher load is reported with its load, not as a pass or a fail.

**Acceptance Criteria:**
- [ ] Per local branch: one `git ls-tree -r <ref> docs/superpowers/plans/` (names and blob ids) and at most one `git cat-file --batch` for the blobs not already read; plus one `git for-each-ref --format='%(refname) %(objectname)' refs/heads`. Test `git processes are bounded`: on a fixture repo with 4 branches of 30 plans each, the number of subprocess launches made by `find_plan` (count by patching `subprocess.run` and `subprocess.Popen` in `metrics`) is at most `2 * 4 + 1`.
- [ ] A branch blob is skipped only when its path and blob id equal the working tree file's (`git hash-object` semantics computed in python, no process per file); the working-tree hit wins that tie today, so the result is unchanged.
- [ ] Test `same answers as the old algorithm`: the test file keeps the old function body as `_reference_find_plan` and compares both on the fixture for: a plan only in the working tree; only on a branch (ref returned); on both (working tree wins, ref `None`); `…-design.md#part-2` with `-part-1.md` and `-part2.md` plans (part 2's wins, the other part's is skipped); a spec no plan names (`None`); the same plan on two branches (the first ref in `for-each-ref` order wins).
- [ ] Memo: results per (spec core, ref, tip object id) live in a module dict for the life of the process. Test `a second call reads no blobs`: the second identical call launches exactly one process (`for-each-ref`). Test `a moved branch tip is read again`: commit a new plan on a branch → the next call finds it. The working tree's plans are read from disk on every call.
- [ ] Real repo, read-only: the *find_plan time* is printed with both `uptime` lines and the result equals the baseline tuple while branch `engine-git-safety` exists (else the task report states the tuple found and the branch's absence).

**Verify:** see verifyCommand → unittest ends `OK`; the last line prints `find_plan <seconds>` with seconds under 5

**Steps:**

- [ ] **Step 1: Write `board/tests/test_metrics_find_plan.py`** with a `tempfile` git fixture (`git init`, commits made with `-c user.name=t -c user.email=t@t`, `GIT_CONFIG_GLOBAL=/dev/null`) and the five tests named above. Run → `git processes are bounded` FAILS (about `1 + 4 + 120` launches) and `a second call reads no blobs` FAILS.
- [ ] **Step 2: Implement.** Keep the `hits` selection and its sort key exactly; only how `sources` is gathered changes. Preserve source order: working tree files sorted by name, then refs in `for-each-ref` order, names in `ls-tree` order. `cat-file --batch` output is parsed by the `<oid> blob <size>` header and exactly `size` bytes; only the first 40 lines of a plan are needed for the match, but `text` in the returned tuple is the whole file.
  Formats probed by the plan's author on this repo (git 2.x, 2026-12-07): `git ls-tree -r main docs/superpowers/plans/` prints `100644 blob 2c2f2e49…ade87b<TAB>docs/superpowers/plans/2026-10-16-agent-board-repo-migration.md`; that id piped to `git cat-file --batch` prints the header `2c2f2e49…ade87b blob 24937`, then 24937 bytes and a newline; `git for-each-ref --format='%(refname) %(objectname)' refs/heads` prints `refs/heads/context-provenance 80b5e429…3e49c707`.
- [ ] **Step 3: Mutation to run and report:** key the memo by ref name only (no tip id) → `a moved branch tip is read again` fails.
- [ ] **Step 4: Measure on this repo** with the Verify command; put both `uptime` lines, the seconds and the tuple in the task report.
- [ ] **Step 5: Commit** (`perf(board): find_plan reads each branch's plans in two git calls`).

```json:metadata
{"files": ["board/metrics.py", "board/tests/test_metrics_find_plan.py"], "verifyCommand": "python3 -m unittest discover -s board/tests -p 'test_metrics_find_plan.py' 2>&1 | tail -1; python3 -m unittest discover -s board/tests -p 'test_metrics_*.py' 2>&1 | tail -1; uptime; python3 -c \"import sys,time; sys.path.insert(0,'board'); import metrics; t=time.time(); r=metrics.find_plan('/Users/francisco.ruiz/agent-board','docs/superpowers/specs/2026-12-04-engine-git-safety-design.md'); print(r and (r[0], r[2])); print('find_plan', round(time.time()-t,1))\"; uptime", "acceptanceCriteria": ["at most 2 git processes per branch plus one for-each-ref", "same answers as the old algorithm on the six fixture cases", "a second call launches one process; a moved branch tip is read again", "on this repo, read-only: under 5 s with the load average logged, result equal to the baseline tuple"], "modelTier": "standard"}
```

### Task 8: metrics recorded once per spec end, off the tick

**Goal:** `metrics record` runs once when an engine-run spec ends (done, failed or dropped), as a child process the tick does not wait for, with a 300 s limit; a park records nothing.

**Files:**
- Modify: `engine/lib/engine/core.js` (the `set_state done` command ~1067, `onDrop`, `leadTurn`'s gate failure ~1584, `failParked`, `finish`, `resume`), `engine/lib/engine/integrate.js:604-613` (`finalize`'s metrics step)
- Test: `engine/test/engine_metrics_record.test.js` (create), `engine/test/engine_queue_parking.test.js` (the "recorded once per wait" expectations)

**Interfaces:** one helper in the core, `recordMetrics(spec, outcome, key)`: `steps.begin` (kind `metrics_record`, or `metrics_record_parked` for a stop's parked record; both are in `NEVER_PARK`), `cp.spawn(tmuxCtl, realIntegrate.metricsRecordArgv(…))`, a kill timer of `opts.metricsTimeoutMs ?? 300000`, then `steps.finish` or `steps.fail` when the child exits. `opts.spawnMetrics` is the test seam (default `cp.spawn`).

**Acceptance Criteria:**
- [ ] Only for an engine-run spec with a non-empty `batch` (a lead-run spec records its own; today's rule).
- [ ] `the tick that ends a spec does not wait for the record`: with a stub that exits after 3 s, the ending tick returns in under 1 s, the step is `intent`, the next queued spec starts on the next tick; after the stub exits the step is `done`.
- [ ] `a record that runs past the limit is killed and failed`: with `metricsTimeoutMs: 200` and a stub that never exits → the child gets SIGKILL, the step is `failed` with `metrics record: timed out after 0.2 s`, no spec parks, the queue ends normally.
- [ ] `a failing record is a failed step and nothing else` (exit 1 → step failed with the first stderr line).
- [ ] `a park records nothing`: after a park and 5 idle ticks there is no `metrics_record*` step.
- [ ] `a dropped engine-run spec is recorded once` with its drop outcome.
- [ ] `one record per spec end`: key `metrics_record:<spec id>`; a spec whose step is `done` is not recorded again by a replay.
- [ ] `engine stop records each parked spec once` (key `metrics_record:<spec id>:parked:<wait id>`), also through the non-blocking helper.
- [ ] `the engine does not exit with a record in flight`: `finish()` returns true only after every started record has settled (bounded by the limit).
- [ ] `a record left at intent by a kill runs again at resume`.
- [ ] `integrate.finalize` called by the core spawns no `metrics record` itself; `finalize`'s other callers (grep `finalize(` in `engine/lib`) keep their behaviour, stated in the task report.

**Verify:** see verifyCommand → `# fail 0` for each file

**Steps:**

- [ ] **Step 1: Write the tests** named above with `opts.spawnMetrics` returning a fake child (an `EventEmitter` with `kill`, `stderr`), so no real `tmux-ctl` runs. Run → they FAIL (`opts.spawnMetrics` is never called; the record runs through `spawnSync`).
- [ ] **Step 2: Implement** `recordMetrics` and route the four call sites through it; the child's exit callback writes its step in its own transaction (never inside a drain's).
- [ ] **Step 3: Mutation to run and report:** await the child inside the tick → `the tick that ends a spec does not wait…` fails; drop the kill timer → `a record that runs past the limit…` fails.
- [ ] **Step 4: Run the Verify command, then commit** (`fix(engine): record metrics once per spec end, off the tick`).

```json:metadata
{"files": ["engine/lib/engine/core.js", "engine/lib/engine/integrate.js", "engine/test/engine_metrics_record.test.js", "engine/test/engine_queue_parking.test.js"], "verifyCommand": "cd engine && node --test test/engine_metrics_record.test.js test/engine_queue_parking.test.js test/engine_integrate.test.js test/engine_stop.test.js | grep -E '^# (pass|fail)'", "acceptanceCriteria": ["the ending tick does not wait for the record", "a record past 300 s (seam: metricsTimeoutMs) is killed and its step failed; nothing parks", "a park records nothing", "a dropped engine-run spec is recorded once", "engine stop records each parked spec once", "the engine does not exit with a record in flight; an intent step reruns at resume"], "modelTier": "standard"}
```

### Task 9: a hold's card has Approve and Deny buttons

**Goal:** A wait whose step starts `core:hold:` posts a question card with the exact call and two buttons; a valid tap answers it through the same path as `tmux-ctl engine signal`.

**Files:**
- Modify: `engine/lib/desk/cards.js` (`question`), `engine/lib/desk/index.js` (`TAP`, `onTap`, `questionCards`), `engine/lib/desk/actions.js` (`run` `answer`)
- Test: `engine/test/desk_hold.test.js` (create), `engine/test/desk_core.test.js` (any assertion that a hold card has no buttons)

**Acceptance Criteria:**
- [ ] Card: text as today without the "not from Discord" line; buttons `Approve` (success style) with id `ab:desk:<id>:hold:approve:<tag>` and `Deny` (secondary) with `…:hold:deny:<tag>`; `<tag>` per Global Constraints. The `desk_cards` row stores the full sha256 in `hash`, the wait id in `wait`, `options` `approve|deny`.
- [ ] A tap is accepted only if: the card exists, is a question card, `used_at` is null; the spec's open wait has the card's wait id and a `core:hold:` step; and the tag recomputed from that open wait's id and the `stored.call_hash` of its `awaiting_you` event equals both the tapped tag and the first 12 hex of the card's `hash`. Otherwise the reply is `state changed; ask again` and nothing else is written.
- [ ] An accepted tap on a rule outside the confirm-first list marks the card used and inserts the signal with note `from Discord`; the reply card says `answered <spec slug>: approve` (or `deny`). The ruling line then reads `… (user chose … from Discord <time>Z)` as for any desk answer. The rule id is the `rule` field of the `held` event whose `hold` is the wait's hold id.
- [ ] `actions.run("answer", …)` still returns `NEVER_REPLY` for a hold wait when the args carry no valid hold tag (typed `answer <spec> approve`, an `opt:` tap on an old-style card).
- [ ] `schema.never("approve the hold on git-safety")` is still true (test asserts it).
- [ ] **Delivery, concurrent** — test `two taps on one card answer once`: Approve and Deny rows drained in one drain → the first marks the card used and inserts one signal; the second replies `state changed; ask again`; exactly one `signal` event.
- [ ] **Delivery, stale / out of order** — test `a tap on an old hold card after the call changed approves nothing`: the spec is answered `deny` at the terminal, its worker makes a different held call, a new card is posted; a tap on the first card's Approve → `state changed; ask again`, no signal row; the same when the tag is that of another card (`ab:desk:c1:hold:approve:<c2's tag>`).
- [ ] **Delivery, repeat** — test `a redelivered interaction is one row`: the same `source_id` inserted twice is one inbox row (`INSERT OR IGNORE`), one answer. A second tap with a new interaction id after the answer → `state changed; ask again`.
- [ ] **Ack deadline:** the bridge acknowledges a desk tap itself (`i.deferUpdate()` in `bridge.js` `onInteraction`) before `inbox-add`; the engine's answer arrives as a later card, so Discord's 3 s interaction deadline does not bound the engine's tick. No code change; the task report cites the line.
- [ ] Who may press: unchanged (the bridge's allowlist drops a stranger's tap before any row; Task 11's test pins it for hold ids).

**Verify:** see verifyCommand → `# fail 0` for each file

**Steps:**

- [ ] **Step 1: Write the tests** in `engine/test/desk_hold.test.js` (desk on via `homeChannel()` from `engine_helpers.js`; park a real hold by inserting the `approval` inbox row the hook writes, as `engine_holds_core.test.js` does): `a hold card carries Approve and Deny bound to the wait and the call hash`, `Approve on a write hold answers at once`, `Deny answers at once with no pass`, plus the three delivery tests and `typed text never answers a hold`. Run → FAIL (the card has no buttons).
- [ ] **Step 2: Implement.** `cards.question(id, wait, holdTag)` builds the two buttons when `holdTag` is given; `questionCards` computes the tag; `onTap` gets a third branch for `m[5]`/`m[6]` (the `hold:` groups of the regex in Global Constraints) before the confirm branch; `actions.run` takes `args.hold` (the tag) and re-checks it against the open wait.
- [ ] **Step 3: Mutations to run and report:** skip the tag comparison in `onTap` → `a tap on an old hold card…` (other card's tag case) fails; skip the `used_at` check → `two taps on one card answer once` fails.
- [ ] **Step 4: Run the Verify command, then commit** (`feat(desk): approval holds are answered with Approve and Deny buttons`).

```json:metadata
{"files": ["engine/lib/desk/cards.js", "engine/lib/desk/index.js", "engine/lib/desk/actions.js", "engine/test/desk_hold.test.js", "engine/test/desk_core.test.js"], "verifyCommand": "cd engine && node --test test/desk_hold.test.js test/desk_core.test.js test/desk_pass.test.js test/desk_match.test.js | grep -E '^# (pass|fail)'", "acceptanceCriteria": ["a hold card has Approve and Deny with ids ab:desk:<id>:hold:<approve|deny>:<tag>", "a tap is accepted only for the open wait and call hash the card was made for", "two taps on one card answer once", "a stale card or another card's tag answers state changed; ask again", "a redelivered interaction is one row", "typed text never answers a hold"], "modelTier": "standard"}
```

### Task 10: confirm tap before approving a destructive git hold

**Goal:** For the five confirm-first rules, the Approve tap posts a Confirm card and only its Confirm tap answers the hold.

**Files:**
- Modify: `engine/lib/desk/index.js` (`onTap` hold branch), `engine/lib/desk/actions.js` (`summary`, `stateKey` use)
- Test: `engine/test/desk_hold.test.js`

**Interfaces:** consumes Task 9's hold branch and `actions.run("answer", { spec, option, hold })`. The Confirm card is the existing kind (`respond`'s path: `pass.hashOf("answer", args)`, `stateKey`, `PASS_S` 600 s) with args `{ spec, option: "approve", hold: <tag> }`.

**Acceptance Criteria:**
- [ ] Approve on a hold whose rule is `git_push`, `pr_merge`, `git_reset_hard`, `git_branch_force_delete` or `git_clean`: no signal yet; a Confirm card whose text is `Confirm: approve <spec slug>: <the hold's question, e.g. Bash: git push origin x>`; the hold card is not marked used.
- [ ] Confirm within 600 s with the wait unchanged → the hold card and the Confirm card are marked used, one signal `approve` with note `from Discord`.
- [ ] Cancel → `cancelled`, no signal, the hold card stays usable.
- [ ] Deny on those rules answers on the first tap.
- [ ] Every other rule id (`rm_recursive_outside`, `write_outside`, `config:N`, `improve_protected:N`) answers Approve on the first tap (Task 9's tests still pass).
- [ ] **Delivery, concurrent:** two Approve taps before the Confirm → two Confirm cards; the first Confirm answers; the second Confirm replies `state changed; ask again` (its `stateKey` names a wait no longer open).
- [ ] **Delivery, stale:** Confirm after the hold was answered at the terminal, or after 600 s → `state changed; ask again` / `expired; ask again`; no signal.
- [ ] **Delivery, repeat:** the Confirm tap twice → one signal (`pass.check`'s `used_at`).

**Verify:** see verifyCommand → `# fail 0`

**Steps:**

- [ ] **Step 1: Add the tests** `Approve on git push asks for a confirm and only the confirm answers`, `one test per confirm-first rule id` (a table of the five), `Deny on git push answers at once`, `a confirm after the hold was answered elsewhere changes nothing`, `two approve taps then two confirms answer once`. Run → FAIL (Approve answers at once).
- [ ] **Step 2: Implement** `const CONFIRM_FIRST = ["git_push", "pr_merge", "git_reset_hard", "git_branch_force_delete", "git_clean"]` in `index.js` and route an Approve on those through `respond`-style confirm posting; `summary("answer", args)` shows the question when `args.hold` is set.
- [ ] **Step 3: Mutation to run and report:** remove `git_clean` from `CONFIRM_FIRST` → its table row fails.
- [ ] **Step 4: Run the Verify command, then commit** (`feat(desk): confirm tap before approving a destructive git hold`).

```json:metadata
{"files": ["engine/lib/desk/index.js", "engine/lib/desk/actions.js", "engine/test/desk_hold.test.js"], "verifyCommand": "cd engine && node --test test/desk_hold.test.js test/desk_core.test.js | grep -E '^# (pass|fail)'", "acceptanceCriteria": ["Approve on the five confirm-first rules (git_clean included) posts a Confirm card and answers only on Confirm", "Deny answers on the first tap", "other rules answer Approve on the first tap", "two approves then two confirms answer once; a stale or expired confirm answers nothing"], "modelTier": "standard"}
```

### Task 11: the bridge passes hold button taps

**Goal:** A tap on `ab:desk:<id>:hold:<approve|deny>:<tag>` in the home channel from an allowlisted user becomes one engine inbox row; any other shape or user writes none.

**Files:**
- Modify: `tools/discord-bridge/lib/desk.js:10` (`TAP_RE`)
- Test: `tools/discord-bridge/test/desk.test.js`

**Acceptance Criteria:**
- [ ] `TAP_RE` is the regex of Global Constraints.
- [ ] The two tests below pass; the file's other tests pass unchanged.

**Verify:** see verifyCommand → `# fail 0`

**Steps:**

- [ ] **Step 1: Add these two tests** to `tools/discord-bridge/test/desk.test.js`, after the test `a desk tap from an allowlisted user is one button row; from anyone else Not authorized and no row`:

```js
test('a hold button tap is one button row; a malformed hold id and a stranger write none', async () => {
  const s = setup();
  const ok = 'ab:desk:c7:hold:approve:0123456789ab';
  const i = fakeInteraction({ customId: ok, user: 'U1', messageId: 'm9', id: '3100001' });
  await s.bridge.onInteraction(i);
  assert.strictEqual(i.deferred, 1);
  assert.deepStrictEqual(s.rows, [{ source: 'button', source_id: '3100001', payload: { custom_id: ok, message_id: 'm9', author_id: 'U1' } }]);
  await s.bridge.onInteraction(fakeInteraction({ customId: 'ab:desk:c7:hold:deny:0123456789ab', user: 'U1', messageId: 'm9', id: '3100002' }));
  assert.strictEqual(s.rows.length, 2);
  for (const bad of ['ab:desk:c7:hold:fail:0123456789ab', 'ab:desk:c7:hold:approve:0123', 'ab:desk:c7:hold:approve:0123456789ab:x']) {
    await s.bridge.onInteraction(fakeInteraction({ customId: bad, user: 'U1', messageId: 'm9', id: `x${bad.length}` }));
  }
  assert.strictEqual(s.rows.length, 2);
  const j = fakeInteraction({ customId: ok, user: 'U9', id: '3100003' });
  await s.bridge.onInteraction(j);
  assert.strictEqual(s.rows.length, 2);
  assert.match(String(j.replies[0]?.content), /Not authorized/);
});

test('TAP_RE takes the hold shape and still takes the old ones', () => {
  assert.ok(deskLib.TAP_RE.test('ab:desk:c7:hold:approve:0123456789ab'));
  assert.ok(deskLib.TAP_RE.test('ab:desk:c7:hold:deny:0123456789ab'));
  assert.ok(!deskLib.TAP_RE.test('ab:desk:c7:hold:fail:0123456789ab'));
  assert.ok(deskLib.TAP_RE.test('ab:desk:c2:opt:1'));
  assert.ok(deskLib.TAP_RE.test('ab:desk:c2:confirm:0123456789ab'));
});
```

- [ ] **Step 2: Run** `cd tools/discord-bridge && node --test test/desk.test.js` → both new tests FAIL: the first with `Expected values to be strictly deep-equal: [] … source_id: '3100001'` (no row is written), the second with `expected: true, actual: false`. (The plan's author ran both against today's bridge on 2026-12-07 and saw these failures.)
- [ ] **Step 3: Replace line 10** of `tools/discord-bridge/lib/desk.js` with:

```js
const TAP_RE = /^ab:desk:(c[0-9]{1,9}):(?:(confirm|cancel):([0-9a-f]{12})|opt:([0-9]{1,2})|hold:(approve|deny):([0-9a-f]{12}))$/;
```

- [ ] **Step 4: Run** the same command → `# fail 0`. Mutation (run it and report the failure, then restore): change `(approve|deny)` to `(approve|deny|fail)` → `TAP_RE takes the hold shape…` fails on the `fail` line.
- [ ] **Step 5: Commit** (`feat(bridge): pass hold button taps to the engine`).

```json:metadata
{"files": ["tools/discord-bridge/lib/desk.js", "tools/discord-bridge/test/desk.test.js"], "verifyCommand": "cd tools/discord-bridge && node --test test/desk.test.js | grep -E '^# (pass|fail)'", "acceptanceCriteria": ["TAP_RE is the regex of Global Constraints", "a hold tap from an allowlisted user is one button row; a malformed id or a stranger writes none"], "modelTier": "mechanical"}
```

### Task 12: reminders stop for an answered wait

**Goal:** A spec whose wait is answered and held for its turn gets no `still awaiting you` line, no reminder post and no `stale.json` entry.

**Files:**
- Modify: `engine/lib/engine/core.js` (`staleWaits` ~927, the comments at 898–926)
- Test: `engine/test/engine_stale_wait.test.js`

**Acceptance Criteria:**
- [ ] `staleWaits` skips a spec whose stuck wait has `answered_at` set: no `stale_wait` event at any age, and the spec is not in `listed`, so `<project>.stale.json` drops it on that tick.
- [ ] An open wait keeps the 30/90/150 min schedule (existing test unchanged).
- [ ] The tests `a held answer is posted on the same 30/90 schedule, counted from the answer`, `an alerted wait answered later is not posted again until its held answer is 30 min old`, `a held answer is listed until it is applied` and `a failed parked spec answered in a later queue, the answer held, is posted again` are rewritten to assert the opposite: `a held answer is never posted`, `an alerted wait answered later is not posted again`, `a held answer leaves stale.json on the tick it is stored`, `a failed parked spec answered in a later queue, the answer held, is not posted`.
- [ ] New test `a held answer replaced by an open question is posted again`: when the held answer is applied and the spec later parks on a new open wait, that wait follows the normal schedule from its `asked_at`.

**Verify:** see verifyCommand → `# fail 0`

**Steps:**

- [ ] **Step 1: Rewrite the four tests and add the fifth.** Run → the four rewritten ones FAIL (a `stale_wait` event exists at 30 min).
- [ ] **Step 2: Implement:** in `staleWaits`, `continue` when `wait.answered_at !== null`; `since` is then always `asked_at`. Update the comment block to say a held answer is settled (spec §7).
- [ ] **Step 3: Mutation to run and report:** restore the old `since` branch → `a held answer is never posted` fails.
- [ ] **Step 4: Run the Verify command, then commit** (`fix(engine): no reminders for an answered wait`).

```json:metadata
{"files": ["engine/lib/engine/core.js", "engine/test/engine_stale_wait.test.js"], "verifyCommand": "cd engine && node --test test/engine_stale_wait.test.js | grep -E '^# (pass|fail)'", "acceptanceCriteria": ["a held answer is never posted and leaves stale.json on the tick it is stored", "an open wait keeps its 30/90/150 schedule", "a later open wait of the same spec is posted on its own schedule"], "modelTier": "standard"}
```

### Task 13: a held answer is confirmed once and can be changed

**Goal:** Storing an answer behind another spec says `[Engine] answered: <spec>: <answer>; resumes after <running spec>` once; a later answer to the same wait replaces it; a signal for a wait that is no longer the spec's is dropped.

**Files:**
- Modify: `engine/lib/engine/inbox.js` (`signal`), `engine/lib/engine/core.js` (`onSignal` ~755, `stuckWait` reuse), `engine/lib/engine/lead.js` (`TEXT.answer_held`), `engine/lib/engine/cli.js` (`cmdSignal`'s output)
- Test: `engine/test/engine_answer_held.test.js` (create), `engine/test/engine_queue_parking.test.js` (the test `a held answer: a second engine signal exits 2 with no open wait…`)

**Acceptance Criteria:**
- [ ] `inbox.signal` accepts a spec that is `awaiting_you` with an open wait **or** with a held answer not yet applied (its newest wait is answered, an `answer_held` event names it, and no `signal` event does); it validates the answer against that wait's options and writes the wait's id into the row's payload as `wait`.
- [ ] `onSignal`: a row whose `payload.wait` is set and is not the id of the spec's open-or-held wait is dropped with reason `wait changed`. A row without `wait` (written by an older CLI) is handled as today.
- [ ] First held answer: event `answer_held` with `text` exactly `[Engine] answered: <spec>: <answer>; resumes after <holder spec id>`; `lead.publish` writes that line once (add `answer_held: (e, d) => d.text` to `TEXT`).
- [ ] A later answer while still held: the wait row's `answer`, `note` and `answered_at` are replaced; a new `answer_held` event whose `text` ends ` (replaces <old answer>)`; `heldSpecs()` orders by the newest `answered_at`. When the turn frees, the applied `signal` carries the replacing answer only.
- [ ] `tmux-ctl engine signal` prints `signalled <spec>: <answer>` as today for both; it no longer exits 2 for a held answer.
- [ ] **Delivery, concurrent** — test `two answers drained in one drain: the later replaces the earlier`: approve then deny rows → the wait holds `deny`, two `answer_held` events, one `signal` (deny) when the turn frees.
- [ ] **Delivery, out of order / stale** — test `a signal drained after its answer's wait was applied is dropped`: a row inserted while held but drained after the turn freed and the held answer was applied → dropped (`spec is not waiting`), the applied answer stands; test `a signal for an older wait is dropped as wait changed`: the spec re-parked on a new question before the row is drained → the new question stays open.
- [ ] **Delivery, repeat** — test `the same answer twice is one decision`: approve, approve → the second replaces with the same answer, its line ends ` (replaces approve)`, one `signal` at apply time.
- [ ] Held answers are applied in queue order, oldest answer first among equals (existing `heldSpecs` behaviour; test `two parked specs answered in the reverse of their parking order…` still passes).

**Verify:** see verifyCommand → `# fail 0` for each file

**Steps:**

- [ ] **Step 1: Write the tests** named above plus `a held answer is confirmed with the exact lead line` and `a changed held answer is applied, the first is not`; rewrite the `engine_queue_parking` test to expect exit 0 and the replaced answer. Run → FAIL (`no open wait for <spec>`).
- [ ] **Step 2: Implement.** Put the "open or held wait" lookup in `inbox.js` as `answerableWait(db, spec) -> wait | null` and use it in `signal` and in `onSignal`.
- [ ] **Step 3: Mutations to run and report:** ignore `payload.wait` → `a signal for an older wait is dropped as wait changed` fails; append instead of replace → `a changed held answer is applied, the first is not` fails.
- [ ] **Step 4: Run the Verify command, then commit** (`feat(engine): a held answer is confirmed and can be changed until applied`).

```json:metadata
{"files": ["engine/lib/engine/inbox.js", "engine/lib/engine/core.js", "engine/lib/engine/lead.js", "engine/lib/engine/cli.js", "engine/test/engine_answer_held.test.js", "engine/test/engine_queue_parking.test.js"], "verifyCommand": "cd engine && node --test test/engine_answer_held.test.js test/engine_queue_parking.test.js test/engine_inbox.test.js | grep -E '^# (pass|fail)'", "acceptanceCriteria": ["the held-answer lead line is exact and written once per answer", "a later answer replaces the held one and only it is applied", "a signal carries its wait id; one for another wait is dropped as wait changed", "two answers in one drain, a late signal and a repeated answer each end in one applied decision"], "modelTier": "standard", "oneDeliverable": "one behaviour: what an answer to a held wait does (confirm line, replace, wait-bound drop)"}
```

### Task 14: `engine status` shows an answered spec as answered

**Goal:** A parked spec whose answer is held reads `answered (<answer>), waits for <running spec>` in `tmux-ctl engine status`, not `awaiting_you`.

**Files:**
- Modify: `engine/lib/engine/cli.js` (`cmdStatus` 252–313)
- Test: `engine/test/engine_status_answered.test.js` (create)

**Interfaces:** consumes `inbox.answerableWait` (Task 13) to tell a held answer from an open wait.

**Acceptance Criteria:**
- [ ] `engine status` (list): the state column of such a spec is `answered (approve), waits for <spec id of the turn's holder>`; with no holder (the tick that applies it has not run yet) it is `answered (approve)`.
- [ ] `engine status <spec>`: the first line shows the same text in place of the state.
- [ ] `engine status --waiting`: the held entry's second line is `  answered: <answer>[ (<note>)], waits for <holder>` (was `  answer held: …`); `nothing is waiting` when only held answers exist is **not** printed (they are listed).
- [ ] A spec with an open wait still shows `awaiting_you`; `status --unfinished` is unchanged.

**Verify:** see verifyCommand → `# fail 0`

**Steps:**

- [ ] **Step 1: Write the tests** `the list shows a held answer as answered with the holder`, `the spec view shows it too`, `--waiting lists it as answered`, `an open wait still shows awaiting_you`, building the database with a core and the fake backend, then calling `cli.main([...], io)` with a capturing `io`. Run → FAIL (`awaiting_you`).
- [ ] **Step 2: Implement** a local `shownState(d, s)` in `cli.js`; the holder is the first spec in queue order whose state is not `queued`, `done` or `awaiting_you`.
- [ ] **Step 3: Run the Verify command, then commit** (`feat(engine): status shows an answered spec as answered`).

```json:metadata
{"files": ["engine/lib/engine/cli.js", "engine/test/engine_status_answered.test.js"], "verifyCommand": "cd engine && node --test test/engine_status_answered.test.js test/engine_cli.test.js | grep -E '^# (pass|fail)'", "acceptanceCriteria": ["list and spec view show answered (<answer>), waits for <holder>", "--waiting lists the held answer as answered", "an open wait still shows awaiting_you"], "modelTier": "standard"}
```

### Task 15: the desk edits the card of a held answer

**Goal:** When an answer is stored for its turn, the wait's question card loses its buttons and reads `answered <answer> at <HH:MM>Z; resumes when <running spec> is done`.

**Files:**
- Modify: `engine/lib/desk/index.js` (`afterDrain`), `engine/lib/desk/cards.js` (new `edited`)
- Test: `engine/test/desk_hold_answered.test.js` (create)

**Interfaces:** produces a card object `{ id: <the question card's id>, type: "question", edit: true, text, buttons: [] }` emitted as a `desk` event with step `answered` (Task 16's bridge applies `edit: true`). The cursor is `desk_state` key `answered_seq` (the highest `answer_held` event seq handled).

**Acceptance Criteria:**
- [ ] For each `answer_held` event after the cursor whose wait has a question card: one `desk` event with the edit card; the text is the card's stored first line, then the line of Global Constraints with the answer, the UTC time of `answered_at` and the holder's spec id. The `desk_cards` row gets `used_at` set (its buttons are dead: a later tap replies `state changed; ask again`).
- [ ] A replaced answer (a second `answer_held` for the same wait) emits a second edit with the new answer.
- [ ] No edit for an answer applied at once (no `answer_held` event) and none for a wait without a card.
- [ ] Restart: the cursor is in `desk_state`, so a restarted engine emits no second edit for an event already handled (test `a restart repeats no edit`).
- [ ] `engine rebuild --check` stays clean for `desk_cards` and `desk_state`.

**Verify:** see verifyCommand → `# fail 0`

**Steps:**

- [ ] **Step 1: Write the tests** `a held answer edits its card: no buttons, the answered line`, `a tap on the edited card changes nothing`, `a replaced answer edits the card again`, `an answer applied at once edits nothing`, `a restart repeats no edit`. Run → FAIL (no `desk` event with step `answered`).
- [ ] **Step 2: Implement** `cards.edited(id, firstLine, answer, answeredAt, holder)` and an `answeredCards(dctx)` pass in `afterDrain` before `questionCards`.
- [ ] **Step 3: Mutation to run and report:** do not advance the cursor → `a restart repeats no edit` fails.
- [ ] **Step 4: Run the Verify command, then commit** (`feat(desk): an answered wait's card shows the answer and loses its buttons`).

```json:metadata
{"files": ["engine/lib/desk/index.js", "engine/lib/desk/cards.js", "engine/test/desk_hold_answered.test.js"], "verifyCommand": "cd engine && node --test test/desk_hold_answered.test.js test/desk_core.test.js test/desk_hold.test.js | grep -E '^# (pass|fail)'", "acceptanceCriteria": ["a held answer emits one edit card with no buttons and the exact answered line", "a tap on the edited card answers state changed; ask again", "a replaced answer edits again; an answer applied at once edits nothing", "a restart repeats no edit"], "modelTier": "standard"}
```

### Task 16: the bridge applies card edits

**Goal:** A card line with `edit: true` edits the Discord message that showed that card instead of posting a new one.

**Files:**
- Modify: `tools/discord-bridge/bridge.js` (`deskCards` 610–645)
- Test: `tools/discord-bridge/test/desk.test.js`

**Acceptance Criteria:**
- [ ] For a card with `edit === true`: find the message id whose `st.desk_msgs[<message id>]` is the card's id (the newest when several), fetch it in the home channel and `msg.edit(deskLib.render(card, null))` with `components: []` when the card has no buttons; no new message, no ping.
- [ ] No known message for that card id (trimmed from `desk_msgs`, or the fetch fails for good): post the card as a new message, once.
- [ ] A retryable failure keeps `st.card_offset` before that line, as for a post; the edit is tried again on a later tick and applied once.
- [ ] Repeat: after a bridge restart the offset is past the line, so the edit is not applied twice.
- [ ] Every other test in `tools/discord-bridge/test` passes unchanged (the edit goes through no new `.send(` call site).

**Verify:** see verifyCommand → `# fail 0` for each file

**Steps:**

- [ ] **Step 1: Write the tests** `an edit card edits the message that showed the card: text replaced, buttons gone, nothing sent`, `an edit for a card with no known message is posted once`, `a retryable edit failure is tried again and applied once`, using `s.feed({ id: 'c2', type: 'question', edit: true, text: 'alpha: tests red\nanswered approve at 15:53Z; resumes when beta is done', buttons: [] })` after a first `c2` post. Read `test/fake-client.js` for how a fetched message records `edit` calls; extend the fake only if it cannot record one. Run → FAIL (two sends).
- [ ] **Step 2: Implement** the branch in `deskCards` beside the `react` branch.
- [ ] **Step 3: Run the Verify command, then commit** (`feat(bridge): apply desk card edits`).

```json:metadata
{"files": ["tools/discord-bridge/bridge.js", "tools/discord-bridge/test/desk.test.js"], "verifyCommand": "cd tools/discord-bridge && node --test test/ | grep -E '^# (pass|fail)'", "acceptanceCriteria": ["an edit card edits the message that showed the card and sends nothing", "an edit with no known message is posted once", "a retryable failure is retried and applied once"], "modelTier": "standard"}
```

### Task 17: the lead's Engine lines and the desk spec's note

**Goal:** The lead's rules match the new engine: it idles on parked specs, holds are answered by Discord buttons, a held answer is settled, and `stopped: by the user` needs no restart.

**Files:**
- Modify: `claude/plugin/skills/queue-mode/SKILL.md` (the `[Engine]` lines, 66–71), `docs/superpowers/specs/2026-11-25-engine-desk-design.md` (§3 "Never from Discord", line 64)

**Acceptance Criteria:**
- [ ] `queue-mode/SKILL.md`, `[Engine] awaiting you` line: adds that the engine stays up while specs wait; an answer (the user's tap on the card, or `tmux-ctl engine signal` with the user's own answer) resumes it with no `engine start`; an approval hold's card has Approve and Deny buttons, and typed text never approves a hold.
- [ ] A new line `[Engine] answered: <spec>: <answer>; resumes after <spec>`: nothing to do; the answer is stored and applies when the turn is free; no reminder follows.
- [ ] `[Engine] stopped: <reason>` line: `by the user` → nothing to do, the user ended it with `tmux-ctl engine stop`; any other reason keeps today's rule (run `tmux-ctl engine start` once …).
- [ ] No line says the engine stops or exits when every spec is parked.
- [ ] The desk spec's §3 keeps its text and gains a dated note directly under the "Never from Discord" paragraph: `> 2026-12-07: answering an approval hold from Discord is now allowed, by the card's Approve / Deny buttons only (typed text is still refused). See docs/superpowers/specs/2026-12-07-engine-keeps-going-design.md §6.`
- [ ] Follow `writing-for-agents` for the skill edit (load it with the Skill tool first); `SKILL.md`'s frontmatter is unchanged.

**Verify:** see verifyCommand → the three counts are `1`, `1`, `1` and the last is `0`

**Steps:**

- [ ] **Step 1: Edit the two files** as the criteria say; keep each `[Engine]` rule one bullet.
- [ ] **Step 2: Run the Verify command** and `zsh tools/tests/all.zsh --tier fast` (a skill-text test may pin these lines; fix the test's expectation only where it quotes a line this task changed, and say so in the report).
- [ ] **Step 3: Commit** (`docs(rules): engine idles on parked specs; holds answered from Discord`).

```json:metadata
{"files": ["claude/plugin/skills/queue-mode/SKILL.md", "docs/superpowers/specs/2026-11-25-engine-desk-design.md"], "verifyCommand": "grep -c '\\[Engine\\] answered: ' claude/plugin/skills/queue-mode/SKILL.md; grep -c 'stopped: by the user' claude/plugin/skills/queue-mode/SKILL.md; grep -c '^> 2026-12-07: answering an approval hold from Discord is now allowed' docs/superpowers/specs/2026-11-25-engine-desk-design.md; grep -ci 'every spec is parked' claude/plugin/skills/queue-mode/SKILL.md", "acceptanceCriteria": ["the awaiting you rule says the engine stays up and how holds are answered", "an answered line rule exists", "stopped: by the user needs no restart", "the desk spec carries the dated note"], "modelTier": "standard"}
```

### Task 18: a job resumes a session only when it is small

**Goal:** Before the engine resumes a session for a job (a fix round, a bounce, a held worker's restart), it reads that session's last context size and resumes only below 100,000 tokens; otherwise the job starts a fresh worker, and a `fix_session` event says which and why.

**Files:**
- Modify: `engine/lib/engine/core.js` (dispatch, the `backend.resume` site ~1469–1480; `contextTokens` ~153 is reused), `engine/lib/engine/policy.js` (`loadConfig` returns `fix_resume_max_tokens`)
- Test: `engine/test/engine_fix_session.test.js` (create)
- Read: `engine/lib/engine/strategy/spec_driven.js:125-131,251` (it still names the session to resume; unchanged), `board/ctxsize.py` (what `contextTokens` runs)

**Acceptance Criteria:**
- [ ] The size is `contextTokens(prev, opts.transcriptRoot).context_tokens` of the job named by `resume_of` (the last main-thread assistant line's `input_tokens + cache_read_input_tokens + cache_creation_input_tokens`).
- [ ] Tests on canned transcripts under the test's `transcriptRoot` (`<root>/<slug>/<session id>.jsonl`), for a round-1 fix job whose implementer session is: `99,999 tokens: resumed` (`backend.resume` called once, no `start`), `100,000 tokens: fresh` and `150,000 tokens: fresh` (`backend.start` called, `resume` never), `no transcript: fresh`, `a transcript with no usage line: fresh`.
- [ ] Every job with a `resume_of` gets exactly one `fix_session` event on the job with `{resumed: true|false, tokens: <n>|null, limit: <n>}`, written before the worker starts; a job with no `resume_of` (a round-4 fresh fixer, an implement job) gets none. `engine events <spec>` shows it with a text such as `fix1 fresh: 150000 tokens ≥ 100000` / `fix1 resumed: 99999 tokens < 100000` / `fix1 fresh: context size unknown`.
- [ ] A fresh start decided here uses the brief the dispatch already wrote: the task text, the findings and the line `Earlier work on this task: brief <path>, report <path>` (what a round-4 fresh fixer gets today); nothing is added to it. Test asserts those three parts in the brief file of the `150,000` case.
- [ ] `a held worker's restart follows the same limit`: after an approved hold, a held session at 150,000 tokens is not resumed; the fresh worker's brief carries the `## Held call` section (today's unresumable path).
- [ ] `engine.json` `fix_resume_max_tokens: 200000` → the 150,000 case resumes and the event's `limit` is 200000; a value that is not a positive integer throws from `loadConfig` (`engine.json fix_resume_max_tokens must be a positive integer`).
- [ ] A resume that the backend refuses still falls back to a fresh start as today; the event then says `resumed: false` with the tokens read.
- [ ] `engine/test/engine_resume.test.js` gives the same result as on the base commit. It is not in the Verify command: on 2026-12-07 its leak check (`the real engine dir and the real agent-board tmux server are unchanged`) failed on unchanged code while the live engine was running, since the live directory changes under it; run it and report its result beside the base's.
- [ ] The strategy's own rule stays: rounds after `RESUME_FIX_ROUNDS` ask for no resume (`engine/test/engine_strategy.test.js` passes unchanged).

**Verify:** see verifyCommand → `# fail 0`

**Steps:**

- [ ] **Step 1: Write the tests** named above in `engine/test/engine_fix_session.test.js` (fake backend wrapped as in `engine_holds_core.test.js`, which records `start` and `resume` calls; write each transcript as one JSON line `{"type":"assistant","isSidechain":false,"requestId":"r1","message":{"usage":{"input_tokens":<a>,"cache_read_input_tokens":<b>,"cache_creation_input_tokens":<c>}}}` and check with `python3 -I board/ctxsize.py last <file>` that it prints the sum). Run → the `100,000` and `150,000` cases FAIL (`resume` is called).
- [ ] **Step 2: Implement** at the resume site: read the size, compare with `config.fix_resume_max_tokens ?? 100000`, emit `fix_session`, and call `backend.resume` only when below.
- [ ] **Step 3: Mutations to run and report:** compare with `<=` → `100,000 tokens: fresh` fails; treat an unknown size as resumable → `no transcript: fresh` fails.
- [ ] **Step 4: Run the Verify command, then commit** (`feat(engine): resume a session for a job only below 100k tokens`).

```json:metadata
{"files": ["engine/lib/engine/core.js", "engine/lib/engine/policy.js", "engine/test/engine_fix_session.test.js"], "verifyCommand": "cd engine && node --test test/engine_fix_session.test.js test/engine_strategy.test.js test/engine_holds_core.test.js | grep -E '^# (pass|fail)'", "acceptanceCriteria": ["99,999 tokens resumes; 100,000 and 150,000 start fresh; a missing transcript or one with no usage starts fresh", "one fix_session event {resumed, tokens, limit} per job that had a session to resume", "a fresh fixer's brief has the task text, the findings and the earlier brief and report paths", "a held worker's restart follows the same limit", "engine.json fix_resume_max_tokens overrides; a bad value throws"], "modelTier": "standard"}
```

### Task 19: an engine job is denied every Agent call

**Goal:** Inside an engine job the hook denies any `Agent` tool call with the fixed reason, records an `agent_denied` event on the job, the morning report counts them, and every job brief says so in one line.

**Files:**
- Modify: `engine/lib/engine/hold.js` (`decide`), `engine/lib/engine/core.js` (the brief writers: one line after `reportSection`), `engine/lib/engine/queue_report.js` (`render`)
- Test: `engine/test/engine_hold.test.js`, `claude/hooks/tests/test-engine-hold.sh`, `engine/test/engine_queue_report.test.js`
- Read: `claude/plugin/hooks/hooks.json:19-23` (the hook's matcher is `*`, so `Agent` calls already reach it; no registration change), `engine/bin/hold.js` (it prints whatever `decide` denies; unchanged)

**The gate, as the exact shape it accepts:** with `ENGINE_JOB` set, a hook input whose `tool_name` is exactly `Agent` is denied, whatever its `tool_input` (`subagent_type` of any value or none, `name`, `isolation`, `model`). It is a deny, not a hold: no `approval` inbox row, no wait, no pass can allow it (a `holds` row with a matching hash changes nothing). Nothing else about other tools changes. Bypass attempts to pin as tests: `subagent_type: "Explore"` (read-only), a named teammate (`name: "reviewer-fix10"`), `subagent_type: "fork"`, an empty `tool_input`, and a pre-existing unexpired pass row for that exact call hash: all denied.

**Acceptance Criteria:**
- [ ] `hold.decide(db, { tool_name: "Agent", tool_input: {...} }, env)` with `ENGINE_JOB` set returns `{ decision: "deny", reason: <the reason of Global Constraints> }` for each bypass case above, and writes one `agent_denied` event with the job, its spec, and `{ name: <tool_input.name or null>, subagent_type: <tool_input.subagent_type or null> }`; no `inbox` row, no `waits` row.
- [ ] With `ENGINE_DIR` unset or the database unreachable the call is still denied with the same reason (the event is best effort; the deny is not).
- [ ] Control: without `ENGINE_JOB`, the same input returns `{ decision: "none" }` and writes nothing. With `ENGINE_JOB` set, a `Read` call and `Bash: git status` still return `none`.
- [ ] Hook e2e (`test-engine-hold.sh`): an `Agent` input with `ENGINE_JOB=J` prints a deny whose reason is exactly the fixed text; the same input with `ENGINE_JOB` unset prints nothing and exits 0.
- [ ] Every brief the engine writes (implement, fix, review, re_review, final_review, architect) has the brief line of Global Constraints directly after its `## Report` section. Test in `engine_hold.test.js` or the file that already reads brief files: the line is present once in a worker brief, a reviewer brief and an architect brief.
- [ ] The morning report lists, per spec, `- Agent calls denied: <n>` (the count of that spec's `agent_denied` events; the line is present with `0`).
- [ ] `engine rebuild --check` stays clean (the event carries no rows).

**Verify:** see verifyCommand → `# fail 0`; the hook test's last line is `pass=<n> fail=0`

**Steps:**

- [ ] **Step 1: Write the tests:** in `engine_hold.test.js`, `an Agent call in an engine job is denied with the fixed reason and one agent_denied event` (a table of the five bypass cases), `an Agent call is denied without an engine directory`, `outside an engine job an Agent call is none and writes nothing`, `other tools in an engine job are unchanged`, `every brief carries the no-agents line once`; in `engine_queue_report.test.js`, `the report counts agent denies per spec`; two cases in `test-engine-hold.sh` after the e2e block. Run → FAIL (`decision: "none"`).
- [ ] **Step 2: Implement.** In `decide`, directly after the `ENGINE_JOB` check and before any rule is built: the `Agent` branch. Export the reason as `hold.AGENT_DENY`.
- [ ] **Step 3: Mutations to run and report:** move the branch after the pass lookup → the pre-existing-pass case fails; match `subagent_type` instead of `tool_name` → the empty-`tool_input` case fails.
- [ ] **Step 4: Run the Verify command, then commit** (`feat(engine): engine jobs are denied every Agent call`).

```json:metadata
{"files": ["engine/lib/engine/hold.js", "engine/lib/engine/core.js", "engine/lib/engine/queue_report.js", "engine/test/engine_hold.test.js", "engine/test/engine_queue_report.test.js", "claude/hooks/tests/test-engine-hold.sh"], "verifyCommand": "cd engine && node --test test/engine_hold.test.js test/engine_queue_report.test.js test/engine_holds_core.test.js | grep -E '^# (pass|fail)'; cd .. && bash claude/hooks/tests/test-engine-hold.sh | tail -1", "acceptanceCriteria": ["every Agent call in an engine job is denied with the fixed reason, any subagent_type, a named teammate and a pre-existing pass included", "one agent_denied event with name and subagent_type; no inbox row and no wait", "denied even without an engine directory", "control: no ENGINE_JOB gives none and writes nothing; other tools unchanged", "every brief carries the no-agents line once", "the morning report counts agent denies per spec"], "modelTier": "standard", "oneDeliverable": "one rule (no agents in engine jobs): its deny, its event, its count and its brief line"}
```

### Task 20: real-state check after the merge (lead only)

**Goal:** On merged `main`, a scratch engine queue shows the whole chain (scratch `rm` not held, protected edit held, a simulated desk tap answers it, the engine resumes with no restart), and the live engine and bridge run the new code.

**Lead-only:** this task restarts the live engine and bridge and reads live state; no teammate runs it.

**Files:**
- Read: `~/.local/state/agent-board/engine/agent-board.sqlite` (read-only), `~/.local/state/agent-board/engine/agent-board.lock`, `~/.local/state/agent-board/engine/agent-board.log`
- Scratch only: a `TC_ENGINE_DIR` and `TC_STATE` under the session scratchpad, a scratch tmux server (`-L <sock> -f /dev/null`, with `TMUX`, `TMUX_PANE`, `TMUX_DASH_TMUX_ARGS` unset)

**Preconditions (each with what creates it):**
- The branch is merged to `main` and `main` is checked out in `~/agent-board` (`git -C ~/agent-board log -1 --format=%s`).
- No engine-run spec is mid-job on the live engine (`tmux-ctl engine status`): a restart during a job is the user's call, a human gate.

**Acceptance Criteria:**
- [ ] **Scratch queue, one engine process, never restarted:** a scratch git repo with a one-task plan, enqueued `--runner engine --integration keep` with `--backend fake` and a script whose worker makes these hook calls through the real `engine/bin/hold.js` with the job's `ENGINE_*` env: (a) `S=<scratch>/x; mkdir -p $S; rm -rf $S` → hook prints nothing, no `approval` row; (b) `Edit` of a path on that repo's `docs/superpowers/improve/protected.txt` → deny, the spec parks, the question card in the scratch feed file has `hold:approve` and `hold:deny` buttons. Then 3 minutes pass with the engine process still alive and no `queue_finished`; then `tmux-ctl engine inbox-add --source button --source-id t1` with `{"custom_id": "<the card's approve id>"}` on stdin → within two ticks the spec is `running`, a `holds` row exists with `rule` and `path`, a second `Edit` of the same file with other text is allowed, the spec ends `done`, and the engine exits 0 by itself with one `queue_finished`. The engine's pid is the same from start to end.
- [ ] **Real state, read-only:** `engine status` on the live project lists every spec without error after the restart (the live database, created before this change, opened and migrated: `PRAGMA table_info(holds)` shows `rule` and `path`), and `engine rebuild --check --project agent-board` reports no difference. This database holds the 2026-12-04/07 batch with its parks and held answers (state aged past several day boundaries).
- [ ] **Live restart:** the live engine is restarted (`kill -TERM` the pid in the lock file, then `env -u AGENT_BOARD_LEAD tmux-ctl engine start --session agent-board`), and the bridge too (`tmux-ctl discord status` for its pid, then its stop/start); `agent-board.log` shows the new start; if a spec is `awaiting_you`, the engine process is still alive 2 minutes later (it idles) and its card in Discord has Approve / Deny buttons when it is a hold.
- [ ] **find_plan time** (Task 7's metric definition) on merged `main`: under 5 s with both `uptime` lines recorded.
- [ ] **Fix jobs start small (§8), real state, read-only:** for the session S1's `fix10:1` resumed on 2026-12-07 (`5588fb09…`, the 2.5 MB transcript under `~/.claude/projects/`), `python3 -I board/ctxsize.py last <that transcript>` prints a size at or above 100000, i.e. the new check would have started that fixer fresh; and in the scratch queue above, a fix job whose implementer transcript (written into the scratch `transcriptRoot`) is 150,000 tokens shows a `fix_session` event with `resumed: false`.
- [ ] **No agents (§9):** in the scratch queue, an `Agent` hook call with the job's `ENGINE_*` env is denied with the fixed reason and `engine events` shows `agent_denied`; from the lead's own pane (no `ENGINE_JOB`) `printf '{"tool_name":"Agent","tool_input":{}}' | bash claude/plugin/scripts/engine-hold.sh --scoped` prints nothing.

**Verify:** see verifyCommand → `holds` lists `rule` and `path`; rebuild prints no difference; the `ps` line shows the engine pid alive; `find_plan` under 5

```json:metadata
{"files": [], "verifyCommand": "sqlite3 -readonly ~/.local/state/agent-board/engine/agent-board.sqlite 'PRAGMA table_info(holds)' | grep -cE '\\|(rule|path)\\|'; tmux-ctl engine rebuild --check --project agent-board; ps -p $(head -1 ~/.local/state/agent-board/engine/agent-board.lock) -o pid=,etime=,command= | cut -c1-80; uptime; python3 -c \"import sys,time; sys.path.insert(0,'/Users/francisco.ruiz/agent-board/board'); import metrics; t=time.time(); metrics.find_plan('/Users/francisco.ruiz/agent-board','docs/superpowers/specs/2026-12-04-engine-git-safety-design.md'); print('find_plan', round(time.time()-t,1))\"; uptime", "acceptanceCriteria": ["scratch queue in one never-restarted engine process: scratch rm not held, protected edit held with hold buttons, a simulated tap resumes it, a reworded second edit passes, the engine ends by itself", "live database (aged, pre-change) opens migrated and rebuild --check is clean", "live engine and bridge restarted on merged main; an idling engine stays alive", "find_plan under 5 s on merged main with the load logged", "the 2026-12-07 fix10 session reads at or above 100000 tokens; a 150,000-token scratch session gets fix_session resumed false", "an Agent hook call is denied in a scratch engine job and passes untouched outside one"], "modelTier": "standard", "leadOnly": true}
```
