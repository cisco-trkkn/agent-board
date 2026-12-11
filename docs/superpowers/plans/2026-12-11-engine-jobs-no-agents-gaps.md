# Engine Jobs Start No Agents: Workflow and `claude` Gaps Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Inside an engine job the hold hook denies the `Workflow` tool and any Bash command that starts `claude`, as it already denies `Agent`, and every `agent_denied` event says which way the agent was started (`via`).

**Architecture:** All of it is in `engine/lib/engine/hold.js` `decide`, ahead of the hold rules: the `Agent` branch also takes `Workflow`, and a new `startsClaude(command)` finds each simple-command start of `claude` with one regex (`CLAUDE_START`) and judges its arguments with the existing `bashWords` (gaining a `{ flags: true }` option) and `leadingAssignments`. `noteAgentDenied` takes the event fields from its caller. `claude/worker.md` gets one rule line.

**Tech Stack:** node ≥ 22.13 (`node:test`, `node:sqlite`), zsh for Verify commands.

**Spec:** `docs/superpowers/specs/2026-12-11-engine-jobs-no-agents-gaps-design.md` (approved by the user 2026-12-11).

**How this plan is run — lead's attention:** `engine/lib/engine/hold.js` and `claude/worker.md` are both in `docs/superpowers/improve/protected.txt`. An engine worker editing them gets an `improve_protected` approval hold on every write (context: "improve_protected holds fire for in-worktree edits"). The planner assumes the lead runs this plan with subagent-driven-development, not through the engine; queued on the engine it needs one approval per edit. After the merge the hook is live at once for new tool calls (engine-hold.sh runs `engine/bin/hold.js` from the checkout per call); no engine restart is needed for the hook itself.

**Planner's assumptions** (the spec leaves these to the builder):

1. `env` options: a cluster ending in `u`, `C` or `S` takes the next word as its value (`-u NAME`, `-iu NAME`, `-C dir`); any other `-x`/`--long[=v]` word and any `NAME=value` word is skipped. `env -S 'claude -p'` (quoted) is not caught: a quoted start is out of scope like `sh -c`.
2. A start is recognised after `^`, `;`, `&`, `|`, `(`, `$(`, a backtick or a newline, with optional blanks. Wrappers other than `env` (`nohup`, `exec`, `time`, `command`, `xargs`) are not in the spec's list and are not caught.
3. `claude --version`, `-v` or `--help` passes only as the single word before the end of that simple command (`;`, `|`, `&&`, newline, as `bashWords` stops). `claude --version &` or `$(claude --version)` sees a second word (`&`, `--version)`) and is denied: fails closed, never a gap.
4. A start whose end lies inside a quote (`echo "a; claude -p"`, `git commit -m "x; claude"`) is not a start (`inQuote`, existing).
5. The `npx` form passes `--version`/`-v`/`--help` alone too (same rule after the match).
6. The `agent_denied` detail per path: Agent `{via: "Agent", name, subagent_type}` (both as today, `null` when absent); Workflow `{via: "Workflow"}`; Bash `{via: "bash", command}` with the full command text. `queue_report.js` only counts the events and is unchanged.
7. A Bash command that both starts `claude` and matches a hold rule (`claude -p x; git push`) gets the flat agent deny: no inbox row, no pass.

```json:manifest
{"spec": "docs/superpowers/specs/2026-12-11-engine-jobs-no-agents-gaps-design.md", "base": "b4d9092c8977a3fbee216801f70697f7b62a647e",
 "depends_on": [],
 "writes": [
  {"path": "engine/lib/engine/hold.js", "mode": "modify"},
  {"path": "engine/test/engine_hold.test.js", "mode": "modify"},
  {"path": "claude/worker.md", "mode": "modify"}],
 "reads": ["engine/bin/hold.js", "engine/lib/engine/db.js", "engine/lib/engine/queue_report.js", "engine/test/engine_queue_report.test.js",
  "claude/plugin/hooks/hooks.json", "claude/plugin/scripts/engine-hold.sh", "docs/superpowers/improve/protected.txt", "tools/tests/all.zsh"],
 "produces": ["Workflow deny in engine jobs", "claude Bash deny in engine jobs", "agent_denied via field"],
 "consumes": ["Agent deny (engine-keeps-going Task 19)"],
 "tests": ["engine/test/engine_hold.test.js", "engine/test/engine_queue_report.test.js"]}
```

## Global Constraints

- Only inside an engine job (`env.ENGINE_JOB` set). Without it `decide` returns `{ decision: "none" }` first, as today; nothing changes for the lead, teammates or plain sessions.
- Every new deny uses `AGENT_DENY` unchanged: `"engine jobs start no agents: the engine reviews your work after this job; do the work yourself and write your report"`.
- The deny is flat: no inbox row, no wait, no hold, no pass lookup.
- `agent_denied` stays best effort through `noteAgentDenied`: no engine database → no event and none is created; a failure writes one stderr line and never undoes the deny.
- No second shell parser: reuse `inQuote`, `leadingAssignments` and `bashWords` (the `rm` rule's word splitting).
- Not a sandbox: `sh -c "claude …"`, `bash -c`, `eval`, scripts and node spawns pass.

**User decisions (already made):**
- "deny any `claude` start" — not only `claude -p`/`--print` (spec, Approaches 3).
- Extend the hold hook; no `--disallowedTools` launch flag (spec, Approaches 1–2).

## Review Focus

1. A word containing `claude` that is not a command start (`cat claude-notes.md`, `grep claude f`, `which claude`, `claude-code`, `./claude.sh`) must pass, or every job that greps its own notes is denied — Task 2 `CLAUDE_PASSED`.
2. `claude` inside a quoted argument (`git commit -m "run claude"`, `echo "a; claude -p"`) must pass: commit messages mention claude — Task 2 `CLAUDE_PASSED`.
3. `claude --version` / `--help` piped or chained (`claude --help | head -3`) passes, and a pass form chained with a real start (`claude --version && claude -p x`) is denied — Task 2 both tables.
4. Outside an engine job every denied form, Workflow included, is `none` and writes nothing — Task 1 and Task 2 "outside an engine job" tests.
5. No engine directory (a job env with only `ENGINE_JOB`) still denies Workflow and `claude` through the real hook binary — Task 1 and Task 2 `bin:` tests.

---

### Task 1: Deny Workflow in an engine job; agent_denied carries `via`

**Goal:** `decide` denies a `Workflow` call in an engine job with `AGENT_DENY` and an `agent_denied` event `{via: "Workflow"}`; the `Agent` event gains `via: "Agent"`.

**Files:**
- Modify: `engine/lib/engine/hold.js` (`noteAgentDenied` ~249–269, `decide` ~271–277)
- Test: `engine/test/engine_hold.test.js` (Agent detail assertion ~403; new tests before `test("other tools in an engine job are unchanged"`)

**Acceptance Criteria:**
- [ ] `hold.decide(null, {tool_name: "Workflow", …}, jobEnv, 1000)` returns `{ decision: "deny", reason: AGENT_DENY }` and writes exactly one event: kind `agent_denied`, job `J`, spec `S`, detail `{rows: [], via: "Workflow"}`.
- [ ] An `Agent` deny's detail is `{rows: [], via: "Agent", name, subagent_type}`.
- [ ] `engine/bin/hold.js` prints the PreToolUse deny with `AGENT_DENY` for a Workflow call, with and without `ENGINE_DIR`.
- [ ] Without `ENGINE_JOB` a Workflow call is `{ decision: "none" }` and writes nothing.

**Verify:** `cd engine && node --test --test-name-pattern='Workflow|Agent call' test/engine_hold.test.js`

```json:metadata
{"files": ["engine/lib/engine/hold.js", "engine/test/engine_hold.test.js"], "verifyCommand": "cd engine && node --test --test-name-pattern='Workflow|Agent call' test/engine_hold.test.js", "acceptanceCriteria": ["Workflow in an engine job: deny with AGENT_DENY and one agent_denied event, detail {rows: [], via: \"Workflow\"}", "Agent deny detail is {rows: [], via: \"Agent\", name, subagent_type}", "bin/hold.js prints the AGENT_DENY deny for Workflow with and without ENGINE_DIR", "without ENGINE_JOB a Workflow call is none and writes nothing"], "modelTier": "mechanical"}
```

**Steps:**

- [ ] **Step 1: Write the failing tests**

In `engine/test/engine_hold.test.js`, in the Agent `BYPASS` loop, change the detail assertion to:

```js
      assert.deepEqual(JSON.parse(e.detail), { rows: [], via: "Agent", name, subagent_type });
```

Then insert this block immediately before `test("other tools in an engine job are unchanged", () => {`:

```js
// ---- no Workflow in an engine job (2026-12-11-engine-jobs-no-agents-gaps)
// Mutation: drop `|| toolName === "Workflow"` from decide's agent branch -> the first two Workflow tests fail.
const workflowCall = (tool_input, cwd) => ({ tool_name: "Workflow", tool_input, cwd, session_id: "sess1" });

test("a Workflow call in an engine job is denied with the agent reason and one agent_denied event via Workflow", () => {
  const w = decideWorld();
  try {
    const before = counts(w.d);
    assert.deepEqual(hold.decide(null, workflowCall({ script: "agent('x')" }, w.wt), w.env, 1000), { decision: "deny", reason: AGENT_REASON });
    assert.deepEqual(counts(w.d), { ...before, events: before.events + 1 }, "one event: no inbox row, no wait, no hold");
    const e = w.d.prepare("SELECT * FROM events ORDER BY seq DESC LIMIT 1").get();
    assert.deepEqual([e.kind, e.job, e.spec, e.ts], ["agent_denied", "J", "S", 1000]);
    assert.deepEqual(JSON.parse(e.detail), { rows: [], via: "Workflow" });
    w.check();
  } finally { w.done(); }
});

test("bin: a Workflow call in an engine job prints the agent deny, also without an engine directory", () => {
  const w = decideWorld();
  try {
    for (const env of [w.env, { ENGINE_JOB: "J" }]) {
      const r = runBin(env, JSON.stringify(workflowCall({}, w.wt)));
      assert.equal(r.status, 0, r.stderr);
      assert.deepEqual(JSON.parse(r.stdout).hookSpecificOutput,
        { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: AGENT_REASON }, JSON.stringify(env));
    }
  } finally { w.done(); }
});

test("outside an engine job a Workflow call is none and writes nothing", () => {
  const w = decideWorld();
  try {
    const before = counts(w.d);
    const { ENGINE_JOB, ...env } = w.env;
    assert.deepEqual(hold.decide(null, workflowCall({}, w.wt), env, 1000), { decision: "none" });
    assert.deepEqual(counts(w.d), before);
  } finally { w.done(); }
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `cd engine && node --test --test-name-pattern='Workflow|Agent call' test/engine_hold.test.js`
Expected: FAIL — the five `BYPASS` Agent tests (detail lacks `via`) and the first two Workflow tests (`decision: "none"` / no stdout); "outside an engine job a Workflow call…" already passes.

- [ ] **Step 3: Implement in `engine/lib/engine/hold.js`**

`noteAgentDenied` takes the event fields from its caller. Change its signature line to:

```js
function noteAgentDenied(handle, fields, env, now) {
```

and its `db.event` call to:

```js
      db.event(d, { spec: job ? job.spec : null, job: env.ENGINE_JOB, kind: "agent_denied", ts: now !== undefined ? now : Date.now() / 1000,
        ...fields });
```

Replace the head of `decide` (its comment line through the closing `}` of the `Agent` branch) with:

```js
// `handle` is an open database or null (then it is opened here, from env: after a rule matched, or for an agent deny).
function decide(handle, hookInput, env, now) {
  if (!env.ENGINE_JOB) return { decision: "none" };
  const toolName = hookInput && hookInput.tool_name;
  const toolInput = (hookInput && hookInput.tool_input) || {};
  if (toolName === "Agent" || toolName === "Workflow") {
    noteAgentDenied(handle, toolName === "Agent"
      ? { via: "Agent", name: toolInput.name ?? null, subagent_type: toolInput.subagent_type ?? null }
      : { via: "Workflow" }, env, now);
    return { decision: "deny", reason: AGENT_DENY };
  }
```

The rest of `decide` is unchanged.

- [ ] **Step 4: Run to verify they pass, then the whole file**

Run: `cd engine && node --test --test-name-pattern='Workflow|Agent call' test/engine_hold.test.js` → all pass.
Run: `cd engine && node --test test/engine_hold.test.js` → `# fail 0`.

- [ ] **Step 5: Commit**

```bash
git add engine/lib/engine/hold.js engine/test/engine_hold.test.js
git commit -m "feat(engine): deny Workflow in an engine job; agent_denied carries via" -- engine/lib/engine/hold.js engine/test/engine_hold.test.js
```

End the message with the attribution trailer your harness specifies.

---

### Task 2: Deny a Bash `claude` start in an engine job

**Goal:** `decide` denies a Bash call in an engine job when any simple command in it starts `claude` (bare, after `VAR=x`, after `env …`, as `…/claude`, or `npx [-y] @anthropic-ai/claude-code`), except `claude --version`, `-v` or `--help` alone, with `AGENT_DENY` and an `agent_denied` event `{via: "bash", command}`.

**Files:**
- Modify: `engine/lib/engine/hold.js` (`bashWords` ~152–186, new `CLAUDE_START`/`CLAUDE_PASS`/`startsClaude` before `decide`, `decide`, `module.exports`)
- Test: `engine/test/engine_hold.test.js` (new block after Task 1's Workflow block)

**Acceptance Criteria:**
- [ ] `hold.startsClaude(c)` is `true` for every command in `CLAUDE_DENIED` and `false` for every command in `CLAUDE_PASSED` (tables in Step 1), and `false` for `undefined`, `null`, `3`, `""`.
- [ ] `decide` on `FOO=1 claude -p 'review this'` in an engine job returns the `AGENT_DENY` deny and writes one event, detail `{rows: [], via: "bash", command}`, and no inbox row.
- [ ] `claude -p x; git push` is the flat agent deny (one event, no inbox row).
- [ ] `engine/bin/hold.js` prints the `AGENT_DENY` deny for `claude -p hi`, with and without `ENGINE_DIR`.
- [ ] Every `CLAUDE_PASSED` command in an engine job is `none` and writes nothing; every `CLAUDE_DENIED` command without `ENGINE_JOB` is `none` and writes nothing.
- [ ] The `rm_recursive_outside` path cases still pass (`bashWords` without the option still drops `-` words).

**Verify:** `cd engine && node --test test/engine_hold.test.js`

```json:metadata
{"files": ["engine/lib/engine/hold.js", "engine/test/engine_hold.test.js"], "verifyCommand": "cd engine && node --test test/engine_hold.test.js", "acceptanceCriteria": ["startsClaude true for every CLAUDE_DENIED command, false for every CLAUDE_PASSED command and for undefined/null/3/empty", "decide on FOO=1 claude -p in a job: AGENT_DENY deny, one agent_denied event with detail {rows: [], via: \"bash\", command}, no inbox row", "claude -p x; git push is the flat agent deny with no inbox row", "bin/hold.js prints the AGENT_DENY deny for claude -p hi with and without ENGINE_DIR", "CLAUDE_PASSED in a job and CLAUDE_DENIED outside a job are none and write nothing", "rm_recursive_outside cases unchanged"], "modelTier": "mechanical"}
```

**Steps:**

- [ ] **Step 1: Write the failing tests**

Insert this block in `engine/test/engine_hold.test.js` right after Task 1's `test("outside an engine job a Workflow call is none and writes nothing", …)` (still before `test("other tools in an engine job are unchanged"`):

```js
// ---- no `claude` in an engine job's Bash (2026-12-11-engine-jobs-no-agents-gaps)
// Mutations (each makes the named cases fail):
//   drop the `(?:[A-Za-z_][A-Za-z0-9_]*=\S*\s+)*` group of CLAUDE_START  -> "FOO=1 claude -p x", "A=1 B=2 claude", the via-bash decide test
//   drop the `if (inQuote(command, end)) continue;` line                 -> 'echo "a; claude -p"' and the passing-forms decide test
//   drop `&& CLAUDE_PASS.has(words[0].text)` from the pass check         -> "claude --resume", "echo hi | claude -p", "/usr/bin/env -u X claude -p"
//   call bashWords without `{ flags: true }`                             -> "claude --version", "claude -v", "claude --help", "claude --help | head -3"
const CLAUDE_DENIED = ["claude", "claude -p hi", "FOO=1 claude -p x", "A=1 B=2 claude", "env -i A=1 claude", "/usr/bin/env -u X claude -p",
  "~/.local/bin/claude -p x", "./claude", "npx -y @anthropic-ai/claude-code -p x", "npx @anthropic-ai/claude-code@latest",
  "cd x && claude -p y", "echo hi | claude -p", "x; claude", "$(claude -p x)", "git status\nclaude", "claude --version && claude -p x",
  "claude --version --print", "claude --resume"];
const CLAUDE_PASSED = ["claude --version", "claude -v", "claude --help", "claude --help | head -3", "cat claude-notes.md",
  "git add claude-notes.md", "grep claude f", "rg -n claude", "which claude", 'echo "a; claude -p"', "claude-code", "./claude.sh -p",
  'git commit -m "run claude"'];

for (const c of CLAUDE_DENIED) test(`startsClaude denies: ${JSON.stringify(c)}`, () => assert.equal(hold.startsClaude(c), true));
for (const c of CLAUDE_PASSED) test(`startsClaude passes: ${JSON.stringify(c)}`, () => assert.equal(hold.startsClaude(c), false));
test("startsClaude: a missing or non-string command passes", () => {
  for (const c of [undefined, null, 3, ""]) assert.equal(hold.startsClaude(c), false, String(c));
});

test("a Bash claude start in an engine job is denied with the agent reason and one agent_denied event via bash", () => {
  const w = decideWorld();
  try {
    const before = counts(w.d);
    const command = "FOO=1 claude -p 'review this'";
    assert.deepEqual(hold.decide(null, w.input(command, "d"), w.env, 1000), { decision: "deny", reason: AGENT_REASON });
    assert.deepEqual(counts(w.d), { ...before, events: before.events + 1 }, "one event: no inbox row, no wait, no hold");
    const e = w.d.prepare("SELECT * FROM events ORDER BY seq DESC LIMIT 1").get();
    assert.deepEqual([e.kind, e.job, e.spec, e.ts], ["agent_denied", "J", "S", 1000]);
    assert.deepEqual(JSON.parse(e.detail), { rows: [], via: "bash", command });
    w.check();
  } finally { w.done(); }
});

test("a Bash claude start that is also a held call is the flat agent deny, with no inbox row", () => {
  const w = decideWorld();
  try {
    const before = counts(w.d);
    assert.deepEqual(hold.decide(null, w.input("claude -p x; git push"), w.env, 1000), { decision: "deny", reason: AGENT_REASON });
    assert.deepEqual(counts(w.d), { ...before, events: before.events + 1 });
  } finally { w.done(); }
});

test("bin: a Bash claude start prints the agent deny, also without an engine directory", () => {
  const w = decideWorld();
  try {
    for (const env of [w.env, { ENGINE_JOB: "J" }]) {
      const r = runBin(env, JSON.stringify(w.input("claude -p hi")));
      assert.equal(r.status, 0, r.stderr);
      assert.deepEqual(JSON.parse(r.stdout).hookSpecificOutput,
        { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: AGENT_REASON }, JSON.stringify(env));
    }
  } finally { w.done(); }
});

test("the passing claude forms in an engine job are none and write nothing", () => {
  const w = decideWorld();
  try {
    const before = counts(w.d);
    for (const c of CLAUDE_PASSED) assert.deepEqual(hold.decide(null, w.input(c), w.env, 1000), { decision: "none" }, c);
    assert.deepEqual(counts(w.d), before);
  } finally { w.done(); }
});

test("outside an engine job every denied claude form is none and writes nothing", () => {
  const w = decideWorld();
  try {
    const before = counts(w.d);
    const { ENGINE_JOB, ...env } = w.env;
    for (const c of CLAUDE_DENIED) assert.deepEqual(hold.decide(null, w.input(c), env, 1000), { decision: "none" }, c);
    assert.deepEqual(counts(w.d), before);
  } finally { w.done(); }
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `cd engine && node --test test/engine_hold.test.js`
Expected: FAIL — every `startsClaude …` test with `hold.startsClaude is not a function`, and the three engine-job deny tests (`decision: "none"`). The two "… none and write nothing" tests already pass.

- [ ] **Step 3: Implement in `engine/lib/engine/hold.js`**

`bashWords` gains an option that keeps `-` words. Signature:

```js
function bashWords(command, m, assigns = new Map(), { flags = false } = {}) {
```

and its return line:

```js
  return words.filter((w) => flags || !w.raw.startsWith("-")).map((w) => {
```

Add, right before `decide`'s comment line:

```js
// A Bash command that starts `claude` (spec 2026-12-11-engine-jobs-no-agents-gaps): at the start of a simple command
// (after `;`, `&`, `|`, `(`, `$(`, a backtick or a newline), after `VAR=x` assignments, after `env` with its options and
// assignments, as a path ending `/claude`, or as `npx [-y|--yes] @anthropic-ai/claude-code[@version]`.
const CLAUDE_START = new RegExp("(?:^|[;&|(\\n`]|\\$\\()\\s*(?:[A-Za-z_][A-Za-z0-9_]*=\\S*\\s+)*"
  + "(?:(?:\\S*/)?env(?:\\s+(?:-[A-Za-z]*[uCS]\\s+\\S+|--?[A-Za-z-]+(?:=\\S*)?|[A-Za-z_][A-Za-z0-9_]*=\\S*))*\\s+)?"
  + "(?:(?:\\S*/)?claude|npx(?:\\s+(?:-y|--yes))*\\s+@anthropic-ai/claude-code(?:@\\S+)?)(?=\\s|$|[;&|)])", "g");
const CLAUDE_PASS = new Set(["--version", "-v", "--help"]);

// Does the Bash command start `claude`? Every start is judged; one that is `claude --version`, `-v` or `--help` alone
// passes. A start inside a quote is not one (`sh -c "claude …"` is out of scope: not a sandbox).
function startsClaude(command) {
  if (typeof command !== "string") return false;
  for (const m of command.matchAll(CLAUDE_START)) {
    const end = m.index + m[0].length;
    if (inQuote(command, end)) continue;
    const words = bashWords(command, m, leadingAssignments(command, end), { flags: true });
    if (words.length === 1 && !words[0].unsafe && CLAUDE_PASS.has(words[0].text)) continue;
    return true;
  }
  return false;
}
```

In `decide`, right after the `Agent`/`Workflow` branch from Task 1, add:

```js
  if (toolName === "Bash" && startsClaude(toolInput.command)) {
    noteAgentDenied(handle, { via: "bash", command: toolInput.command }, env, now);
    return { decision: "deny", reason: AGENT_DENY };
  }
```

Add `startsClaude` to `module.exports`, before `AGENT_DENY`.

- [ ] **Step 4: Run to verify they pass**

Run: `cd engine && node --test test/engine_hold.test.js` → `# fail 0`.

- [ ] **Step 5: RED-check the guards (report each result)**

Make each mutation, run `cd engine && node --test test/engine_hold.test.js 2>&1 | grep '^not ok'`, note the failing tests, restore the line:
- drop `(?:[A-Za-z_][A-Za-z0-9_]*=\\S*\\s+)*` from `CLAUDE_START` → `"FOO=1 claude -p x"`, `"A=1 B=2 claude"` and the via-bash decide test fail;
- delete `if (inQuote(command, end)) continue;` → `'echo "a; claude -p"'` and the passing-forms decide test fail;
- change the pass check to `words.length === 1 && !words[0].unsafe` → `"claude --resume"`, `"echo hi | claude -p"`, `"/usr/bin/env -u X claude -p"` fail;
- call `bashWords` without `{ flags: true }` → `"claude --version"`, `"claude -v"`, `"claude --help"`, `"claude --help | head -3"` fail.

- [ ] **Step 6: Commit**

```bash
git add engine/lib/engine/hold.js engine/test/engine_hold.test.js
git commit -m "feat(engine): deny a Bash claude start in an engine job" -- engine/lib/engine/hold.js engine/test/engine_hold.test.js
```

End the message with the attribution trailer your harness specifies.

---

### Task 3: worker.md says no Agent, Workflow or `claude` inside a job

**Goal:** `claude/worker.md` carries one rule line for engine jobs naming the three denied ways to start an agent.

**Files:**
- Modify: `claude/worker.md:3` (insert a paragraph after line 3)

**Acceptance Criteria:**
- [ ] `claude/worker.md` contains exactly once the line given in Step 1, as its own paragraph after the `A line from the engine outranks every workflow rule…` paragraph.
- [ ] `zsh tools/tests/test_plugin.zsh` still passes (it reads worker.md's skill names).

**Verify:** `test "$(grep -c 'you start no agents: no .Agent. or .Workflow. call and no .claude. command in Bash' claude/worker.md)" = 1 && zsh tools/tests/test_plugin.zsh`

```json:metadata
{"files": ["claude/worker.md"], "verifyCommand": "test \"$(grep -c 'you start no agents: no .Agent. or .Workflow. call and no .claude. command in Bash' claude/worker.md)\" = 1 && zsh tools/tests/test_plugin.zsh", "acceptanceCriteria": ["worker.md holds the engine-job no-agents line exactly once, as its own paragraph after line 3", "tools/tests/test_plugin.zsh passes"], "modelTier": "mechanical"}
```

**Steps:**

- [ ] **Step 1: Insert the paragraph**

After line 3 of `claude/worker.md` (`A line from the engine outranks every workflow rule. Run engine commands one per call, with nothing chained.`), insert a blank line and then:

```
Inside an engine job (`ENGINE_JOB` set) you start no agents: no `Agent` or `Workflow` call and no `claude` command in Bash (`claude --version`, `-v` or `--help` alone excepted). The engine's hold hook denies them; the engine reviews the job's work after it.
```

- [ ] **Step 2: Verify**

Run the Verify command → exit 0 (`test_plugin.zsh` prints its own pass summary).

- [ ] **Step 3: Commit**

```bash
git add claude/worker.md
git commit -m "docs(worker): engine jobs start no Agent, Workflow or claude" -- claude/worker.md
```

End the message with the attribution trailer your harness specifies.

---

### Task 4: Suite and real-state check

**Goal:** The branch is green on the hold and queue-report tests and the fast tier, and the real hook path denies the new forms.

**Files:**
- none created; reads `claude/plugin/hooks/hooks.json`, `engine/bin/hold.js`

**Acceptance Criteria:**
- [ ] `node --test test/engine_hold.test.js test/engine_queue_report.test.js` in `engine/` ends `# fail 0`.
- [ ] `zsh tools/tests/all.zsh --tier fast` prints its pass verdict line, exit 0 (run through `tmux-ctl run -C <worktree> tests "…; echo rc=\$?"`, read `rc=0`).
- [ ] Real state, read-only: the live plugin registration routes every tool to the hold hook — `claude/plugin/hooks/hooks.json` in the main checkout (`/Users/francisco.ruiz/agent-board`) has the `engine-hold.sh` entry under a `PreToolUse` matcher `"*"`, so `Workflow` reaches it.
- [ ] Real binary: with `ENGINE_JOB=x` and no `ENGINE_DIR`, `node engine/bin/hold.js` prints `"permissionDecision":"deny"` for stdin `{"tool_name":"Workflow","tool_input":{}}` and for `{"tool_name":"Bash","tool_input":{"command":"~/.local/bin/claude -p hi"}}`, and prints nothing for `{"tool_name":"Bash","tool_input":{"command":"claude --version"}}`.

**Verify:** `cd engine && node --test test/engine_hold.test.js test/engine_queue_report.test.js && cd .. && zsh tools/tests/all.zsh --tier fast`

```json:metadata
{"files": [], "verifyCommand": "cd engine && node --test test/engine_hold.test.js test/engine_queue_report.test.js && cd .. && zsh tools/tests/all.zsh --tier fast", "acceptanceCriteria": ["engine_hold and engine_queue_report tests: fail 0", "all.zsh --tier fast exits 0", "live main checkout hooks.json routes PreToolUse matcher * to engine-hold.sh", "bin/hold.js with ENGINE_JOB and no ENGINE_DIR denies Workflow and ~/.local/bin/claude -p hi, prints nothing for claude --version"], "modelTier": "mechanical"}
```

**Steps:**

- [ ] **Step 1: Tests**

Run the Verify command through `tmux-ctl run -t 600 -C <worktree> tests "<Verify>; echo rc=\$?"`; expected `rc=0`.

- [ ] **Step 2: Real state (read-only)**

```bash
grep -n -B3 'engine-hold.sh' /Users/francisco.ruiz/agent-board/claude/plugin/hooks/hooks.json
```
Expected: a `"matcher": "*"` line within the three lines above the `engine-hold.sh` command.

```bash
print -r -- '{"tool_name":"Workflow","tool_input":{}}' | env -u ENGINE_DIR ENGINE_JOB=x node engine/bin/hold.js
print -r -- '{"tool_name":"Bash","tool_input":{"command":"~/.local/bin/claude -p hi"}}' | env -u ENGINE_DIR ENGINE_JOB=x node engine/bin/hold.js
print -r -- '{"tool_name":"Bash","tool_input":{"command":"claude --version"}}' | env -u ENGINE_DIR ENGINE_JOB=x node engine/bin/hold.js; echo "rc=$? (no output above)"
```
Expected: the first two print `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"engine jobs start no agents: …"}}`; the third prints nothing, then `rc=0`.

No commit: this task changes no file.
