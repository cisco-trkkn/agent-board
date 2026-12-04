# Engine git safety and enqueue follow-ups Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The engine never aborts or resets a git operation in the main checkout that it cannot prove is its own, every foreign state parks the spec with a question that names it, `engine enqueue` refuses a spec from another repo and stores specs repo-relative, and the drop follow-ups of 2026-11-30 are closed.

**Architecture:**
- `engine/lib/engine/integrate.js` gets one set of git-state helpers that the merge, the revert and the pull all use:
  - `underWay`: which head files exist;
  - `ownOperation`: the ownership proof;
  - `leftState`: what is left in the checkout;
  - `checkoutRefusal`: why the checkout may not be touched.
- The revert returns a park instead of throwing, and `core.js` turns that park into a real wait (`approve|fail`).
- `engine drop` gains finalize, the revert of a red post-merge, a refusal event and a non-blocking message.
- The project repo is a `settings` row written with an event, so `engine rebuild` replays it.

**Tech Stack:** Node ≥ 22.13 (`engine/`, `node --test`), the engine's SQLite event store, git 2.54.

**Spec:** docs/superpowers/specs/2026-12-04-engine-git-safety-design.md

```json:manifest
{"spec": "docs/superpowers/specs/2026-12-04-engine-git-safety-design.md", "base": "f5574e1c3b7998ede9abbf83aadfdde78ba854b2",
 "depends_on": [],
 "writes": [
  {"path": "engine/lib/engine/integrate.js", "mode": "modify"},
  {"path": "engine/lib/engine/policy.js", "mode": "modify"},
  {"path": "engine/lib/engine/core.js", "mode": "modify"},
  {"path": "engine/lib/engine/cli.js", "mode": "modify"},
  {"path": "engine/lib/engine/db.js", "mode": "modify"},
  {"path": "engine/lib/engine/repo.js", "mode": "create"},
  {"path": "engine/lib/engine/feed.js", "mode": "modify"},
  {"path": "engine/lib/engine/queue.js", "mode": "modify"},
  {"path": "engine/lib/desk/actions.js", "mode": "modify"},
  {"path": "claude/orchestrator.md", "mode": "modify"},
  {"path": "engine/test/engine_integrate.test.js", "mode": "modify"},
  {"path": "engine/test/engine_pr_watch.test.js", "mode": "modify"},
  {"path": "engine/test/engine_revert_park.test.js", "mode": "create"},
  {"path": "engine/test/engine_drop.test.js", "mode": "modify"},
  {"path": "engine/test/engine_cli.test.js", "mode": "modify"},
  {"path": "engine/test/engine_feed.test.js", "mode": "create"},
  {"path": "engine/test/desk_core.test.js", "mode": "modify"}
 ],
 "reads": ["engine/lib/engine/steps.js", "engine/lib/engine/locks.js", "engine/lib/engine/inbox.js", "engine/lib/engine/rebuild.js",
  "engine/lib/engine/evidence.js", "engine/lib/registry/git.js", "engine/test/engine_helpers.js", "engine/test/engine_ask.test.js",
  "engine/test/engine_core.test.js", "engine/test/engine_rebuild.test.js", "engine/test/engine_db.test.js", "bin/tmux-ctl"],
 "produces": ["engine repo", "drop_refused event", "repo_recorded event", "revert park (approve|fail)"], "consumes": [],
 "tests": ["engine/test/engine_integrate.test.js", "engine/test/engine_pr_watch.test.js", "engine/test/engine_revert_park.test.js",
  "engine/test/engine_drop.test.js", "engine/test/engine_cli.test.js", "engine/test/engine_feed.test.js", "engine/test/desk_core.test.js"]}
```

## Global Constraints

- **Abort rule (spec goal 1).** The engine runs `git merge --abort` or `git revert --abort` in the main checkout only after `ownOperation` (Task 1) returns true for that operation, or, for the revert, right after a `git revert` the engine started on a clean checkout. There are no other `--abort` calls in the main checkout. No new code runs `git reset`, `checkout -- .`, `stash` or `clean` in the main checkout (spec anti-goal).
- **Ownership proof** (spec Decisions). An operation is the engine's own only when all of these hold:
  - the head file (`MERGE_HEAD`) names the SHA the engine merged;
  - `ORIG_HEAD` and `HEAD` equal the `HEAD` the engine recorded before it started;
  - no other head file (`CHERRY_PICK_HEAD`, `REVERT_HEAD`) exists;
  - every staged path is in `git diff --name-only <pre> <sha>`.

  The pull uses the same proof, with the SHA of `FETCH_HEAD` read right after its own fetch.
- **Merge step facts.** The `merge` step row's facts are `{branch, target, pre, sha}`: `pre` is `git rev-parse HEAD` and `sha` is `git rev-parse --verify <branch>^{commit}`, both read before `git merge`. The engine merges `sha`, not the branch name.
- **What a park question names.** Each park question names the state the engine found:
  - head files, written `<HEAD_FILE> <sha first 12>`, joined by `, `, then ` in progress`;
  - staged paths, written `staged: a, b`;
  - unstaged or untracked paths, written `dirty: c`, leaving out `.claude/` and `docs/superpowers/metrics/` as `liveCheckoutBusy` does.

  Several parts are joined by `; `. The exact strings are in the tasks.
- **Revert park:** `{outcome: "parked", question, recommendation: SITE_RECS.revert_blocked, options: "approve|fail", merge}`. While parked, the spec holds no lock. `approve` retries the revert on a later tick. `fail` ends the spec `failed — the revert of <sha12> was refused; the red merge is still on main`.
- **Pull:** it never parks. The spec stays merged, and anything the pull left is named in the outcome after `; local main not pulled: `.
- **Stored repo:** the realpath of `git rev-parse --path-format=absolute --git-common-dir`. It is stored in table `settings(key TEXT PRIMARY KEY, value TEXT, updated_at REAL)` under key `repo`, and written only with a `repo_recorded` event whose `rows` carry the settings row, so `engine rebuild` replays it. It is shown as its parent folder when its basename is `.git`.
- **Isolation:** every test uses `engine/test/engine_helpers.js` (`tmpEnv`, `gitRepo`), with scratch `TC_ENGINE_DIR` and `TC_STATE`. Every verify command runs under `env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS -u AGENT_BOARD_LEAD`. Git is real in every test: temp repos, never a mocked git.
- **Running tests:** CI runs no engine node tests, so verify locally. `engine_cli.test.js` (70-150 s) and the whole engine suite (about 4 min) exceed the 120 s Bash limit: run them with `tmux-ctl run -t 900 tests "<command>"`, or as a background Bash call with a log.
- **Commits:** `feat(engine): …`, `fix(engine): …` or `docs(orchestrator): …`, path-scoped (`git commit -- <paths>`), ending with the attribution trailer your harness specifies.

**User decisions (already made):**
- No retry-and-wait on a foreign git state: park at once (user, spec Non-goals).
- Dropping a spec parked after its merge went red reverts that merge, through the revert's checks; if they park, the drop waits on that park (user, 2026-12-04, spec goal 9).
- The design is approved (user, 2026-12-04).

**Assumptions made while planning (no answer needed before running):**
- A1: The pull records its proof in memory, not in a step row: no pull state outlives one `pullTarget` call. After a restart, a pull left mid-merge is reported as `MERGE_HEAD … in progress` and is never aborted.
- A2: The pull is split into `git fetch origin <target>` followed by `git merge --no-edit FETCH_HEAD`. A probe with git 2.54 showed why: killing `git pull` on its timeout does not kill its `git merge` child, which ran on and committed the merge after the kill. `git merge FETCH_HEAD` writes the same "Merge branch 'main' of <url>" message as the pull.
- A3: The revert's staged-tree check (spec goal 4) is `git merge-tree --write-tree --merge-base=<merge> HEAD <merge>^1` compared with `git write-tree`. Probe: for a clean resume they were equal (`6a3115…` both); staging one more file changed `write-tree`.
- A4: `engine repo <path>` is refused while any spec is in a state other than `done` and `awaiting_you`.
- A5: A drop that the engine refuses at the drain writes a `drop_refused` event. `engine status` shows the newest refusal for a spec that is not done and has no drop still waiting in the inbox.

## Review Focus

1. A user merge, cherry-pick or revert that is already under way when the engine merges, reverts or pulls. The user's state must survive byte for byte, and the park question or outcome must name the head file. Tests in Tasks 1, 2 and 3.
2. An engine killed in the middle of its own merge or revert, with and without extra staging by the user. With nothing extra staged, the engine aborts and merges again (merge) or commits (revert). With extra staging, it parks and aborts nothing. Tests in Tasks 1 and 2.
3. A pull killed by its timeout mid-merge. The outcome says `timed out` and what was left behind, and the spec still ends merged. Test in Task 3.
4. A revert park answered `fail`. The spec ends failed, the red merge stays on main, finalize runs once, and no lock row is left. Test in Task 4.
5. An enqueue of a spec from a second repo under the same project, and from a linked worktree of the right repo. The first is refused with the exact line; the second is accepted. Test in Task 6.

---

### Task 1: Merge: pinned SHA, ownership proof, foreign heads

**Goal:** `doMerge` refuses to start on any operation under way, merges the SHA it recorded, aborts a failed merge only when `ownOperation` proves it is its own, and a restarted engine aborts its own half-done merge before merging again.

**Files:**
- Modify: `engine/lib/engine/integrate.js` (new helpers after `liveCheckoutBusy`, `doMerge` at :255)
- Test: `engine/test/engine_integrate.test.js` (one updated test at :108, a new section at the end)

**Acceptance Criteria:**
- [ ] With `MERGE_HEAD`, `CHERRY_PICK_HEAD` or `REVERT_HEAD` present, the spec parks with `live checkout is mid-change: <HEAD_FILE> <sha12> in progress`, writes no step row, and leaves that head file and `git status --porcelain` byte-identical.
- [ ] A dirty checkout parks with `live checkout is mid-change: dirty: scratch.txt`.
- [ ] A merge refused because the user started one after the checks (seam `ctx.beforeMerge`) leaves the user's `MERGE_HEAD` in place and parks with `merge failed: merge refused, left as found: MERGE_HEAD <sha12>: fatal: You have not concluded your merge (MERGE_HEAD exists).`
- [ ] The engine's own conflicted merge is aborted: no `MERGE_HEAD` and a clean status. The `step_intent` event's facts hold `pre` and `sha`.
- [ ] A merge step at `intent` with `MERGE_HEAD` = its `sha`, `ORIG_HEAD` = `HEAD` = its `pre` and nothing else staged is aborted and merged again: outcome `merged`, merge commit parents `[pre, sha]`.
- [ ] The same with one extra staged path, or with facts lacking `pre`, parks naming `MERGE_HEAD` and aborts nothing.

**Verify:** `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS -u AGENT_BOARD_LEAD node --test test/engine_integrate.test.js test/engine_ask.test.js test/improve_merge.test.js; echo rc=$?` → `# fail 0`, `rc=0`

**Steps:**

- [ ] **Step 1: Write the failing tests** at the end of `engine/test/engine_integrate.test.js`, in a section `// ---- engine git safety: the merge ----`. Reuse `setup()`, `steps`, `fs`, `path`, and the `inProgress`, `status` and `userState` helpers already in the file. Helpers to add:

```js
const sha12 = (s) => s.slice(0, 12);
// The user's own operation under way in the main checkout, as git leaves it. -> the sha its head file names.
function userOp(s, kind) {
  const commit = (file, text, msg) => { fs.writeFileSync(path.join(s.g.dir, file), text); s.g.git("add", file); s.g.git("commit", "-q", "-m", msg); return s.g.git("rev-parse", "HEAD").trim(); };
  if (kind === "MERGE_HEAD") { // an empty side commit merged --no-commit: a clean status, a merge under way
    s.g.git("branch", "side"); s.g.git("checkout", "-q", "side");
    s.g.git("commit", "-q", "--allow-empty", "-m", "side"); const side = s.g.git("rev-parse", "HEAD").trim();
    s.g.git("checkout", "-q", "main"); s.g.git("merge", "-q", "--no-ff", "--no-commit", "side");
    return side;
  }
  commit("other.txt", "base\n", "base");
  if (kind === "CHERRY_PICK_HEAD") {
    s.g.git("checkout", "-q", "-b", "side"); const side = commit("other.txt", "side\n", "side");
    s.g.git("checkout", "-q", "main"); commit("other.txt", "main\n", "main");
    assert.throws(() => s.g.git("cherry-pick", "side"), /Command failed/);
    return side;
  }
  const first = commit("other.txt", "one\n", "one"); // REVERT_HEAD: a revert that conflicts with a later change
  commit("other.txt", "two\n", "two");
  assert.throws(() => s.g.git("revert", "--no-edit", first), /Command failed/);
  return first;
}
// the facts a step's newest intent row stored (the row's `result` is JSON text)
const intentFacts = (s, key) => JSON.parse(JSON.parse(s.db.prepare("SELECT detail FROM events WHERE kind='step_intent' AND json_extract(detail, '$.key')=? ORDER BY seq DESC LIMIT 1").get(key).detail).rows[0].row.result);
```

Tests and their assertions:

```js
// Mutation: drop the underWay check before the merge → the engine's merge runs; for MERGE_HEAD the old abort ends the user's merge.
for (const kind of ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD"]) {
  test(`a ${kind} under way before the merge: parked naming it, nothing written, the user's state byte for byte`, async () => {
    const s = setup();
    const theirs = userOp(s, kind);
    const before = userState(s);
    const r = await integrate.run(s.ctx, s.spec);
    assert.deepEqual(r, { outcome: "parked", question: `live checkout is mid-change: ${kind} ${sha12(theirs)} in progress`, recommendation: policy.SITE_RECS.live_checkout });
    assert.deepEqual(userState(s), before);
    assert.deepEqual(s.keys(), []);
  });
}

// Mutation: `git merge --abort` after every failed merge (the code before this task) → the user's MERGE_HEAD is gone.
test("a merge the user starts after the checks: the engine's merge is refused and the user's merge is left alone", async () => {
  const s = setup();
  let side = null;
  s.ctx.beforeMerge = () => { side = userOp(s, "MERGE_HEAD"); };
  const r = await integrate.run(s.ctx, s.spec);
  assert.equal(r.outcome, "parked");
  assert.equal(r.question, `merge failed: merge refused, left as found: MERGE_HEAD ${sha12(side)}: fatal: You have not concluded your merge (MERGE_HEAD exists).`);
  assert.equal(s.g.git("rev-parse", "MERGE_HEAD").trim(), side);
});

// Mutation: ownOperation always false → MERGE_HEAD and an unmerged feature.txt are left.
test("the engine's own conflicted merge is aborted, and its intent facts hold pre and sha", async () => {
  const s = setup();
  fs.writeFileSync(path.join(s.g.dir, "feature.txt"), "main's\n");
  s.g.git("add", "feature.txt"); s.g.git("commit", "-q", "-m", "main's feature");
  const pre = s.g.git("rev-parse", "HEAD").trim();
  const r = await integrate.run(s.ctx, s.spec);
  assert.equal(r.outcome, "parked");
  assert.match(r.question, /^merge failed: merge conflict: /);
  assert.deepEqual(inProgress(s), []);
  assert.equal(status(s), "");
  assert.deepEqual(intentFacts(s, `merge:feat-a@${s.base}`), { branch: "feat-a", target: "main", pre, sha: s.g.git("rev-parse", "feat-a").trim() });
});

// Mutation: no own-merge abort on restart → parked `live checkout is mid-change: MERGE_HEAD … in progress`.
test("killed during its own merge: the restarted engine aborts it under the proof and merges again", async () => {
  const s = setup();
  const key = `merge:feat-a@${s.base}`;
  const pre = s.g.git("rev-parse", "HEAD").trim();
  const sha = s.g.git("rev-parse", "feat-a").trim();
  steps.begin(s.db, { key, spec: "s1", kind: "merge", facts: { branch: "feat-a", target: "main", pre, sha } }, { now: 1 });
  s.g.git("merge", "-q", "--no-ff", "--no-commit", sha);
  assert.equal((await integrate.run(s.ctx, s.spec)).outcome, "merged");
  assert.deepEqual(s.g.git("log", "-1", "--merges", "--format=%P", "main").trim().split(" "), [pre, sha]);
});

// Mutation: no staged-path check in ownOperation → the merge is aborted and redone, outcome merged.
// Mutation: a row whose facts lack pre taken as own → merged.
for (const [how, arrange] of [
  ["one more path staged by the user", (s) => { fs.writeFileSync(path.join(s.g.dir, "mine.txt"), "m\n"); s.g.git("add", "mine.txt"); return { pre: true }; }],
  ["an intent row with no recorded pre", () => ({ pre: false })],
]) {
  test(`killed during its own merge, ${how}: parked naming MERGE_HEAD, nothing aborted`, async () => {
    const s = setup();
    const key = `merge:feat-a@${s.base}`;
    const pre = s.g.git("rev-parse", "HEAD").trim();
    const sha = s.g.git("rev-parse", "feat-a").trim();
    s.g.git("merge", "-q", "--no-ff", "--no-commit", sha);
    const o = arrange(s);
    steps.begin(s.db, { key, spec: "s1", kind: "merge", facts: { branch: "feat-a", target: "main", sha, ...(o.pre ? { pre } : {}) } }, { now: 1 });
    const before = userState(s);
    const r = await integrate.run(s.ctx, s.spec);
    assert.equal(r.question, `live checkout is mid-change: MERGE_HEAD ${sha12(sha)} in progress`);
    assert.deepEqual(userState(s), before);
  });
}
```

`policy` is `require("../lib/engine/policy")`; the file already loads it in its red-merge section. If that `require` sits below the new section, move it to the top. Update the test at :108: its `question` becomes `"live checkout is mid-change: dirty: scratch.txt"`.

- [ ] **Step 2: Run them and see them fail.** Run the Verify command. Expected: the new tests fail, because the question has no head file, the conflicted merge's facts have no `pre`/`sha`, and the restart test parks. Then run each named mutation once against your implementation (Step 4) and confirm that its test fails.

- [ ] **Step 3: Implement the helpers** after `liveCheckoutBusy` in `integrate.js`. Export none of them except as listed in Step 5.

```js
// ---- git state of the main checkout (engine git safety) --------------------------------------------------------

const OP_HEADS = ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD"];
const ignoredPath = (p) => p.startsWith(".claude/") || p.startsWith("docs/superpowers/metrics/");
const sha12 = (s) => String(s).slice(0, 12);
// The sha `name` (a head file or ref) resolves to in the main checkout, or null.
function headOf(ctx, name) {
  const r = git(ctx, ctx.repo, ["rev-parse", "-q", "--verify", `${name}^{commit}`]);
  return r.status === 0 ? r.stdout.trim() : null;
}
// The operations under way: [{head, sha}] for each head file present.
const underWay = (ctx) => OP_HEADS.map((head) => ({ head, sha: headOf(ctx, head) })).filter((o) => o.sha);
const named = (ops) => ops.map((o) => `${o.head} ${sha12(o.sha)}`).join(", ");
// Staged paths, unmerged ones included; null when git cannot say.
function stagedPaths(ctx) {
  const r = git(ctx, ctx.repo, ["diff", "--cached", "--name-only", "-z"]);
  return r.status === 0 ? [...new Set(r.stdout.split("\0").filter(Boolean))] : null;
}
// Unstaged and untracked paths (porcelain Y column not blank), the engine's own folders left out.
function dirtyPaths(ctx) {
  const r = git(ctx, ctx.repo, ["status", "--porcelain"]);
  if (r.status !== 0) return [];
  return r.stdout.split("\n").filter((l) => l.length > 3 && l[1] !== " ").map((l) => l.slice(3).replace(/^"|"$/g, "")).filter((p) => !ignoredPath(p));
}
// What the main checkout holds besides HEAD: "MERGE_HEAD <sha12>; staged: a, b; dirty: c", or "nothing".
function leftState(ctx) {
  const ops = underWay(ctx);
  const staged = stagedPaths(ctx) || [];
  const dirty = dirtyPaths(ctx);
  const parts = [ops.length ? named(ops) : null, staged.length ? `staged: ${staged.join(", ")}` : null, dirty.length ? `dirty: ${dirty.join(", ")}` : null];
  return parts.filter(Boolean).join("; ") || "nothing";
}
// Goal 1's proof that the operation under way is the engine's own: `head` names `sha`, ORIG_HEAD and HEAD are `pre`, no
// other head file exists, and nothing is staged outside `git diff --name-only pre sha`.
function ownOperation(ctx, { head, sha, pre }) {
  if (!sha || !pre || headOf(ctx, head) !== sha || headOf(ctx, "ORIG_HEAD") !== pre || headOf(ctx, "HEAD") !== pre) return false;
  if (underWay(ctx).some((o) => o.head !== head)) return false;
  const changed = git(ctx, ctx.repo, ["diff", "--name-only", "-z", pre, sha]);
  const staged = stagedPaths(ctx);
  if (changed.status !== 0 || staged === null) return false;
  const mine = new Set(changed.stdout.split("\0").filter(Boolean));
  return staged.every((p) => mine.has(p));
}
// Why the engine may not start an operation in the main checkout, or null: one under way, a dirty or busy checkout.
function checkoutRefusal(ctx) {
  const ops = underWay(ctx);
  if (ops.length) return `${named(ops)} in progress`;
  const busy = liveCheckoutBusy(ctx);
  if (busy === "dirty") return leftState(ctx);
  if (busy === "busy") return "a git process is running in it";
  return busy;
}
```

- [ ] **Step 4: Rewrite `doMerge(ctx, spec)`** with the same signature and return shapes. In order:
  1. Read the row with `steps.getRow(ctx.db, key)`.
  2. If the row is not `done`:
     - If it is at `intent` and `ownOperation(ctx, {head: "MERGE_HEAD", sha: row.result.sha, pre: row.result.pre})` holds, run `git merge --abort`.
     - Then `const why = checkoutRefusal(ctx)`. If it is set, return `parked(\`live checkout is mid-change: ${why}\`, SITE_RECS.live_checkout)`.
     - Then the branch check, unchanged.
     - Then `pre = must(git rev-parse HEAD)` and `sha = must(git rev-parse --verify ${spec.branch}^{commit})`.
  3. Call `run(...)` with facts `{branch, target, pre, sha}` (`{branch, target}` when the row is done; `run` reuses it). Inside the act:
     - Call `ctx.beforeMerge` when it is a function. It is a test seam, so add a comment saying so.
     - Run `git merge --no-ff -m <same message> <sha>`.
     - On a non-zero status:
       - If `ownOperation(ctx, {head: "MERGE_HEAD", sha, pre})` holds, run `git merge --abort` and throw `merge conflict: <first line>` (as today).
       - Otherwise throw `merge refused, left as found: ${leftState(ctx)}: ${first line}`.

       The first line is `(m.stdout || m.stderr).trim().split("\n")[0]`, as today. For the refusal, git prints its `fatal:` line on stderr and stdout is empty, so the line is the fatal one.
  4. The catch stays `parked(\`merge failed: ${e.message}\`)`.

- [ ] **Step 5: Export** `underWay`, `leftState`, `ownOperation` and `checkoutRefusal` in `module.exports`. Later tasks use them.

- [ ] **Step 6: Run the Verify command.** Expected: `# fail 0`, `rc=0`.

- [ ] **Step 7: Commit** `engine/lib/engine/integrate.js` and `engine/test/engine_integrate.test.js` as `fix(engine): the merge aborts only its own proven merge and parks on any operation under way`.

```json:metadata
{"files": ["engine/lib/engine/integrate.js", "engine/test/engine_integrate.test.js"], "verifyCommand": "cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS -u AGENT_BOARD_LEAD node --test test/engine_integrate.test.js test/engine_ask.test.js test/improve_merge.test.js; echo rc=$?", "acceptanceCriteria": ["MERGE_HEAD/CHERRY_PICK_HEAD/REVERT_HEAD under way: parked naming it, no step row, user state byte-identical", "dirty checkout: question `live checkout is mid-change: dirty: scratch.txt`", "merge refused by a user merge started after the checks: user MERGE_HEAD kept, exact question", "own conflicted merge aborted; step_intent facts hold pre and sha", "restart with own merge at intent: aborted and merged again, parents [pre, sha]", "restart with extra staged path or facts lacking pre: parked naming MERGE_HEAD, nothing aborted"], "modelTier": "standard"}
```

### Task 2: Revert: checks before starting, staged-tree resume, park instead of throw

**Goal:** `integrate.revert` starts nothing on a checkout that is not the engine's to change. It finishes its own half-done revert only when the staged tree is exactly the revert's. It returns the revert park (Global Constraints) for every refusal or failure instead of throwing.

**Files:**
- Modify: `engine/lib/engine/integrate.js` (`revertMerge`, `revert`, :665-708)
- Modify: `engine/lib/engine/policy.js` (`SITE_RECS.revert_blocked`)
- Test: `engine/test/engine_integrate.test.js` (the revert tests at :1025-1170 and new ones)

**Acceptance Criteria:**
- [ ] `SITE_RECS.revert_blocked` is `{option: "approve", why: "approve tries the revert again once the main checkout is clean; fail leaves the red merge on main", confidence: "low"}`.
- [ ] Every non-reverted, non-waiting result has the shape `{outcome: "parked", question: "revert of s1's merge <sha12> not done: <why>", recommendation: SITE_RECS.revert_blocked, options: "approve|fail", merge}`, and `revert` never throws for a git failure.
- [ ] A user `MERGE_HEAD`, a user `CHERRY_PICK_HEAD`, or a `REVERT_HEAD` the engine does not own: the why is `the main checkout is mid-change: <HEAD_FILE> <sha12> in progress`, and the user's state stays byte-identical (`userState`).
- [ ] Staged changes give `the main checkout is mid-change: staged: other.txt` and the change stays staged. A checkout on `other` gives `the main checkout is on other, not main`.
- [ ] The engine's own half-done revert (row at intent, `REVERT_HEAD` = merge) is committed when `git write-tree` equals the merge-tree result. With one extra staged file it parks with `a revert of <sha12> is under way with changes it did not make: …`, and `REVERT_HEAD` and the extra file stay.
- [ ] A conflicting revert is aborted (no head file, clean status), its row is `failed`, and the main lock is released.

**Verify:** `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS -u AGENT_BOARD_LEAD node --test test/engine_integrate.test.js; echo rc=$?` → `# fail 0`, `rc=0`

**Steps:**

- [ ] **Step 1: Update the existing revert tests to the park.** Replace each `assert.throws(() => integrate.revert(...), re)` with `const r = integrate.revert(s.ctx, s.spec);`, then `assert.equal(r.outcome, "parked"); assert.equal(r.options, "approve|fail"); assert.deepEqual(r.recommendation, policy.SITE_RECS.revert_blocked);` and a `match` on `r.question`:
  - conflicting revert (:1040): `/^revert of s1's merge [0-9a-f]{12} not done: git revert failed: /`;
  - commit refused (:1051): `/not done: git commit failed: refused/`;
  - staged change (:1065): `/not done: the main checkout is mid-change: staged: other\.txt$/`;
  - another revert in progress (:1077): `/not done: the main checkout is mid-change: REVERT_HEAD [0-9a-f]{12} in progress$/`;
  - the user's own revert of the red merge (the `for` loop): the same REVERT_HEAD pattern, kept for both tries;
  - the cherry-pick (:1155): `/not done: the main checkout is mid-change: CHERRY_PICK_HEAD [0-9a-f]{12} in progress$/`.

  Keep every byte-for-byte and lock assertion as it is.

- [ ] **Step 2: Add the new tests** in the same section:

```js
// Mutation: no branch check before the revert → the revert commit lands on `other`.
test("a revert while the main checkout is on another branch parks and starts nothing", async () => {
  const s = redSetup();
  assert.equal((await integrate.run(s.ctx, s.spec)).outcome, "tests_red");
  s.g.git("checkout", "-q", "-b", "other");
  const before = userState(s);
  const r = integrate.revert(s.ctx, s.spec);
  assert.match(r.question, /not done: the main checkout is on other, not main$/);
  assert.deepEqual(userState(s), before);
  assert.deepEqual(lockRows(s.db), []);
});

// Mutation: no MERGE_HEAD check → `git revert` refuses and the old code threw; the park must name it.
test("a user merge under way: the revert parks naming MERGE_HEAD and the merge stays", async () => {
  const s = redSetup();
  assert.equal((await integrate.run(s.ctx, s.spec)).outcome, "tests_red");
  s.g.git("branch", "side"); s.g.git("checkout", "-q", "side"); s.g.git("commit", "-q", "--allow-empty", "-m", "side");
  const side = s.g.git("rev-parse", "HEAD").trim();
  s.g.git("checkout", "-q", "main"); s.g.git("merge", "-q", "--no-ff", "--no-commit", "side");
  const r = integrate.revert(s.ctx, s.spec);
  assert.match(r.question, new RegExp(`mid-change: MERGE_HEAD ${side.slice(0, 12)} in progress$`));
  assert.equal(s.g.git("rev-parse", "MERGE_HEAD").trim(), side);
});

// Mutation: no staged-tree comparison on resume → the extra file is committed into the revert.
test("the engine's own half-done revert with one more file staged by the user parks and aborts nothing", async () => {
  const s = redSetup();
  assert.equal((await integrate.run(s.ctx, s.spec)).outcome, "tests_red");
  const merge = s.g.git("rev-parse", "HEAD").trim();
  steps.begin(s.db, { key: `revert:${merge}`, spec: "s1", kind: "revert", facts: { merge } }, { now: 1 });
  s.g.git("revert", "-m", "1", "--no-commit", merge);
  fs.writeFileSync(path.join(s.g.dir, "mine.txt"), "m\n"); s.g.git("add", "mine.txt");
  const before = userState(s);
  const r = integrate.revert(s.ctx, s.spec);
  assert.match(r.question, new RegExp(`not done: a revert of ${merge.slice(0, 12)} is under way with changes it did not make: `));
  assert.deepEqual(userState(s), before);
  assert.equal(s.g.git("rev-parse", "HEAD").trim(), merge);
});
```

  The existing test "the engine's own half-done revert (killed before the commit) is finished" must still pass unchanged.

- [ ] **Step 3: Run and see the new and changed tests fail** (they throw today). Run each named mutation once after Step 5.

- [ ] **Step 4: Add `revert_blocked`** to `SITE_RECS` in `policy.js`, with the exact value from the Acceptance Criteria, after `red_main`.

- [ ] **Step 5: Rewrite `revertMerge(ctx, sha, key, own)`**. It still throws, and `revert` turns the throw into the park. In order:
  1. `const theirs = revertHead(ctx)`.
  2. If `own && theirs === sha` (resume, spec goal 4):
     - `want` is the first line of `git merge-tree --write-tree --merge-base=<sha> HEAD <sha>^1`, which must exit 0;
     - `have` is `git write-tree`, which must exit 0.
     - If either fails or `want !== have`, throw `a revert of ${sha12(sha)} is under way with changes it did not make: ${leftState(ctx)}`.
     - Otherwise run the existing commit and return.
  3. Otherwise:
     - `const why = checkoutRefusal(ctx)`. If it is set, throw `the main checkout is mid-change: ${why}`. This also covers a foreign or unowned `REVERT_HEAD`, because the check sees it.
     - Read the branch with `git rev-parse --abbrev-ref HEAD`. If it is not `target(ctx)`, throw `the main checkout is on ${cur}, not ${target(ctx)}`.
     - Then run the existing `revert --no-commit` / `commit` block and its catch, which aborts only when `revertHead(ctx) === sha`. That abort is safe: the checks above proved the checkout clean before this revert started.

  Delete the old staged-changes check: `checkoutRefusal` covers it.

- [ ] **Step 6: Change `revert(ctx, spec)`:** wrap the `run(...)` call in `try { … } catch (e) { return { ...parked(\`revert of ${spec.id}'s merge ${sha12(sha)} not done: ${e.message}\`, SITE_RECS.revert_blocked), options: "approve|fail", merge: sha }; } finally { release }`. Update the comment above `revert` to list the three results: reverted, waiting, parked. `parked("no merge to revert")` stays as it is.

- [ ] **Step 7: Run the Verify command.** Expected: `# fail 0`, `rc=0`.

- [ ] **Step 8: Commit** `engine/lib/engine/integrate.js`, `engine/lib/engine/policy.js` and `engine/test/engine_integrate.test.js` as `fix(engine): the revert parks on a checkout it does not own and checks its own staged tree on resume`.

```json:metadata
{"files": ["engine/lib/engine/integrate.js", "engine/lib/engine/policy.js", "engine/test/engine_integrate.test.js"], "verifyCommand": "cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS -u AGENT_BOARD_LEAD node --test test/engine_integrate.test.js; echo rc=$?", "acceptanceCriteria": ["SITE_RECS.revert_blocked exact value", "every failure returns the revert park shape, never a throw", "user MERGE_HEAD/CHERRY_PICK_HEAD/foreign REVERT_HEAD: exact why, state byte-identical", "staged change and other branch: exact why", "own half-done revert committed when trees match; extra staging parks, nothing aborted", "conflicting revert aborted, row failed, lock released"], "modelTier": "standard"}
```

### Task 3: Pull: fetch then merge, timeout, proven abort, what is left

**Goal:** `pullTarget` never touches an operation under way. It fetches and then merges `FETCH_HEAD` with a timeout, aborts a failed merge only under `ownOperation`, and otherwise names in the outcome what it left.

**Files:**
- Modify: `engine/lib/engine/integrate.js` (`pullReason` :402, `pullTarget` :415)
- Test: `engine/test/engine_pr_watch.test.js` (the pull section :435-620)

**Acceptance Criteria:**
- [ ] The pre-pull refusals use `checkoutRefusal`:
  - a dirty checkout gives `local main not pulled: dirty: scratch.txt`;
  - a user merge gives `local main not pulled: MERGE_HEAD <sha12> in progress`;
  - another branch still gives `on other`.
- [ ] A conflicting pull and a hook-refused pull are aborted, with the outcome text as today and no `MERGE_HEAD` afterwards.
- [ ] A merge the user starts during the fetch is left alone. The outcome ends `pull failed: fatal: You have not concluded your merge (MERGE_HEAD exists).; left as found: MERGE_HEAD <side sha12>`.
- [ ] With `ctx.pullTimeoutMs = 1000` and a `pre-merge-commit` hook that sleeps 3 s:
  - the outcome is `merged <sha> (PR #7); local main not pulled: pull failed: timed out after 1 s; left as found: staged: feature.txt`;
  - `HEAD` is unmoved and `feature.txt` stays staged;
  - the spec's outcome still starts with `merged`.
- [ ] The default timeout is 60 s (`PULL_TIMEOUT_MS = 60000`).

**Verify:** `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS -u AGENT_BOARD_LEAD node --test test/engine_pr_watch.test.js; echo rc=$?` → `# fail 0`, `rc=0`

**Steps:**

- [ ] **Step 1: Update the pull tests:**
  - "a dirty main checkout" (:482): expected outcome `…; local main not pulled: dirty: scratch.txt`.
  - "a merge in progress … is left alone" (:550): `…; local main not pulled: MERGE_HEAD ${s.g.git("rev-parse", "MERGE_HEAD").trim().slice(0, 12)} in progress`.
  - "a merge the user starts while the pull fetches" (:563): expected `…pull failed: fatal: You have not concluded your merge (MERGE_HEAD exists).; left as found: MERGE_HEAD ${side.slice(0, 12)}`.

  The conflict and hook tests keep their expected text. That is the point: their abort is now proven, not inferred from git's words.

- [ ] **Step 2: Add the timeout test.** Find how `setup()`/`s.run()` in this file build the integrate ctx, and pass `pullTimeoutMs: 1000` through it (add an option to `setup` if needed).

```js
// The constraint's race: a pull killed by its timeout mid-merge. git 2.54 leaves the merged paths staged with no
// MERGE_HEAD, so nothing proves the merge the engine's own: it is left, and named. Mutations: no timeout on the merge
// spawn → it waits for the hook and merges; the state not named → the outcome ends at the reason.
test("a pull killed by its timeout mid-merge: the spec stays merged, the outcome names what was left", async () => {
  const s = setup({ pullTimeoutMs: 1000 });
  const origin = realOrigin(s);
  const mine = localCommit(s, "local.txt", "l\n");
  s.g.git("config", "core.hooksPath", ".git/hooks");
  fs.writeFileSync(path.join(s.g.dir, ".git/hooks/pre-merge-commit"), "#!/bin/sh\nsleep 3\n", { mode: 0o755 });
  const r = await s.run();
  assert.equal(r.outcome, `merged ${origin()} (PR #7); local main not pulled: pull failed: timed out after 1 s; left as found: staged: feature.txt`);
  assert.equal(s.head(), mine);
  assert.equal(s.g.git("diff", "--cached", "--name-only").trim(), "feature.txt");
});
```

- [ ] **Step 3: Run and see the changed tests and the timeout test fail.**

- [ ] **Step 4: Change `pullReason(r)` to `pullReason(r, timeoutMs)`:**
  - when `r.error && r.error.code === "ETIMEDOUT"`, return `timed out after ${Math.round(timeoutMs / 1000)} s`;
  - else, when `r.signal`, return `killed by ${r.signal}`;
  - otherwise keep today's logic.

- [ ] **Step 5: Rewrite `pullTarget(ctx)`.** Keep the comment's contract and add that it never aborts what it cannot prove. In order:
  1. `const why = checkoutRefusal(ctx)`. If it is set, return it.
  2. The branch check, as today (`on ${cur}`).
  3. `pre = headOf(ctx, "HEAD")`, `tmo = ctx.pullTimeoutMs || PULL_TIMEOUT_MS`, and `env = { ...envOf(ctx), LC_ALL: "C" }`.
  4. `f = spawn(ctx, "git", ["-C", ctx.repo, "fetch", "origin", target(ctx)], { env, timeout: tmo })`. On error or non-zero status, return `pull failed: ${pullReason(f, tmo)}`: a fetch moves nothing in the checkout.
  5. `sha = headOf(ctx, "FETCH_HEAD")`.
  6. `m = spawn(ctx, "git", ["-C", ctx.repo, "merge", "--no-edit", "FETCH_HEAD"], { env, timeout: tmo })`. If it succeeded, return `null`.
  7. `reason = pullReason(m, tmo)`. If `ownOperation(ctx, {head: "MERGE_HEAD", sha, pre})` holds, run `git merge --abort` and return `pull failed: ${reason}`.
  8. Otherwise compute `left = leftState(ctx)` and return `pull failed: ${reason}${left === "nothing" ? "" : \`; left as found: ${left}\`}`.

  Delete the old `/^(Automatic merge failed|Not committing merge)/` abort.

- [ ] **Step 6: Run the Verify command.** Expected: `# fail 0`, `rc=0`.

- [ ] **Step 7: Commit** `engine/lib/engine/integrate.js` and `engine/test/engine_pr_watch.test.js` as `fix(engine): the pull aborts only its own proven merge and names what a failed pull left`.

```json:metadata
{"files": ["engine/lib/engine/integrate.js", "engine/test/engine_pr_watch.test.js"], "verifyCommand": "cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS -u AGENT_BOARD_LEAD node --test test/engine_pr_watch.test.js; echo rc=$?", "acceptanceCriteria": ["pre-pull refusals via checkoutRefusal: dirty: scratch.txt / MERGE_HEAD <sha12> in progress / on other", "conflict and hook-refused pulls aborted under the proof, outcome text unchanged", "user merge during the fetch left, outcome names it", "timeout mid-merge: exact outcome, HEAD unmoved, feature.txt still staged, spec merged", "default timeout 60 s"], "modelTier": "standard"}
```

### Task 4: Core: the revert park is a real park

**Goal:** When `revertFn` returns the revert park (or throws), the core parks the spec. `approve` retries the revert on a later tick. `fail` ends the spec `failed — the revert of <sha12> was refused; the red merge is still on main`, and finalize runs once.

**Constraints:**
- The revert runs where it runs today: `apply`, `set_state` done, in `engine/lib/engine/core.js` around :1024. The `waiting` path (the `reverting` set, `return false`) keeps its behaviour.
- The park goes through `park()`:
  - step `core:revert`, kind `stop_class`;
  - the result's `question`, `recommendation` and `options` (`approve|fail`);
  - no lock held while parked (`integrate.revert` already releases in `finally`).
- A `revertFn` that throws parks the same way, with question `revert of <spec>'s merge not done: <message>`, `SITE_RECS.revert_blocked` and `approve|fail`. It never halts the engine.
- Whatever drives the retry must survive a restart: an engine restarted while the revert park is open, or after `approve` was answered, reaches the same end. Use rows and events, never memory alone. `engine rebuild --check` stays at `replay matches` after each of the cases below.
- The fail outcome text is exact: `failed — the revert of <sha12> was refused; the red merge is still on main`.
- No change to how any other park, signal or `set_state` is applied. The existing `engine_core`, `engine_drop` and `engine_queue_parking` tests pass unchanged.

**Files:**
- Modify: `engine/lib/engine/core.js`
- Create: `engine/test/engine_revert_park.test.js`

**Acceptance Criteria:**
- [ ] A spec that fails after `tests_red` with a `revertFn` returning the park ends up `awaiting_you`:
  - its open wait has step `core:revert`, options `approve|fail` and the park's question;
  - there is no row in `locks`;
  - `finalizeFn` has not run.
- [ ] `engine signal <spec> approve`, then a `revertFn` that returns `{outcome: "reverted"}`: the spec ends `done` with its original failed outcome, `finalizeFn` ran exactly once, and the revert ran twice in all.
- [ ] `fail`: the spec ends `done` with the exact fail outcome, `finalizeFn` ran exactly once with that outcome, and `revertFn` ran once.
- [ ] A `revertFn` that throws parks as above, and the engine's `halted` stays null.
- [ ] A real-git case: the real `integrate.revert` blocked by a user's `CHERRY_PICK_HEAD` parks the spec and leaves the cherry-pick under way. After `git cherry-pick --abort` and `approve`, the revert commit is on main.
- [ ] A restart between the park and `approve`, and another between `approve` and the retry, still reach the same end. `engine rebuild --check` returns `replay matches` at the end of each test.

**Verify:** `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS -u AGENT_BOARD_LEAD node --test test/engine_revert_park.test.js test/engine_drop.test.js test/engine_core.test.js test/engine_queue_parking.test.js; echo rc=$?` → `# fail 0`, `rc=0` (run through `tmux-ctl run -t 900`; engine_queue_parking alone takes 190-270 s)

```json:metadata
{"files": ["engine/lib/engine/core.js", "engine/test/engine_revert_park.test.js"], "verifyCommand": "cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS -u AGENT_BOARD_LEAD node --test test/engine_revert_park.test.js test/engine_drop.test.js test/engine_core.test.js test/engine_queue_parking.test.js; echo rc=$?", "acceptanceCriteria": ["revert park -> spec awaiting_you, wait step core:revert, options approve|fail, no lock row, no finalize yet", "approve -> revert retried, spec done with original outcome, finalize once", "fail -> exact outcome, finalize once, revert not retried", "throwing revertFn parks, engine not halted", "real git: user CHERRY_PICK_HEAD parks and survives; after abort + approve the revert commit is on main", "restart before and after approve reaches the same end; rebuild --check replay matches"], "modelTier": "frontier"}
```

### Task 5: Drop: finalize a parked engine spec, revert a red post-merge first

**Goal:** `engine drop` of an engine-run spec parked after it ran gets finalize (ledger commit and metrics record), like any other ended spec. A drop of a spec parked after its merge went red first reverts that merge through Task 4's path. If the revert parks, the drop waits on that park.

**Constraints:**
- A queued spec, and a lead-run spec, end in the drain exactly as today: no finalize, no revert.
- Finalize for a dropped spec runs through `finalizeFn` once (its steps are keyed per spec, so a replay after a crash runs none twice). Its ledger commit lands on the spec branch, never on main, and its worktree is not removed, whatever the drop's outcome text says (`kept …` or `dropped …` included). `integrate.finalize` and `commitLedger` may take an option for this. Their existing callers keep today's behaviour.
- A red post-merge spec is one whose newest `integrated` event has outcome `tests_red`, with a done `merge` step and no done `revert:<merge>` step. Its drop runs `revertFn` whatever the drop's outcome text says:
  - `reverted`: the spec ends `done` with the drop's outcome, one `spec_dropped` event, and finalize once;
  - `waiting`: the drop is applied on a later tick;
  - parked: the spec's open wait becomes Task 4's revert park. `approve` retries and then completes the drop. `fail` ends the spec with Task 4's fail outcome.
- The existing rule stays: a drop while the revert waits for the main lock (`reverting`) is refused.
- Crash safety: a restart between the drop's drain and its finalize or revert completes it on the next tick. `engine rebuild --check` returns `replay matches` after each case.
- `engine_drop.test.js` keeps every existing test green. Its harness injects `finalize` and `revert` stubs, so record their calls.

**Files:**
- Modify: `engine/lib/engine/core.js` (`onDrop` :776 and whatever ends the drop)
- Modify: `engine/lib/engine/integrate.js` (`finalize` / `commitLedger`, an option only)
- Test: `engine/test/engine_drop.test.js`, `engine/test/engine_revert_park.test.js`

**Acceptance Criteria:**
- [ ] The drop of an engine-run spec parked after its jobs ran: `finalizeFn` is called exactly once with the drop's outcome; with the real finalize, the ledger commit is on the spec branch, main's HEAD is unchanged, and the worktree still exists.
- [ ] The drop of a queued spec and of a lead-run spec calls no `finalizeFn` and no `revertFn`.
- [ ] The drop of a red post-merge parked spec with a `revertFn` returning `reverted`: `revertFn` once, then one `spec_dropped` and `finalizeFn` once.
- [ ] The same with a real git checkout where the user has a `CHERRY_PICK_HEAD`:
  - the spec stays parked on a `core:revert` wait and the red merge stays on main;
  - after `git cherry-pick --abort` and `approve`, the revert commit is on main and the spec is `done` with the drop's outcome.
- [ ] A restart right after the drop's drain completes the finalize or revert once. `engine rebuild --check` returns `replay matches`.

**Verify:** `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS -u AGENT_BOARD_LEAD node --test test/engine_drop.test.js test/engine_revert_park.test.js test/engine_integrate.test.js test/engine_core.test.js; echo rc=$?` → `# fail 0`, `rc=0` (through `tmux-ctl run -t 900`)

```json:metadata
{"files": ["engine/lib/engine/core.js", "engine/lib/engine/integrate.js", "engine/test/engine_drop.test.js", "engine/test/engine_revert_park.test.js"], "verifyCommand": "cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS -u AGENT_BOARD_LEAD node --test test/engine_drop.test.js test/engine_revert_park.test.js test/engine_integrate.test.js test/engine_core.test.js; echo rc=$?", "acceptanceCriteria": ["parked engine-run drop: finalize once with the drop outcome, ledger on the spec branch, main HEAD unchanged, worktree kept", "queued and lead-run drops: no finalize, no revert", "red post-merge drop: revert once then spec_dropped and finalize once", "red post-merge drop blocked by a user CHERRY_PICK_HEAD: parks on core:revert; after abort + approve the revert commit is on main and the spec done with the drop outcome", "restart after the drain completes it once; rebuild --check replay matches"], "modelTier": "frontier"}
```

### Task 6: The project's stored repo: start, enqueue, `engine repo`

**Goal:** The engine stores its project's repo (the git common dir) when it starts. `enqueue` refuses a spec from another repo. `engine start` in another repo refuses with both paths. `engine repo <path>` resets the stored repo while nothing is queued or running.

**Files:**
- Create: `engine/lib/engine/repo.js`
- Modify: `engine/lib/engine/db.js` (SCHEMA)
- Modify: `engine/lib/engine/cli.js` (`SUBS`, `cmdEnqueue`, `preflight`, `cmdStart`, new `cmdRepo`)
- Test: `engine/test/engine_cli.test.js`

**Acceptance Criteria:**
- [ ] `settings(key TEXT PRIMARY KEY, value TEXT, updated_at REAL)` is in SCHEMA. The stored repo is written only by `repo.record`, together with a `repo_recorded` event carrying the row.
- [ ] The first `enqueue` (or `start`) with no stored repo records the realpath of the checkout's git common dir.
- [ ] An `enqueue` from a second repo under the same project exits 2 with `engine: enqueue: <spec> is not in demo's repo <main checkout realpath>\n` and writes no inbox row. An enqueue from a linked worktree of the stored repo exits 0.
- [ ] `engine start --preflight` and `engine start` from a second repo exit 2 with `engine: start: <here> is not demo's repo <stored>: tmux-ctl engine repo <path> resets it\n`, and no engine lock is taken.
- [ ] `engine repo <path>` with nothing queued or running exits 0, prints `demo's repo is <shown>` and writes one `repo_recorded` with `by: "user"`. With a spec in `queued` it exits 1 with `engine: repo: <spec> is queued: reset the repo when nothing is queued or running\n`. A non-git path exits 2 with `engine: repo: <path> is not a git checkout\n`.
- [ ] `engine rebuild --check` prints `replay matches` after a recorded repo. The usage line lists `repo` last.

**Verify:** `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS -u AGENT_BOARD_LEAD node --test test/engine_cli.test.js test/engine_db.test.js test/engine_rebuild.test.js; echo rc=$?` → `# fail 0`, `rc=0` (through `tmux-ctl run -t 600`)

**Steps:**

- [ ] **Step 1: Write the failing tests** in `engine_cli.test.js`, in a new section `// ---- the project's repo ----`. Use `project(t)` and its `p.run(argv, {cwd})`, plus a second `gitRepo()` as the foreign repo, committing a spec file in it. Tests:
  - `"enqueue records the repo, then refuses a spec of another repo under the same project, and accepts the linked worktree's"`:
    - the first enqueue from `p.repo.dir` exits 0;
    - `SELECT value FROM settings WHERE key='repo'` equals `fs.realpathSync(path.join(p.repo.dir, ".git"))`;
    - an enqueue of the other repo's spec with `{cwd: other.dir}` exits 2 with the exact line from the Acceptance Criteria, where `<main checkout realpath>` is `fs.realpathSync(p.repo.dir)`;
    - the inbox count is unchanged;
    - an enqueue with `{cwd: p.wt}` exits 0.

    Mutation: no repo check → the foreign enqueue exits 0.
  - `"start and start --preflight from another repo exit 2 naming both, and take no lock"`: record the repo with one enqueue first. From `{cwd: other.dir}`, `["start", "--preflight"]` and `["start", "--backend", "fake", "--script", p.scriptFile]` each exit 2 with the exact line (`<here>` = realpath of `other.dir`, `<stored>` = realpath of `p.repo.dir`), and `demo.lock` does not exist. Mutation: the check only in preflight → `start` runs.
  - `"engine repo resets the stored repo only when nothing is queued or running"`:
    - with a queued spec (drain it with one `start --backend fake` run, or insert a `specs` row with state `queued` through `db.tx`/`db.put`), `["repo", other.dir]` exits 1 with the exact line;
    - once the spec is `done`, it exits 0, prints `demo's repo is ${fs.realpathSync(other.dir)}`, and the setting equals the other repo's `.git` realpath;
    - `["repo", "/nonexistent-xyz"]` exits 2.
  - `"a recorded repo replays: rebuild --check matches"`: after one enqueue and one `start --backend fake` run, `["rebuild", "--check"]` exits 0 and prints `replay matches`.
  - Update the usage test (:90): the list ends with `|note|repo>`.

- [ ] **Step 2: Run and see them fail.**

- [ ] **Step 3: Create `engine/lib/engine/repo.js`:**

```js
"use strict";
// The project's repo (engine git safety goal 6): the real path of the git common dir of the checkout the engine was
// started or first enqueued in, stored as settings row `repo`. Written only with a `repo_recorded` event, so a rebuild
// replays it. Worktrees of one repo share the common dir, so each of them passes.
const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");
const { tx, put, event } = require("./db");

function commonDir(dir) {
  const r = cp.spawnSync("git", ["-C", dir, "rev-parse", "--path-format=absolute", "--git-common-dir"], { encoding: "utf8" });
  if (r.error || r.status !== 0) return null;
  try { return fs.realpathSync(r.stdout.trim()); } catch (_) { return null; }
}
// A common dir as the user knows it: `<checkout>/.git` is shown as the checkout.
const shown = (common) => (path.basename(common) === ".git" ? path.dirname(common) : common);
function stored(db) {
  const r = db.prepare("SELECT value FROM settings WHERE key='repo'").get();
  return r ? r.value : null;
}
function record(db, common, by, now = Date.now() / 1000) {
  tx(db, () => {
    const row = { key: "repo", value: common, updated_at: now };
    put(db, "settings", row);
    event(db, { kind: "repo_recorded", ts: now, rows: [{ table: "settings", row }], repo: common, by, text: `repo ${shown(common)} (${by})` });
  });
}
// null when `dir` is in the stored repo, recording it first when none is stored (unless `save` is false); else
// {here, stored} (here null outside git).
function check(db, dir, by, { save = true } = {}) {
  const here = commonDir(dir);
  const have = stored(db);
  if (!here) return { here: null, stored: have };
  if (!have) { if (save) record(db, here, by); return null; }
  return have === here ? null : { here, stored: have };
}

module.exports = { commonDir, shown, stored, record, check };
```

- [ ] **Step 4: Add the `settings` table** to `SCHEMA` in `db.js`, after `locks`.

- [ ] **Step 5: Change `cli.js`:**
  - `const repoStore = lazy("./repo");`
  - Add `"repo"` at the end of `SUBS` and a `case "repo": return cmdRepo(rest, io);`.
  - `cmdEnqueue`: inside the `d` try block, before the `have` check:

    ```js
    const bad = repoStore.check(d, worktree || from, "enqueue");
    if (bad) { io.err(`engine: enqueue: ${spec} is not in ${project}'s repo ${repoStore.shown(bad.stored)}\n`); return 2; }
    ```
  - Add a helper `startRefusal(project, repoDir, save)`. When `dbExists(project)` or `save` is true, it opens the db and calls `repoStore.check(d, repoDir, "start", {save})`. On a mismatch it returns the text `${repoStore.shown(bad.here)} is not ${project}'s repo ${repoStore.shown(bad.stored)}: tmux-ctl engine repo <path> resets it`.
  - `preflight(project, io)`: it now needs the repo dir, so pass it from `cmdStart`. Call `startRefusal(project, repoDir, false)` first. If it returns text, print `engine: start: <text>\n` and return 2.
  - `cmdStart`: compute `repo` before the `preflight` branch. Call `startRefusal(project, repo, true)` before `startCore`, with the same message and exit 2.
  - `cmdRepo(args, io)`: usage `engine repo <path> [--project P]`. It resolves `path.resolve(io.cwd, pos[0])`. If `commonDir` is null, it exits 2 with the line from the Acceptance Criteria. Otherwise it opens the db and looks for a spec in a state other than `done` and `awaiting_you` (`SELECT id, state FROM specs WHERE state NOT IN ('done','awaiting_you') ORDER BY position LIMIT 1`). If one exists, it exits 1 with the line from the Acceptance Criteria. Else it runs `repoStore.record(d, common, "user")` and prints `${project}'s repo is ${shown}`.

- [ ] **Step 6: Run the Verify command**, through `tmux-ctl run -t 600 tests "<it>"`. Expected: `# fail 0`, `rc=0`. If an existing test now hits the start or enqueue refusal because it runs two repos under one project, use a separate `project(t)` for each repo in that test. Never weaken the check.

- [ ] **Step 7: Commit** `engine/lib/engine/repo.js`, `engine/lib/engine/db.js`, `engine/lib/engine/cli.js` and `engine/test/engine_cli.test.js` as `feat(engine): store the project's repo; enqueue and start refuse another repo; engine repo resets it`.

```json:metadata
{"files": ["engine/lib/engine/repo.js", "engine/lib/engine/db.js", "engine/lib/engine/cli.js", "engine/test/engine_cli.test.js"], "verifyCommand": "cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS -u AGENT_BOARD_LEAD node --test test/engine_cli.test.js test/engine_db.test.js test/engine_rebuild.test.js; echo rc=$?", "acceptanceCriteria": ["settings table; stored repo written only with a repo_recorded event", "first enqueue/start records the common dir realpath", "enqueue from another repo: exit 2 exact line, no row; linked worktree accepted", "start and start --preflight from another repo: exit 2 exact line, no lock", "engine repo: exit 0 when idle, exit 1 with a queued spec, exit 2 for a non-git path", "rebuild --check replay matches; usage line ends |repo>"], "modelTier": "standard"}
```

### Task 7: Enqueue stores the spec path relative to its checkout

**Goal:** `engine enqueue` stores the spec as its path relative to the top level of the checkout that holds it, with any `#fragment` kept, whatever the cwd. A subfolder-relative spec with `--runner engine` is then found and planned, not handed to the lead as `no such spec file`.

**Files:**
- Modify: `engine/lib/engine/cli.js` (`foreignSpec` :421, `cmdEnqueue` :432)
- Test: `engine/test/engine_cli.test.js` (the enqueue section :426-530)

**Acceptance Criteria:**
- [ ] Enqueued from `docs/` as `superpowers/specs/2026-01-01-demo-design.md`, from `docs/superpowers/plans` as `../specs/2026-01-01-demo-design.md`, and as an absolute path, the stored spec (the inbox row's `spec`) is `docs/superpowers/specs/2026-01-01-demo-design.md`, and stdout is `queued docs/superpowers/specs/2026-01-01-demo-design.md (lead)\n`.
- [ ] `#part-3` is kept: `docs/superpowers/specs/2026-01-01-demo-design.md#part-3`.
- [ ] A linked worktree's spec given by absolute path is stored relative to that worktree's top level.
- [ ] From `docs/`, `--runner engine` with `superpowers/specs/2026-01-01-demo-design.md` exits 0, prints `queued docs/superpowers/specs/2026-01-01-demo-design.md (engine)`, and stderr has no `no such spec file`.
- [ ] Every refusal test in the section passes unchanged.

**Verify:** `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS -u AGENT_BOARD_LEAD node --test test/engine_cli.test.js; echo rc=$?` → `# fail 0`, `rc=0` (through `tmux-ctl run -t 600`)

**Steps:**

- [ ] **Step 1: Update and add the tests.**
  - Rewrite "a relative path, the same file from a subfolder, a #part and a spec not written yet are accepted" (:475). Give each case its own batch (`--batch b${i}`), because the same stored spec and batch is one inbox row. Its expected stored spec and stdout use the repo-relative form above, and `docs/superpowers/specs/not-yet.md` stays as it is.
  - Apply the same rewrite to the `--worktree` test (:496): the expected stored specs are repo-relative.
  - Add `"enqueue --runner engine from a subfolder finds the spec and its plan"` with the assertions from the Acceptance Criteria. `project(t)` commits `SPEC` and `PLAN` and makes the linked worktree `p.wt` on branch `spec-demo`. Mutation: the spec checked against the worktree with the cwd-relative path (the code before this task) → stderr has `no such spec file` and the runner is `lead`.

- [ ] **Step 2: Run and see them fail.**

- [ ] **Step 3: Implement.** Change `foreignSpec(dir, checkout, file)` to `specOf(dir, checkout, file)`, returning `{why}` or `{rel}`. `rel` is `path.relative(realPath(root), target)` for the first of `[checkout, repo]` whose realpath contains `target`. Checkout comes first, so a linked worktree's spec is relative to that worktree. Keep the exact refusal text. In `cmdEnqueue`, `const stored = rel + (spec.includes("#") ? spec.slice(spec.indexOf("#")) : "")`. Use `stored` in place of `spec` for:
  - the existence check (`path.resolve(worktree, rel)`);
  - `planCheck(worktree, stored)`;
  - the `have` check;
  - `queue.enqueue`;
  - Task 6's refusal line;
  - the `queued …` line.

- [ ] **Step 4: Run the Verify command**, through `tmux-ctl run`. Expected: `# fail 0`, `rc=0`.

- [ ] **Step 5: Commit** `engine/lib/engine/cli.js` and `engine/test/engine_cli.test.js` as `fix(engine): enqueue stores the spec path relative to its checkout`.

```json:metadata
{"files": ["engine/lib/engine/cli.js", "engine/test/engine_cli.test.js"], "verifyCommand": "cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS -u AGENT_BOARD_LEAD node --test test/engine_cli.test.js; echo rc=$?", "acceptanceCriteria": ["subfolder-relative, ../-relative and absolute paths stored as docs/superpowers/specs/2026-01-01-demo-design.md", "#part-3 kept", "linked worktree spec stored relative to that worktree", "--runner engine from docs/ queued (engine), no `no such spec file`", "refusal tests unchanged and green"], "modelTier": "standard"}
```

### Task 8: Feed tier for spec_dropped, lead-line list, the no-rerun log path

**Goal:** `feed.js` classifies `spec_dropped` as progress. `claude/orchestrator.md` names the `[Engine] drop:` and `[Desk] skip:` lead lines and what the lead does on each. A rerun that was tried but did not run carries its log path.

**Files:**
- Modify: `engine/lib/engine/feed.js:9`
- Create: `engine/test/engine_feed.test.js`
- Modify: `claude/orchestrator.md:115-121`
- Modify: `engine/lib/engine/integrate.js` (`testsWithRerun`, the two `state: "none"` results after a rerun ran)
- Test: `engine/test/engine_integrate.test.js` (:742-776)

**Acceptance Criteria:**
- [ ] `feed.line("p", {kind: "spec_dropped", …}).tier` is `"progress"`.
- [ ] `claude/orchestrator.md` says `eight lines` and lists `[Engine] drop:` and `[Desk] skip:` with the lead's action on each.
- [ ] A rerun that did not start, or that ran without naming the failed jobs, gives `rerun: {state: "none", why, log}` with an existing `log`, and the park question's `logs:` lists both logs.
- [ ] A rerun that was never tried (`no test_rerun command`, `no FAIL line in the output`) still has no `log` key.

**Verify:** `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS -u AGENT_BOARD_LEAD node --test test/engine_feed.test.js test/engine_integrate.test.js; echo rc=$?` → `# fail 0`, `rc=0`

**Steps:**

- [ ] **Step 1: Create `engine/test/engine_feed.test.js`:**

```js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { tmpEnv } = require("./engine_helpers");
const feed = require("../lib/engine/feed");

// Mutation: spec_dropped removed from PROGRESS -> tier "routine".
test("spec_dropped is a progress line in the feed, its text the outcome", () => {
  const e = tmpEnv();
  try {
    const l = feed.line("p", { ts: 1, kind: "spec_dropped", spec: "docs/superpowers/specs/x.md", detail: JSON.stringify({ outcome: "dropped: moot", text: "dropped: moot" }) });
    assert.equal(l.tier, "progress");
    assert.equal(l.text, "spec_dropped: dropped: moot");
    assert.equal(l.spec, "x");
  } finally { e.restore(); }
});
```

- [ ] **Step 2: Update the rerun tests in `engine_integrate.test.js`:**
  - "a rerun that cannot start" (:742): add `assert.ok(r.rerun.log && fs.existsSync(r.rerun.log), "the rerun's log path");`.
  - "usage line and exits 2" (:754): replace the `deepEqual` with `assert.deepEqual(r.rerun, { state: "none", why: NO_JOB_FLAG, log: r.rerun.log }); assert.ok(fs.existsSync(r.rerun.log));` and `assert.ok(q.includes(\`logs: ${r.log}, ${r.rerun.log}\`), q);`. Keep the other `q` assertions; the old `logs: ${r.log}` check is replaced by the two-log one.
  - "names none of the failed jobs" (:763): `assert.deepEqual(r.rerun, { state: "none", why: NAMES_NONE, log: r.rerun.log }, name); assert.ok(fs.existsSync(r.rerun.log), name);`.
  - "test_rerun null" (:733) and "no FAIL n/total line" (:723): add `assert.equal(r.rerun.log, undefined);`.

- [ ] **Step 3: Run and see them fail:** the feed tier is `routine`, and `r.rerun.log` is undefined.

```bash
cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS -u AGENT_BOARD_LEAD node --test test/engine_feed.test.js test/engine_integrate.test.js; echo rc=$?
```

Expected: the feed test fails with `'routine' !== 'progress'`, and the three rerun tests fail on `log`.

- [ ] **Step 4: Implement.** In `feed.js`:

```js
const PROGRESS = new Set(["job_done", "review", "integrated", "spec_done", "spec_dropped"]);
```

In `integrate.js` `testsWithRerun`, replace the two lines:

```js
    if (again.error) return red({ state: "none", why: `the rerun did not start: ${again.error}`, log: again.log });
    if (!again.ok) {
      const { ran, why } = evidence.rerunRan(again.output, jobs, again.rc);
      return red(ran ? { state: "still_red", log: again.log, rc: again.rc } : { state: "none", why, log: again.log });
    }
```

- [ ] **Step 5: Edit `claude/orchestrator.md`.** At :115 change `The engine types six lines into your window.` to `The engine types eight lines into your window.` After the `[Engine] queue finished:` bullet (:121) add these two bullets, at the same indentation as the other bullets:

```markdown
     - `[Engine] drop: <spec> was dropped by the user (<outcome>). Stop its work, keep its branch, do not merge or push.`: the user ended the lead-run spec you are running with `tmux-ctl engine drop`; the engine has already marked it done. Stop its work now: no more commits, no merge, no push, no `tmux-ctl engine done`. Keep its branch and worktree, mark its `Plan & run:` task completed with that outcome, and end your turn.
     - `[Desk] skip: <spec> was skipped from Discord; it ended failed — skipped by the user. Stop its work, keep its branch, do not merge or push.`: the same as a drop, sent from Discord: stop its work the same way and mark its `Plan & run:` task completed with `failed — skipped by the user`.
```

- [ ] **Step 6: Run the Verify command.** Expected: `# fail 0`, `rc=0`.

- [ ] **Step 7: Commit** `engine/lib/engine/feed.js`, `engine/test/engine_feed.test.js`, `engine/lib/engine/integrate.js`, `engine/test/engine_integrate.test.js` and `claude/orchestrator.md` as `fix(engine): spec_dropped is progress, the no-rerun result keeps its log, orchestrator names the drop and skip lines`.

```json:metadata
{"files": ["engine/lib/engine/feed.js", "engine/test/engine_feed.test.js", "engine/lib/engine/integrate.js", "engine/test/engine_integrate.test.js", "claude/orchestrator.md"], "verifyCommand": "cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS -u AGENT_BOARD_LEAD node --test test/engine_feed.test.js test/engine_integrate.test.js; echo rc=$?", "acceptanceCriteria": ["feed tier of spec_dropped is progress", "orchestrator.md says eight lines and lists [Engine] drop: and [Desk] skip: with the lead's action", "tried-but-not-run rerun carries an existing log; question logs lists both", "never-tried rerun has no log key"], "modelTier": "mechanical"}
```

### Task 9: Drop refused at the drain says so; stop line only for the right lead

**Goal:**
- A drop the engine refuses at its drain writes a `drop_refused` event, which goes to the feed (progress) and to `engine status`.
- `engine drop` says the result shows there instead of claiming it dropped the spec.
- The `[Engine] drop:` and `[Desk] skip:` stop lines are suppressed only when an on-demand lead for a different spec is the active ask.

**Files:**
- Modify: `engine/lib/engine/core.js` (`onDrop` :776)
- Modify: `engine/lib/engine/cli.js` (`cmdDrop` :540, `cmdStatus` :245)
- Modify: `engine/lib/engine/feed.js` (PROGRESS)
- Modify: `engine/lib/desk/actions.js` (`stopLineDue`, the skip at :140)
- Test: `engine/test/engine_drop.test.js`, `engine/test/desk_core.test.js`, `engine/test/engine_feed.test.js`

**Acceptance Criteria:**
- [ ] A drop refused at the drain (e.g. a spec that started a job between the CLI's check and the drain) writes one `drop_refused` event `{spec, why, text: "drop of <spec> refused: <why>"}`, and the inbox row is `dropped` with that reason. The feed line tier is `progress`.
- [ ] `engine status` prints `  drop refused: <why>` after that spec's line while the spec is not done and no drop of it waits in the inbox. `engine status <spec>` prints the same on its first line.
- [ ] `engine drop` with an engine running prints `drop of <spec> sent: the engine applies it at its next tick; engine status and the feed show the result`. With no engine running it prints that line and `no engine is running: tmux-ctl engine start applies the drop`.
- [ ] `stopLineDue(db, specId)` is true with no active ask, or when the active ask's `spec` is `specId`, and false when the active ask is for another spec. A drop of a running lead-run spec writes the `[Engine] drop:` desk lead line in exactly the true cases. A desk skip writes the `[Desk] skip:` line under the same rule.

**Verify:** `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS -u AGENT_BOARD_LEAD node --test test/engine_drop.test.js test/desk_core.test.js test/engine_feed.test.js; echo rc=$?` → `# fail 0`, `rc=0`

**Steps:**

- [ ] **Step 1: Write the failing tests.**
  - `engine_drop.test.js`:
    - `"a drop the engine refuses at its drain writes drop_refused; status shows it until another drop is queued"`. Arrange a refusal at drain: enqueue the drop row with `queue.drop` while the spec is allowed, then make it refused before the tick. For example, set a running job row for the spec through `dbm.tx`/`dbm.put`, or mark the spec `integrating`. Assert:
      - one `drop_refused` event with the `text` above;
      - the inbox row is `dropped` with `reason` = the why;
      - `cli.main(["status"])` output has `  drop refused: <why>`.

      Mutation: no event on refusal → zero `drop_refused`.
    - `"engine drop says the result shows in status and the feed"`: covers the two output cases. With no engine, the lock file is absent; with one running, write a lock file holding `process.pid` the way engine_cli's rebuild test does.
    - `"the drop stop line is skipped only when an on-demand lead for another spec is active"`: a lead-run running spec, then a `lead_asks` row `{state: "running", spec: <other>}`, then `{spec: <same>}`, then none. Assert the count of `desk` events with `step: "drop"` and a `lead_line`: 0, 1, 1. Mutation: no `stopLineDue` check → 1 in the other-spec case.
  - `desk_core.test.js`: the same three cases for the skip. Copy the existing skip test of a lead-run running spec; the only difference is the `lead_asks` row.
  - `engine_feed.test.js`: `drop_refused` has tier `progress`.

- [ ] **Step 2: Run and see them fail.**

- [ ] **Step 3: Implement:**
  - `actions.js`:

    ```js
    // Whether a stop line reaches the lead it is for: the board types it into window claude, so not while an on-demand
    // lead for another spec holds that window. A resident lead (no lead_asks row) gets it.
    const stopLineDue = (db, specId) => { const a = activeAsk(db); return !a || a.spec === specId; };
    ```

    Export it. In the skip, change the condition to `s.runner === "lead" && s.state === "running" && stopLineDue(db, s.id)`.
  - `core.js` `onDrop`:
    - import `stopLineDue` with `stopLine`;
    - when `why` is set, `emit("drop_refused", { spec: row.spec, why, text: \`drop of ${row.spec} refused: ${why}\` })` before `return { drop: why }`. The emit is inside the drain's transaction, so it commits with the row's `dropped` state;
    - the lead-line condition gains `&& stopLineDue(db, spec.id)`.
  - `feed.js`: add `"drop_refused"` to `PROGRESS`.
  - `cli.js`:
    - `cmdDrop` prints the lines from the Acceptance Criteria in place of `dropped …` and `no engine is running: tmux-ctl engine start continues the queue`.
    - `cmdStatus` gets a helper `dropRefused(d, s)`. For a spec not `done` with no `inbox` row `kind='drop' AND state='new'`, it returns `  drop refused: ${why}` from the newest `drop_refused` event (`json_extract(detail, '$.why')`), else `""`. Append it to the list line and to the `<spec>` view's first line, after `lockWait`.
  - Update the existing `engine_drop.test.js` assertions on the old `dropped <spec>: …` stdout to the new line.

- [ ] **Step 4: Run the Verify command.** Expected: `# fail 0`, `rc=0`.

- [ ] **Step 5: Commit** `engine/lib/engine/core.js`, `engine/lib/engine/cli.js`, `engine/lib/engine/feed.js`, `engine/lib/desk/actions.js`, `engine/test/engine_drop.test.js`, `engine/test/desk_core.test.js` and `engine/test/engine_feed.test.js` as `fix(engine): a drop refused at the drain says so; stop lines skip another spec's on-demand lead`.

```json:metadata
{"files": ["engine/lib/engine/core.js", "engine/lib/engine/cli.js", "engine/lib/engine/feed.js", "engine/lib/desk/actions.js", "engine/test/engine_drop.test.js", "engine/test/desk_core.test.js", "engine/test/engine_feed.test.js"], "verifyCommand": "cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS -u AGENT_BOARD_LEAD node --test test/engine_drop.test.js test/desk_core.test.js test/engine_feed.test.js; echo rc=$?", "acceptanceCriteria": ["drain refusal writes one drop_refused event with exact text; inbox row dropped with the reason; feed tier progress", "engine status shows `drop refused: <why>` while no drop waits", "engine drop prints the sent line, plus the no-engine line when none runs", "stopLineDue: true with no ask or same-spec ask, false for another spec's ask; drop and skip lines follow it"], "modelTier": "standard"}
```

### Task 10: Whole engine suite and a real-state check

**Goal:** The whole engine suite is green on the branch. On a backup copy of the live engine database, the branch's `engine status` and `engine rebuild --check` print exactly what `main`'s code prints, so the new `settings` table changes nothing for existing state.

**Files:**
- Test: `engine/test/*.test.js` (run only)
- Read: `~/.local/state/agent-board/engine/agent-board.sqlite` (read-only, through `sqlite3 .backup` into a scratch dir)

**Acceptance Criteria:**
- [ ] `node --test test/*.test.js` in `engine/` reports `# fail 0`. A file red only under load passes alone, and both runs are reported (shared context: the suite can be red under load).
- [ ] On two backups of the live db, `engine status` and `engine rebuild --check` give the same stdout and exit codes for `main` (`/Users/francisco.ruiz/agent-board`) and for the branch. The live db and `~/.local/state` are not written: `LIVE-UNCHANGED` is printed. If the live engine is running (its lock file names a live PID), the live db's mtime may change because of the engine itself. In that case, report it and show that the scratch runs wrote only under `$D`.
- [ ] `grep -n "merge\", \"--abort\"\\|revert\", \"--abort\"" engine/lib/engine/integrate.js` shows only the guarded calls in `doMerge`, `pullTarget` and `revertMerge`. Print the count and the lines.

**Verify:** `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS -u AGENT_BOARD_LEAD node --test test/*.test.js 2>&1 | tail -12; echo rc=$?` → `# fail 0` (through `tmux-ctl run -t 1800`; the suite takes about 4 min, longer under load)

**Steps:**

- [ ] **Step 1: Run the whole suite** with `tmux-ctl run -t 1800 tests "<Verify command>"`. Any red file is run alone. Report both runs.

- [ ] **Step 2: Run the real-state check** from the worktree root, as one call. The snippet was run once by the plan's author on main's code for both sides: status rc 0, rebuild rc 1 (pre-existing drift on the live db), and outputs identical.

```zsh
D=$(mktemp -d) && L=~/.local/state/agent-board/engine/agent-board.sqlite && before=$(ls -l $L) && \
for k in base branch; do mkdir -p $D/$k/engine $D/$k/state && sqlite3 $L ".backup '$D/$k/engine/agent-board.sqlite'"; done && \
for k in base branch; do root=$([ $k = base ] && echo /Users/francisco.ruiz/agent-board || echo $PWD); \
  for c in status "rebuild --check"; do env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS -u AGENT_BOARD_LEAD TC_ENGINE_DIR=$D/$k/engine TC_STATE=$D/$k/state TC_PROJECT=agent-board \
    node --no-warnings $root/engine/bin/engine.js ${=c} > "$D/$k.${c%% *}" 2>&1; echo "$k $c rc=$?"; done; done; \
diff $D/base.status $D/branch.status && diff $D/base.rebuild $D/branch.rebuild && echo REAL-STATE-SAME; [ "$(ls -l $L)" = "$before" ] && echo LIVE-UNCHANGED
```

Expected: for each `$k`, `status rc=0`, and the two `rebuild --check` rc values are equal; then `REAL-STATE-SAME` and `LIVE-UNCHANGED`.

- [ ] **Step 3: Run the abort audit** grep from the Acceptance Criteria, and report its count and lines.

- [ ] **Step 4: Nothing to commit.** Report the three outputs.

```json:metadata
{"files": [], "verifyCommand": "cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS -u AGENT_BOARD_LEAD node --test test/*.test.js 2>&1 | tail -12; echo rc=$?", "acceptanceCriteria": ["whole engine suite # fail 0 (red-under-load files pass alone, both runs reported)", "real-state: status and rebuild --check identical for main and branch on db backups; REAL-STATE-SAME and LIVE-UNCHANGED printed", "abort audit: only the guarded --abort calls, count and lines printed"], "modelTier": "standard"}
```

---

## After the merge (the lead)

A running engine keeps the code it started with (spec Constraints). After this branch merges into `main`:
1. Restart the engine: `kill -TERM` the PID in `~/.local/state/agent-board/engine/agent-board.lock`, then run `env -u AGENT_BOARD_LEAD tmux-ctl engine start --session <s>`.
2. Its first start records the project's repo.
