# Engine worker folder trust Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Engine workers started in a folder Claude Code has not trusted no longer hang at the trust dialog. The engine trusts the job's repo root before it launches, and a dialog that still shows fails the job at once and parks the spec with approve|fail.

**Architecture:** A new `tmux-ctl trust <dir>` command, a Python helper `tools/lib/trust.py`, writes `projects[<root>].hasTrustDialogAccepted = true` into `~/.claude.json` atomically and checks the write by reading it back. `tmux-ctl agent --trust` calls it just before the window starts, and the engine's `claude-tmux` backend always passes `--trust`. The backend also reads a heartbeat-less job's pane on each tick. On the dialog's line it reports `trust_dialog`: the core fails the attempt without a retry and parks the spec. `approve` trusts the folder, kills the pane and starts a fresh attempt outside the retry count.

**Tech Stack:** zsh (`bin/tmux-ctl`), Python 3 stdlib (`tools/lib/trust.py`, unittest), Node ≥ 22.13 (`engine/`, `node --test`), tmux.

**Spec:** docs/superpowers/specs/2026-11-25-engine-worker-trust-design.md

```json:manifest
{"spec": "docs/superpowers/specs/2026-11-25-engine-worker-trust-design.md", "base": "b472cd3bc78c254d000a799f055552f7b9b6e740",
 "depends_on": [],
 "writes": [
  {"path": "tools/lib/trust.py", "mode": "create"},
  {"path": "tools/tests/test_trust.py", "mode": "create"},
  {"path": "bin/tmux-ctl", "mode": "modify"},
  {"path": "tools/tests/test_agent_trust.zsh", "mode": "create"},
  {"path": "engine/test/fixtures/trust-dialog.txt", "mode": "create"},
  {"path": "engine/test/fixtures/trust-dialog-hooks.txt", "mode": "create"},
  {"path": "engine/test/fixtures/README-trust.md", "mode": "create"},
  {"path": "engine/test/trust_dialog_fixtures.test.js", "mode": "create"},
  {"path": "engine/lib/engine/trust.js", "mode": "create"},
  {"path": "engine/lib/engine/backend/claude_tmux.js", "mode": "modify"},
  {"path": "engine/lib/engine/backend/fake.js", "mode": "modify"},
  {"path": "engine/lib/engine/core.js", "mode": "modify"},
  {"path": "engine/lib/engine/policy.js", "mode": "modify"},
  {"path": "engine/test/engine_trust.test.js", "mode": "create"},
  {"path": "docs/superpowers/notes/2026-11-30-engine-worker-trust-real-run.md", "mode": "create"}
 ],
 "reads": ["tools/tests/fixtures/dialogs/trust.txt", "tools/tests/lib.zsh", "engine/lib/engine/rebuild.js", "engine/test/engine_helpers.js", "engine/test/engine_backend.test.js", "docs/superpowers/notes/2026-11-24-engine-part-3-real-run.md"],
 "produces": ["tmux-ctl trust", "tmux-ctl agent --trust", "trust_dialog job failure"],
 "consumes": [],
 "tests": ["tools/tests/test_trust.py", "tools/tests/test_agent_trust.zsh", "engine/test/trust_dialog_fixtures.test.js", "engine/test/engine_trust.test.js"]}
```

## Global Constraints

- The JSON write (D2): read `~/.claude.json` and set only `projects[<root>].hasTrustDialogAccepted = true`, creating `projects[<root>]` when it is missing and keeping every other key. Write a temp file in the same directory with mode 0600 and rename it over the original. Then read the file back and check the key. If the key is missing, retry up to 3 times, 200 ms apart.
- Root (D2): inside a git repo, `git rev-parse --path-format=absolute --git-common-dir` minus a trailing `/.git`, so a worktree resolves to its main checkout. Outside a repo, the folder itself (absolute, symlinks resolved). A root equal to `$HOME` exits 2 with `refusing to trust $HOME`, the literal text with `$HOME` expanded.
- Output lines are exact: `trusted <root>`, `already trusted <root>`, `could not trust <root>: <why>` (exit 1), `~/.claude.json does not parse: not touched` (exit 1, the file byte-identical). After `trusted`/`already trusted`, one line `hooks declared in: <path>[, <path>…]` lists the files among `<root>/.claude/settings.json` and `<root>/.claude/settings.local.json` that parse and hold a top-level `hooks` key; the line is printed only when there is one.
- Seams: `HOME` (where `.claude.json` lives) and `TC_CLAUDE_JSON` (a full path override, which wins).
- `--remove <dir>` (A4 cleanup only) uses the same atomic path and the same read-back check. It deletes `projects[<root>]` entirely and prints `removed <root>`, or `not trusted <root>` when there is no entry.
- D1: only engine jobs trust automatically. `tmux-ctl agent` without `--trust` writes nothing, and the lead's teammates are unchanged.
- D4 detection line: `Is this a project you created or one you trust?`. It must match every captured fixture: Task 3 checks this.
- D4 park: question `Claude Code asks to trust <root> (folder <dir>)`, plus `; hooks declared in: <paths>` when there are any. Options `approve|fail`, recommendation approve (low). The fail outcome is `failed — folder not trusted: <root>`.
- A5: no test touches the real `~/.claude.json`, the real engine dir (`~/.local/state/agent-board/engine`) or the real tmux server. Every test sets `TC_CLAUDE_JSON` (or `HOME`) to a scratch path. Only Task 5's two documented writes touch the real file.
- Never `--dangerously-skip-permissions` and never `-p` to dodge the dialog.
- Commits: conventional with scope (`feat(tmux-ctl): …`, `feat(engine): …`, `test(engine): …`, `docs(notes): …`). End each commit with the attribution trailer your harness specifies.

**User decisions (already made):**
- "trust must not be a manual step" (user, Discord 2026-11-25).
- D1 option 1: queueing a spec is consent to trust its repo root (user, Discord 2026-11-25).
- Run this spec now (user, desk answer `run`, 2026-11-30).

## Review Focus

1. A path with spaces or a symlinked parent (`/tmp` → `/private/tmp` on macOS): the root written to `projects` must be the resolved absolute path Claude Code keys on, not the raw argument. Test: `test_symlinked_dir_resolves` in Task 1.
2. `~/.claude.json` missing entirely (a fresh machine or a scratch HOME): trust creates it with the one entry, mode 0600. Test: `test_missing_file_created` in Task 1.
3. A dialog that shows after a status record already exists (the worker reported once and then stopped at the dialog): only heartbeat-less jobs are scanned, so the 2-minute heartbeat path still catches this case. Decided: no extra scan. Task 4's test `trust dialog after a heartbeat is not scanned` pins that the backend does not capture-pane on every tick for every job.
4. An `approve` that arrives while another spec holds the turn: the answer is held and applied later, as for other parks. The fresh attempt must not start twice. Test in Task 4: `held approve starts one fresh attempt`.
5. `engine rebuild --check` after the new events: a replay must reproduce the trust park and the fresh job. Test in Task 4.

---

### Task 1: `tmux-ctl trust` and `--remove`

**Goal:** `tmux-ctl trust [--remove] <dir>` writes or removes the folder-trust entry for `<dir>`'s repo root in `~/.claude.json`, atomically, with a read-back check.

**Files:**
- Create: `tools/lib/trust.py`
- Create: `tools/tests/test_trust.py`
- Modify: `bin/tmux-ctl`: a `trust)` case next to `dialog)`; add `trust` to the outside-tmux allowlist on the `[[ -n "$TMUX" || … ]] || die "not inside tmux"` line; one help line in the header comment (`#   tmux-ctl trust [--remove] <dir>          trust <dir>'s repo root in ~/.claude.json (engine workers)`).

**Acceptance Criteria:**
- [ ] A1: against a scratch `TC_CLAUDE_JSON` holding other projects and top-level keys, `trust` sets only `projects[<root>].hasTrustDialogAccepted` (a deep-equal of the file minus that key against the original), and the file mode is 0600.
- [ ] A second call prints `already trusted <root>` and leaves the file byte-identical.
- [ ] A worktree path resolves to its main checkout's root. A folder outside any repo resolves to itself. `$HOME` exits 2 with `refusing to trust <home>`.
- [ ] A file that does not parse is left byte-identical, with exit 1 and `~/.claude.json does not parse: not touched`.
- [ ] A concurrent writer (a thread rewriting the file without the key every 20 ms during the call) ends either with `trusted` (key present on read-back) or with `could not trust` and exit 1. Never `trusted` with the key absent. Mutation: make the read-back always succeed → the test fails.
- [ ] A root whose `.claude/settings.json` holds `hooks` prints `hooks declared in: <root>/.claude/settings.json` after the trust line. A root with no hooks prints no such line.
- [ ] `--remove` deletes `projects[<root>]` and keeps everything else, and a second `--remove` prints `not trusted <root>`.
- [ ] `env -u TMUX bin/tmux-ctl trust <dir>` works outside tmux.

**Verify:** `python3 -m unittest discover -s tools/tests -p 'test_trust.py' -v` → `OK`, no failures

**Steps:**

- [ ] **Step 1: Write the failing tests** in `tools/tests/test_trust.py`. Each test makes a temp dir, writes a seed `claude.json` there, and runs `bin/tmux-ctl trust …` via `subprocess.run` with `env` = `os.environ` minus `TMUX`, `TMUX_PANE`, `TMUX_DASH_TMUX_ARGS`, plus `TC_CLAUDE_JSON=<tmp>/claude.json` and `HOME=<tmp>/home`. Seed: `{"numStartups": 3, "projects": {"/other": {"allowedTools": ["x"], "hasTrustDialogAccepted": false}}, "oauthAccount": {"k": "v"}}`. Tests:
  - `test_sets_only_the_key`: after trust on a `git init` repo, `projects[root] == {"hasTrustDialogAccepted": True}`. Popping `projects[root]` from the loaded data gives back the seed exactly. `stat.S_IMODE(os.stat(f).st_mode) == 0o600`. stdout `trusted <root>\n`.
  - `test_existing_entry_keys_kept`: with a seed holding `projects[root] = {"allowedTools": ["y"]}`, after trust the entry is `{"allowedTools": ["y"], "hasTrustDialogAccepted": True}`.
  - `test_second_call_already_trusted`: the bytes are the same before and after the second call, and stdout is `already trusted <root>`.
  - `test_worktree_resolves_to_main`: `git worktree add <tmp>/wt -b b` (after an initial empty commit). Trust on `<tmp>/wt` writes key `realpath(repo)`.
  - `test_plain_folder_is_itself`: a non-repo folder under the temp dir becomes the key `realpath(folder)`. Run git with `GIT_CEILING_DIRECTORIES=<tmp>` so a parent repo cannot leak in.
  - `test_symlinked_dir_resolves`: a symlink `<tmp>/link → <tmp>/repo`. The key is `realpath(repo)`.
  - `test_home_refused`: `HOME=<tmp>/home` (a folder outside git, `GIT_CEILING_DIRECTORIES` set). Trust on it gives rc 2, stderr contains `refusing to trust <realpath home>`, and the file is byte-identical.
  - `test_bad_json_untouched`: seed bytes `{"projects": ` give rc 1, stderr `~/.claude.json does not parse: not touched`, and byte-identical bytes.
  - `test_missing_file_created`: no seed file. The result is `{"projects": {root: {"hasTrustDialogAccepted": True}}}`, mode 0600.
  - `test_concurrent_writer_never_silent`: a `threading.Thread` loop writes the seed (without the key) to the file every 20 ms until stopped. Run trust, stop the thread, then assert `rc == 0 and out.startswith("trusted ")` or `rc == 1 and "could not trust" in err`. The test runs the helper with `TC_TRUST_TRACE=1`. `readback()` then prints `readback ok` to stderr, but only after a `json.load` of the file that contains the key. When rc is 0, assert that line is in stderr. Mutation: make `readback()` return True without loading → no trace line → the test fails.
  - `test_hooks_line`: `<root>/.claude/settings.json` = `{"hooks": {"Stop": []}}` and `<root>/.claude/settings.local.json` = `{"model": "x"}`. stdout line 2 is `hooks declared in: <root>/.claude/settings.json`. With no hooks in either file, there is exactly 1 stdout line.
  - `test_remove`: trust, then `--remove`. `projects` equals the seed's projects. A second `--remove` prints `not trusted <root>`.

- [ ] **Step 2: Run the tests to check they fail.** Run: `python3 -m unittest discover -s tools/tests -p 'test_trust.py' -v`. Expected: every test FAILs or ERRORs with `unknown command 'trust'`.

- [ ] **Step 3: Implement `tools/lib/trust.py`**: `main(argv) -> int`, with `resolve_root(d: str) -> str`, `claude_json_path() -> str`, `write_atomic(path: str, data: dict) -> None` (`tempfile.mkstemp(dir=os.path.dirname(path))`, `os.fchmod(fd, 0o600)`, `json.dump(..., indent=2)`, `os.replace`), `readback(path, root, want: bool) -> bool` and `declared_hooks(root) -> list[str]`. Loop: up to 4 tries (1 + 3 retries, `time.sleep(0.2)` between). Each try re-reads the file, sets or deletes the key, writes, and reads back. Output and exit codes as Global Constraints say. The `tmux-ctl` case is `exec python3 -I "${0:A:h:h}/tools/lib/trust.py" "$@"`. Usage errors (no dir, a missing dir) exit 2 with `usage: tmux-ctl trust [--remove] <dir>`.

- [ ] **Step 4: Run the tests to check they pass.** Run the Verify command. Expected: `OK`.

- [ ] **Step 5: Leak check.** `ls -l ~/.claude.json` shows the same mtime before and after the suite (A5). Record both lines in the report.

- [ ] **Step 6: Commit.** `git add tools/lib/trust.py tools/tests/test_trust.py bin/tmux-ctl && git commit -m "feat(tmux-ctl): trust <dir> writes folder trust to ~/.claude.json atomically"`

```json:metadata
{"files": ["tools/lib/trust.py", "tools/tests/test_trust.py", "bin/tmux-ctl"], "verifyCommand": "python3 -m unittest discover -s tools/tests -p 'test_trust.py' -v", "acceptanceCriteria": ["sets only the key, mode 0600, deep-equal rest", "second call already trusted, byte-identical", "worktree -> main root; plain folder -> itself; $HOME refused exit 2", "bad JSON byte-identical exit 1", "concurrent writer: trusted after retry or could not trust, never silent", "hooks declared in line", "--remove", "works outside tmux"], "modelTier": "standard"}
```

### Task 2: `tmux-ctl agent --trust`

**Goal:** `tmux-ctl agent … --trust` runs `tmux-ctl trust <root>` before the worker's window starts `claude`. Without `--trust`, nothing is written.

**Files:**
- Modify: `bin/tmux-ctl` (the `agent)` case only)
- Create: `tools/tests/test_agent_trust.zsh`

**Acceptance Criteria:**
- [ ] A2: in a scratch repo on a scratch tmux server (`tools/tests/lib.zsh` `tt_setup`), `agent w --dir <repo> --trust --brief <f>` with `TC_AGENT_CMD` set to a stub that appends `claude` to an order log, and `TC_CLAUDE_JSON` set to a scratch file, leaves the scratch file with the trust entry. The order log shows `trust` (appended by a `TC_TRUST_LOG` hook in the trust call; see Step 3) before `claude`.
- [ ] Without `--trust`, the scratch `TC_CLAUDE_JSON` does not exist after the launch. Mutation: make the trust call unconditional → this check fails.
- [ ] A failed trust (`TC_CLAUDE_JSON` pointing at a file that does not parse) prints the `could not trust`/`does not parse` line on stderr, and the window still starts (D3: the launch goes on).
- [ ] `TC_AGENT_DRYRUN=1` with `--trust` prints `DRYRUN trust: <root>` and writes nothing.

**Verify:** `zsh tools/tests/test_agent_trust.zsh; echo rc=$?` → no `FAIL` line, `rc=0`

**Steps:**

- [ ] **Step 1: Write the failing test** `tools/tests/test_agent_trust.zsh`, modelled on `tools/tests/test_agent_dir.zsh` and `test_agent_launch.zsh` (same `source lib.zsh`, `tt_setup`, `check`). Read `test_agent_launch.zsh` for how a real window is started on the scratch server and polled. The stub: `TC_AGENT_CMD="print claude >> ${(q)work}/order.log"`.
- [ ] **Step 2: Run it to check it fails.** Expected: FAIL `unknown agent option '--trust'`.
- [ ] **Step 3: Implement.** Parse `--trust) trust=1; shift ;;`. After the `DRYRUN` exit (print `DRYRUN trust: $root` there when `trust=1`) and after the window-exists check, before `t new-window`: `if (( trust )); then "${0:A}" trust "$root" || print -u2 "tmux-ctl: agent: trust failed for $root: launch goes on"; fi`. The trust helper appends `trust` to `$TC_TRUST_LOG` when that is set (a test seam, one line in `trust.py`'s `main`).
- [ ] **Step 4: Run it to check it passes.** Run the Verify command.
- [ ] **Step 5: Run the neighbouring suites unchanged:** `zsh tools/tests/test_agent_dir.zsh; echo rc=$?` and `zsh tools/tests/test_agent_launch.zsh; echo rc=$?` → both `rc=0`.
- [ ] **Step 6: Commit.** `git add bin/tmux-ctl tools/lib/trust.py tools/tests/test_agent_trust.zsh && git commit -m "feat(tmux-ctl): agent --trust trusts the worker's repo root before claude starts"`

```json:metadata
{"files": ["bin/tmux-ctl", "tools/lib/trust.py", "tools/tests/test_agent_trust.zsh"], "verifyCommand": "zsh tools/tests/test_agent_trust.zsh; echo rc=$?", "acceptanceCriteria": ["--trust writes trust before claude starts (order log)", "without --trust nothing written", "failed trust: launch goes on", "DRYRUN prints trust root, writes nothing"], "modelTier": "standard"}
```

### Task 3: Capture the trust dialog fixtures (D5, D6)

**Goal:** Two real captures of Claude Code's trust dialog from the installed version, one without hooks and one with a hook declared, stored as engine fixtures, plus a test that the D4 detection line matches them and the existing `tools/tests/fixtures/dialogs/trust.txt`.

**Files:**
- Create: `engine/test/fixtures/trust-dialog.txt`, `engine/test/fixtures/trust-dialog-hooks.txt`, `engine/test/fixtures/README-trust.md`
- Create: `engine/test/trust_dialog_fixtures.test.js`

**Acceptance Criteria:**
- [ ] Both fixtures are `capture-pane -p -J` output from a real `claude` (version recorded in `README-trust.md` with `claude --version`). They come from a scratch tmux server (`~/.local/bin/tmux -L trustcap-$$ -f /dev/null`) in a fresh `git init` folder under `${TMPDIR}`, the hooks one with `.claude/settings.json` = `{"hooks": {"Stop": [{"hooks": [{"type": "command", "command": "true"}]}]}}`. Scratch paths are replaced with `/tmp/scratch` by `sed`. `grep -c '/Users/\|/var/folders'` gives 0 for each file.
- [ ] Nothing was pressed in the dialog (kill the server while the dialog shows). So no trust entry is written: `python3 -c` over `~/.claude.json` shows no `projects` key for either scratch root before and after. Both outputs are recorded in `README-trust.md`.
- [ ] `trust_dialog_fixtures.test.js` asserts that the line `Is this a project you created or one you trust?` is found (as a substring of the `-J` joined text) in all three files. If a capture does not contain it, stop and report to the lead with the capture: D4's line then changes (spec D6).
- [ ] `README-trust.md` names the hooks-warning text the hooks capture shows (the exact line), or says the installed version shows none.

**Verify:** `cd engine && node --test test/trust_dialog_fixtures.test.js; echo rc=$?` → `# fail 0`, `rc=0`

**Steps:**

- [ ] **Step 1: Capture**, following `tools/tests/fixtures/dialogs/README.md` "Commands used" (200x50 pane; poll `capture-pane` until `Enter to confirm` shows). Start the scratch server with `env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS` so nothing reaches the live server. Kill the server with the dialog still up, then `rm -rf` the scratch folders.
- [ ] **Step 2: Write the test** (reads the three files with `fs.readFileSync`, one `assert.ok(text.includes(LINE))` per file). Export the line from `engine/lib/engine/trust.js` as `DIALOG_LINE` (create that file with just this constant; Task 4 extends it).
- [ ] **Step 3: Run the Verify command.** Mutation: change one word of `DIALOG_LINE` → the test fails.
- [ ] **Step 4: Commit.** `git add engine/test/fixtures/trust-dialog*.txt engine/test/fixtures/README-trust.md engine/test/trust_dialog_fixtures.test.js engine/lib/engine/trust.js && git commit -m "test(engine): real trust-dialog captures, with and without declared hooks"`

```json:metadata
{"files": ["engine/test/fixtures/trust-dialog.txt", "engine/test/fixtures/trust-dialog-hooks.txt", "engine/test/fixtures/README-trust.md", "engine/test/trust_dialog_fixtures.test.js", "engine/lib/engine/trust.js"], "verifyCommand": "cd engine && node --test test/trust_dialog_fixtures.test.js; echo rc=$?", "acceptanceCriteria": ["two real captures, redacted, version recorded", "no trust entry written for the scratch roots", "detection line found in all three fixtures", "hooks warning text named"], "modelTier": "standard"}
```

### Task 4: Engine: trust before launch, fail fast on the dialog, approve|fail park (D3, D4)

**Goal:** The `claude-tmux` backend launches every job with `--trust` and reports a heartbeat-less pane that shows the trust dialog. The core fails such a job at once with `trust_dialog` (no retry) and parks the spec. `approve` trusts the folder, kills the stuck pane by its pid and starts a fresh attempt outside the retry count. `fail` ends the spec.

**Files:**
- Modify: `engine/lib/engine/backend/claude_tmux.js`, `engine/lib/engine/backend/fake.js`, `engine/lib/engine/core.js`, `engine/lib/engine/policy.js` (the site recommendation, if parks take theirs from there)
- Modify: `engine/lib/engine/trust.js` (from Task 3: add `rootOf(dir)` and `declaredHooks(root)`, the same rules as `tools/lib/trust.py`, read-only)
- Create: `engine/test/engine_trust.test.js`

**Constraints:**
- `launch()` passes `--trust` in every call, resumes included.
- Detection: only for a live entry with no status record yet. Use `capture-pane -p -J -t <pane>` with the existing `tmux()` wrapper, once per poll, and match `DIALOG_LINE`. Report it as a backend event once per handle, the way the limit line is reported (`type: "status", state: "trust_dialog"`). Then `pollBackend`/`onWorker` deliver it through the inbox, so `rebuild` replays it.
- The core handles `trust_dialog` like a failed attempt with no retry and no architect case. The park uses the spec's exact question and options (Global Constraints), a new park kind/step (for example `core:trust:<job id>`), and stores `{job, dir, root}` with the park. The engine posts it through its usual awaiting_you path; no new notifier.
- On `approve`: run `tmux-ctl trust <dir>` (the backend or an effect, spawned with the engine's `tmuxCtl` path). Kill the stuck pane: `kill` the pane's `#{pane_pid}`, then `kill-pane`. Create a new job for the same kind/task/tier/model with `try` unchanged and no extra `spent_attempts` (it does not count against the retry budget or the attempt budget). On `fail`: `done` with `failed — folder not trusted: <root>`.
- An approve held while another spec holds the turn is applied once, when the turn frees.
- No change to how other failure reasons, parks or holds behave: the existing engine suite stays green.

**Acceptance Criteria:**
- [ ] A3: with the fake backend scripted to emit the trust_dialog status (add a scripted step `{trust_dialog: true, at}` to `fake.js`), the job fails `trust_dialog` within one tick. The spec is `awaiting_you` with the question `Claude Code asks to trust <root> (folder <dir>)` and options `approve|fail`, and no retry timer or backoff job exists.
- [ ] A claude_tmux backend test, with a stub tmux bin (`TC_TMUX_BIN` or `opts.tmuxBin`) whose `capture-pane` prints `engine/test/fixtures/trust-dialog.txt` and then `trust-dialog-hooks.txt`, reports `trust_dialog` on the first poll for both, and only once per handle. For a handle that has a status record, the stub's call log shows no `capture-pane` for the trust check.
- [ ] `approve` (via the same signal path as other parks) calls trust for `<dir>` (stub `tmuxCtl` logs its argv), kills the stuck pane by its pid (stub log), and creates exactly one fresh job. The fresh job's `try` equals the failed job's, and the spec's `spent_attempts` is unchanged by the trust retry.
- [ ] `fail` ends the spec `done` with outcome `failed — folder not trusted: <root>`.
- [ ] With a root that declares hooks, the question ends with `; hooks declared in: <root>/.claude/settings.json`.
- [ ] `held approve starts one fresh attempt`: an approve stored while another spec holds the turn produces one fresh job after the turn frees, never two.
- [ ] `engine rebuild --check` returns 0 on the test DB after the park and after the approve (A3).
- [ ] `launch()` argv contains `--trust` (stub `tmuxCtl` log), for `start` and for `resume`.
- [ ] The whole engine suite passes: `cd engine && node --test test/*.test.js` with `# fail 0`. Under all.zsh load, `engine_resume.test.js` kill points are known to time out; re-run that file alone before calling it red (shared context).
- [ ] A5 leak check: the tests set `TC_ENGINE_DIR`, `TC_STATE` and `TC_CLAUDE_JSON` to scratch paths, unset `TMUX`, `TMUX_PANE` and `TMUX_DASH_TMUX_ARGS`, and the mtime of `~/.claude.json` and of the real engine dir is unchanged across the run (recorded in the report).

**Verify:** `cd engine && node --test test/engine_trust.test.js test/trust_dialog_fixtures.test.js test/engine_rebuild.test.js test/engine_backend.test.js; echo rc=$?` → `# fail 0`, `rc=0`

```json:metadata
{"files": ["engine/lib/engine/backend/claude_tmux.js", "engine/lib/engine/backend/fake.js", "engine/lib/engine/core.js", "engine/lib/engine/policy.js", "engine/lib/engine/trust.js", "engine/test/engine_trust.test.js"], "verifyCommand": "cd engine && node --test test/engine_trust.test.js test/trust_dialog_fixtures.test.js test/engine_rebuild.test.js test/engine_backend.test.js; echo rc=$?", "acceptanceCriteria": ["trust_dialog fails within one tick and parks approve|fail with the exact question", "claude_tmux detects both fixtures once per handle, no scan after a heartbeat", "approve: trust, kill by pane pid, one fresh attempt, try and spent_attempts unchanged", "fail: done failed — folder not trusted: <root>", "hooks list in question", "held approve starts one attempt", "rebuild --check 0", "--trust on every launch", "whole engine suite green", "no leak to real state"], "modelTier": "frontier"}
```

### Task 5: Real run (A4) and note

**Goal:** Show on the real machine that an engine worker in a fresh untrusted repo starts with no dialog and reaches its first heartbeat, and that a failed trust parks `trust_dialog` within one tick. Record it in a note.

**Files:**
- Create: `docs/superpowers/notes/2026-11-30-engine-worker-trust-real-run.md`

**Constraints:**
- Scratch everything except `~/.claude.json`: a fresh `git init` repo under `${TMPDIR}` (outside any trusted folder), a scratch `TC_ENGINE_DIR`, `TC_STATE` and tmux server (`~/.local/bin/tmux -L <sock> -f /dev/null`, with `TMUX`, `TMUX_PANE` and `TMUX_DASH_TMUX_ARGS` unset; shared context). Start the engine with `env -u AGENT_BOARD_LEAD`.
- The real `~/.claude.json` is written exactly twice: the trust of the scratch root, then `tmux-ctl trust --remove <dir>`. Before the run, copy it to `~/.claude/backups/claude.json.pre-trust-run-20261130` and record the copy's path in the note. Never restore it wholesale, because Claude Code writes the file live.
- One real worker on Haiku (`mechanical` tier), with a one-line task such as writing a report file.
- The second run points `TC_CLAUDE_JSON` at a read-only copy (`chmod 0444` on the file and `chmod 0555` on its directory, so the rename fails). The trust then fails, the dialog shows, and the engine must park `trust_dialog` within one tick. Answer nothing; kill the scratch server afterwards.
- Every scratch tmux server, engine process and folder is killed or removed by PID/path at the end and checked with `ps` / `ls`.

**Acceptance Criteria:**
- [ ] The note records: the scratch root, `claude --version`, the engine log lines from dispatch to the first status (heartbeat) with timestamps, and that no dialog showed (a `capture-pane` snippet).
- [ ] The note records the `trusted <root>` line and later `removed <root>`. After cleanup, `python3 -c 'import json,os;print(<root> in json.load(open(os.path.expanduser("~/.claude.json"))).get("projects",{}))'` prints `False`.
- [ ] The note records the second run's `trust_dialog` park (its event line and the park question) and the time from dispatch to park (≤ one tick plus capture time).
- [ ] The note records cleanup evidence: `ps` with no scratch engine or tmux server left, and the scratch folders gone.
- [ ] Real state (writing-plans-extras §4): the note also records `tmux-ctl engine status` for the live engine before and after, unchanged by the run.

**Verify:** `grep -c -e '^## ' docs/superpowers/notes/2026-11-30-engine-worker-trust-real-run.md` → at least 4 (Setup, Run 1, Run 2, Cleanup)

```json:metadata
{"files": ["docs/superpowers/notes/2026-11-30-engine-worker-trust-real-run.md"], "verifyCommand": "grep -c -e '^## ' docs/superpowers/notes/2026-11-30-engine-worker-trust-real-run.md", "acceptanceCriteria": ["run 1: no dialog, first heartbeat, trusted then removed, root absent after", "run 2: trust_dialog park within one tick", "cleanup evidence", "live engine status unchanged"], "modelTier": "frontier"}
```
