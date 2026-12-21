# K2 Effectiveness Measure Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `tmux-ctl metrics compare engine-c2` and `gate K2` judge the engine by the user's attention per merged spec, with a quality veto and a cost-per-difficulty guardrail, from fields the run log carries.

**Architecture:** The logic is one new module, `board/metrics_k2.py` (pure functions over plain data: difficulty, user-turn filter, inbox scoring, add-one ratio and permutation test, veto, verdict, fix-commit counting, `evaluate`, `render`). `board/metrics.py` gets three patches: `record` stores the new fields (Task 3), `compare_data`/`compare_text` route K2 configs to the module (Task 4), and a `backfill-k2` command fills what record could not (Task 5). Config and gate files switch the gate to `engine-c2` (Task 6). The `runs.jsonl` of `engine-c1` is never rewritten.

**Tech Stack:** Python 3 standard library, `unittest`, sqlite3 (read-only), git.

**Spec:** `docs/superpowers/specs/2026-12-20-k2-effectiveness-measure-design.md`

**Runner:** the engine (`runner: engine`), integration `mr`, push true. It is queued after the S2 lean engine jobs. Task 1 (copy the transcripts) was run by the lead on 2026-12-21 and is not in `.tasks.json`.

**Base:** `main` at `036ef04bd86305099cc0aae24a8fc30348b82420` when this plan was written (2026-12-20).

## Global Constraints

- Tests run from the repo root with `python3 -I -B -m unittest discover -s board/tests -p '<file>'` (`board/tests` has no `__init__.py`). Delete `__pycache__` between a mutation edit and its re-run: a same-size edit inside one second keeps a stale `.pyc`.
- Every `metrics.py` patch was generated with `diff -u` against the file at `036ef04b` and the three were applied in a row to a copy (the result equals the tested file). Apply them in order, each after `patch -p1 --dry-run`; if one does not apply, stop and report, never retype the hunk.
- Run lines are append-only: new fields are added, never renamed; readers take the last line per `(batch, spec)`. `engine-c1` data, the `seq-sdd` definition and existing line kinds do not change.
- No absolute path, session id or prompt text goes into a log line. The tests write no file outside a temp dir and never touch `~/.local/state`, `~/.claude` or the live engine database (Task 7 reads the live database read-only).
- Commit only the task's own files, path-scoped (`git add <paths>`, then `git commit -m … -- <paths>`); end the message with the attribution trailer your harness specifies.

### Metric definitions (each metric once; tasks cite these)

- **user turn:** a transcript line of type `user` in the lead's main-checkout directory whose text the user typed or Discord relayed; not a tool result, `isMeta`, `isSidechain`, `agentName`, an injected block (`INJECTED` prefixes in `metrics_k2.py`) or a `<teammate-message`.
- **intervention (`interventions.total`):** user turns, plus (engine specs only) one count per inbox row of the user: `button`, `approval`, and `user` rows of kind `message`, `signal`, `done`, `drop`, `pause`, `resume`, `stop`, except a `signal` whose payload note is `from Discord` (the desk writes it for a tap already counted) and except `enqueue`. A transcript turn matching a counted `message` row (same Discord message id, else the row's text) is dropped.
- **spec window:** the run line's `started_at` to `ended_at`. A turn or row with no spec of its own belongs to the window that holds it; with two, the one that started later; with none, to the batch `k2_overhead` line (printed, not counted).
- **difficulty:** `1 x mechanical + 3 x standard + 8 x frontier` task counts (an unspecified tier counts as standard) `+ 2 x files_new + files_modified`; new and modified come from the plan's `- Create:`/`- Modify:` heads (docs/superpowers paths dropped), and a plan with neither head counts every declared file as modified.
- **post-merge fix (`post_fixes`):** non-merge commits after the spec's merge and within 7 days, subject type `fix`, not on another measured spec's branch, with at least half their files in the spec's `touched_list` (files in the `touched_list` of 5 or more measured specs do not count toward the half). Null until 7 days after the merge.
- **cost per point:** `tokens.total / difficulty`; the index is the challenger median over the baseline median. **interventions index:** `(mean_c + 1) / (mean_b + 1)`; its p value is the one-sided permutation test on the difference of means. Specs with outcome `failed` or `kept` are excluded from both and counted.

**User decisions (already made):**
- the user (2026-12-20, Discord): K2 approved with "B headline, C veto, A guardrail, D only if B and A disagree (not built now)" (spec, "Pick").
- the user (2026-12-20): "accept the gap" for the baseline: specs without transcripts are compared on recorded counts and every output says the headline has fewer baseline specs; no fresh `seq-sdd` specs are queued (spec, "Baseline B").
- the lead's calls L1-L10 in the spec's "Builder's calls": `max 1.0` per spec, add-one means, window by transcript time, `message`-row dedupe, null-spec placement, per-spec-share veto, fix-commit rule, `engine-c2` by the `--config` flag only, `Create:`/`Modify:` fallback.

## Choices this plan makes where the spec leaves them open

1. **The window is not reduced by parked time.** The spec says "minus parked time", but a user's reply to a park arrives during the park: removing that time would send the very answers B counts to the overhead. Rows that name a spec are counted for that spec whatever the window; the window only places transcript turns and null-spec rows. (The lead confirmed this on 2026-12-21: it is the lead's call.)
2. **Only the main-checkout transcript directory is read** (`~/.claude/projects/-Users-francisco-ruiz-agent-board`), as `_lead_part` does; worktree directories hold worker and engine-job sessions whose first prompt is a string turn that is not the user's.
3. **An engine spec is one that has a row in the engine database `specs` table**; everything else is scored as baseline (turns only). The database is `$TC_ENGINE_DIR` (default `~/.local/state/agent-board/engine`) `/<repo directory name>.sqlite`, opened read-only.
4. **Baseline back-scoring needs a whole window inside the copies.** The oldest transcript of the main directory starts 2026-11-20T23:59Z (the spec's 2026-11-18 was the oldest across worktree directories too), so of the 42 baseline specs only 9 have a window that starts after it (2026-11-21 03:40Z onward); of the 20 that ended on or after 2026-11-18, 10 overlap a copied transcript and 9 of those have their whole window inside the copies. `backfill-k2` leaves the others null instead of writing a low count. The design assumed 21; this is the honest number and the lead should expect the headline to rest on about 9 baseline specs. (Lead to confirm, or to widen the window rule.)
5. **Verdict counts:** rules 1, 2 and 4 count all challenger run lines (as the old `compare_data` does); rule 3 counts the specs in the interventions index and their batches.
6. **`interventions_per_point`** is printed as a ratio of means, not an add-one index; the per-spec list prints only specs that are in the interventions index.
7. **Red CI rounds** come from `gh run list --branch <branch> --event pull_request` and only under `backfill-k2 --ci`; a spec merged without a pull request has no value (null, not 0).
8. **`metrics status` and the morning report are not changed** (YAGNI; `compare` and `gate` carry the numbers).
9. **Not recorded, still gaps:** the text of Discord messages to the lead that left no transcript, button taps and approvals before the inbox rows began (2026-11-30, 2026-12-04), and terminal actions typed outside the lead and the engine (spec, "Gaps").

## Review Focus

- A spec with zero interventions stays in the index and pulls the mean down (Task 2, `test_zero_is_a_value`, `test_end_to_end_and_render`).
- A baseline spec that began before the oldest copied transcript is left null, never scored 0 (Task 5, `test_baseline_turns_only_when_the_window_is_inside_the_copies`).
- One Discord message must count once, as a `message` row and as a transcript turn (Task 2, `test_engine_rows_and_dedupe`), and a `from Discord` signal must not double a tap (same test).
- A fix commit that rides in with another measured spec, or touches only hot files, must not make a spec look worse (Task 5, `test_fix_on_another_measured_spec_branch_is_not_counted`, `test_hot_files_do_not_count_toward_the_half`).
- `compare engine-c1` and `engine-c1` run lines must come out exactly as before (Task 4 `test_engine_c1_verdict_path_unchanged`, Task 5 `test_engine_c1_lines_are_never_touched`).

```json:manifest
{
 "spec": "docs/superpowers/specs/2026-12-20-k2-effectiveness-measure-design.md",
 "base": "036ef04bd86305099cc0aae24a8fc30348b82420",
 "depends_on": [],
 "writes": [
  {
   "path": "board/metrics_k2.py",
   "mode": "create"
  },
  {
   "path": "board/metrics.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_metrics_k2_count.py",
   "mode": "create"
  },
  {
   "path": "board/tests/test_metrics_k2_stats.py",
   "mode": "create"
  },
  {
   "path": "board/tests/test_metrics_k2_record.py",
   "mode": "create"
  },
  {
   "path": "board/tests/test_metrics_k2_compare.py",
   "mode": "create"
  },
  {
   "path": "board/tests/test_metrics_k2_backfill.py",
   "mode": "create"
  },
  {
   "path": "docs/superpowers/metrics/configs/engine-c2.md",
   "mode": "create"
  },
  {
   "path": "docs/superpowers/metrics/gates/K2.md",
   "mode": "modify"
  },
  {
   "path": "docs/superpowers/notes/2026-12-20-k2-live-check.md",
   "mode": "create"
  }
 ],
 "reads": [
  "board/tests/test_metrics_decide.py",
  "docs/superpowers/metrics/runs.jsonl",
  "docs/superpowers/metrics/configs/engine-c1.md",
  "docs/superpowers/metrics/configs/seq-sdd.md"
 ],
 "produces": [
  "metrics_k2",
  "metrics backfill-k2",
  "configs/engine-c2"
 ],
 "consumes": [],
 "tests": [
  "board/tests/test_metrics_k2_count.py",
  "board/tests/test_metrics_k2_stats.py",
  "board/tests/test_metrics_k2_record.py",
  "board/tests/test_metrics_k2_compare.py",
  "board/tests/test_metrics_k2_backfill.py"
 ]
}
```

## Spec coverage

| Spec section | Task |
|---|---|
| B group 1 `user_turns`, filter, both sides | 2, 3 |
| B group 2 engine rows, filter, typed breakdown, dedupe, windows, overhead | 2, 3 |
| Lead time, approval time | 3 (`approved_at`), 2 (`lead_time_h`) |
| C fix commits, escaped defects, red CI, fix waves | 2 (veto, `count_post_fixes`, `ci_red_rounds`), 5 |
| A difficulty and cost per point | 2, 3, 5 |
| Back-scoring (copies first, then `user_turns`) | 1, 5 |
| Gate rule, index, verdict, veto | 2, 4 |
| `engine-c2` config, K2 gate file | 6 |
| Live check, `compare` and `gate` before/after, filter check | 6, 7 |

### Task 1: copy the surviving baseline lead transcripts [LEAD-RUN]

> **DONE by the lead 2026-12-21.** All 258 files are in `~/.local/state/agent-board/metrics/baseline-transcripts/`, 0 size mismatches. Task 1 is not in `.tasks.json`: the engine ignores `leadOnly` and status, so it would run it again. Task numbers 2-7 are unchanged. Nothing to run; the text below is the record.

**Goal:** Copy the 258 lead transcripts that overlap the baseline specs ended on or after 2026-11-18 into `~/.local/state/agent-board/metrics/baseline-transcripts/`, before they are pruned. LEAD-RUN: the lead runs this task by hand, right away, ahead of every other task; nothing else depends on its timing except Task 7.

**Files:**
- (no repo files; writes under `~/.local/state/agent-board/metrics/baseline-transcripts/`)

**Acceptance Criteria:**
- [ ] `~/.local/state/agent-board/metrics/baseline-transcripts/` holds 258 `.jsonl` files
- [ ] every copy has the same size as its source (`cp -p` keeps the modification time, which `read_turns` uses)
- [ ] no source file is moved, changed or deleted

**Verify:** `ls ~/.local/state/agent-board/metrics/baseline-transcripts | wc -l` → 258

- [ ] **Step 1: Copy the list.** The names below are files in `~/.claude/projects/-Users-francisco-ruiz-agent-board/` (the lead's transcripts of the main checkout; worktree and `subagents/` transcripts are left out on purpose: `read_turns` reads only this directory). They were resolved on 2026-12-20 as every top-level transcript of that directory with a timestamp inside the window of one of the 20 `seq-sdd` specs (`runs.jsonl`, last run line per spec, config `seq-sdd` or batch `backfill`) that ended on or after 2026-11-18. Run once:

````zsh
src=~/.claude/projects/-Users-francisco-ruiz-agent-board
dst=~/.local/state/agent-board/metrics/baseline-transcripts
mkdir -p $dst
while read -r f; do cp -p $src/$f $dst/ || echo FAILED $f; done <<'EOF'
0090cf30-f8b1-41f4-9fe2-8c3ebd135a9b.jsonl
02460500-0836-4c0f-b432-3493087a8d70.jsonl
0592a893-33b2-4a5f-8485-fe72e1bbf6c2.jsonl
05cd26b6-80c9-49e7-9b20-1ea33f92c07f.jsonl
06834a25-4564-412a-a2d6-7a161bb7d251.jsonl
06e853b5-f006-468e-bdaa-b74868e64078.jsonl
097abcf0-fdbd-4909-acff-3018f002f313.jsonl
09f72065-dc32-4a44-906d-59e10f40c27c.jsonl
0a928909-ce71-42d2-9938-d134ab1279fd.jsonl
0ab6e7b3-24f7-4268-8388-63effb14d79c.jsonl
0ad3d108-7804-41af-8281-cf229fbe79be.jsonl
0b4e06ba-2500-460e-bee8-b6d44b9fbfb2.jsonl
0c949899-2660-4189-b019-be3956685d50.jsonl
0cd1a74e-74ce-4e6a-ab92-02c2a6c7c6d2.jsonl
0ec2799f-96d4-48a9-9c33-0b7b5d128624.jsonl
1067feab-5ae9-4c26-99e1-b6a2dfd21da5.jsonl
1159f562-5474-47e6-a0ad-416d6d413e1c.jsonl
11fc0874-b41e-43a0-b490-e3f1192e9c92.jsonl
1246ffc6-55fa-4645-b463-1fbf3914d29e.jsonl
12ea196a-baea-473f-9958-f1230e6019c5.jsonl
137a9012-e027-4007-8378-70a0188a03b5.jsonl
13c1727b-094e-4ce1-b536-691bd9b2254b.jsonl
148119d4-aef5-4812-9ea3-0b02934dae4f.jsonl
153f0396-85c6-49f5-bffa-5a05daa96933.jsonl
174b0b88-1689-4a49-ab0d-069db14078a5.jsonl
178f0c12-4dd0-4ab3-831a-7142aec1b71a.jsonl
180d093c-a5a9-4e92-a78a-5789af97e576.jsonl
1953e478-e02e-4591-a3b9-1a3d2e014eec.jsonl
198f8caf-8005-4387-bf2d-8ed01780b02b.jsonl
1a3cd4d0-93ee-4bf6-87f0-36b7871cc577.jsonl
1a486b0a-18a4-4cbf-90e8-8cc168d24bdb.jsonl
1c1afff5-3786-46df-95e2-e18c53f7637a.jsonl
1c92d5d3-78d6-49d6-b647-934e9fc3152c.jsonl
1d4026cc-e00e-4df4-ae2a-43780e48882b.jsonl
1d553555-44fe-4ff0-b931-57057f2d3d5b.jsonl
1d7f5b0c-8f31-4570-88b0-994b0aceb215.jsonl
1d933ab8-6cac-47fa-8864-9b6f23e2fbf0.jsonl
1df0e1c9-0b9e-4292-bfca-549c364c5752.jsonl
1e4485bb-310e-48ae-96d1-a94012d8335c.jsonl
1f64f4ea-b622-482e-b9e1-f52ab2db61f2.jsonl
206d2002-b8a8-44f6-acc1-683a5679013b.jsonl
2197c843-b629-42e7-a091-995e8d555bac.jsonl
224907ab-521a-4ae4-86a6-9cac211a9edd.jsonl
22d8022c-2163-47d6-8b92-4f90781cb92f.jsonl
230f7655-e27c-42d8-915d-2ad2f1850a54.jsonl
2479b2e9-4dcf-473f-bddf-46427fa85d4d.jsonl
2529d03c-3358-4007-a503-58497d602369.jsonl
26f41c84-1e0c-4477-8654-72a41a90405b.jsonl
2771dd1b-b368-4149-afa8-6306912ca6ea.jsonl
282bfbb2-f81e-4b33-8acb-c96711935f79.jsonl
29851e36-e596-4ffc-bcfc-7996b013798c.jsonl
2b504c84-720a-4c35-9044-66daced7d56c.jsonl
2e8ffdbc-13ad-46dd-af90-962aadc7dc1d.jsonl
2f6dd7e1-ed2f-48d2-8c47-b0c53ca0c5d0.jsonl
3016db14-ec24-472d-bce3-bf3d32c22529.jsonl
31111eed-10b8-4f26-994c-20879f189f54.jsonl
31875696-1a4f-411f-969d-e4228e601f20.jsonl
3208ac5c-7af2-4d4d-94b5-d026bad09c0d.jsonl
3347143a-a482-49bd-9717-8d329508491e.jsonl
33c3986a-5f4a-44a3-a78a-d23ebc78c655.jsonl
340d842a-591d-45e4-899a-5a8eb3700736.jsonl
34972c35-a57c-4c04-800b-69f90e1fa496.jsonl
352e5e19-c5a4-4823-80c0-57c7a50ae9d2.jsonl
37d3d914-90f5-4b39-994b-bce5aad2b54d.jsonl
38ed3628-1d4e-4f48-985a-c8a1cd1b7544.jsonl
397996d9-4854-4129-a3c8-8c63a4f484f3.jsonl
3b07f41f-d808-4551-88fb-52c83721b551.jsonl
3c14411e-fa25-4f7f-91aa-91e9df6b3316.jsonl
3c438f94-39aa-4e9f-b313-a6f4e04f14b1.jsonl
3e1c4089-3c75-427b-8c37-96c56aa41807.jsonl
3e24c2d4-e1ad-405b-afd7-7431683aaa38.jsonl
3e79ca28-6b1e-4481-81a7-7d82b1ca88ed.jsonl
3ef4b11f-40a5-4519-9a74-dfd3068fa968.jsonl
3fb35665-d0e7-48be-a95d-28f38af417a2.jsonl
41a8b92c-f527-4514-9593-2a1f91c542f5.jsonl
420ddd9f-ebcb-4548-bb54-191c643a245e.jsonl
42da9735-db74-4664-b1d7-b32d73bcc01f.jsonl
42dddfd6-666d-4d1b-ab23-63febf68b1ee.jsonl
432f2baa-334e-4b96-9878-6e7402e8a424.jsonl
43d1df48-5e32-4ed1-a354-0b011d2c06b8.jsonl
43db6be6-e0d7-4aac-b5af-499f3271405c.jsonl
441f04e1-3f4f-455a-85d7-5c002ddebfda.jsonl
442bbb0a-7589-4161-9def-4560c121436b.jsonl
45ed1553-a697-41ae-99f6-9a9c8681cfb4.jsonl
480a35ab-1ea5-48dc-9149-10a633133f76.jsonl
49fbeee8-7d7b-484a-adb8-07ddf5cf7137.jsonl
4a27ddee-8c49-4a1e-8c91-39c633abaf16.jsonl
4ab635cb-7350-46a9-baaf-7ed508064289.jsonl
4ad63848-a94f-47b2-ab61-bdc1de1363ce.jsonl
4c0919b6-7a5e-4cd2-9faf-683430ebd76a.jsonl
4c33ff1c-51bb-44d5-ad78-fe397ecd1a94.jsonl
4c7c281b-5a3d-4f04-a562-2b7fbbe2b4fa.jsonl
4d792a3d-3fe9-4d49-aa23-ad7716f2ba96.jsonl
53622e1b-073f-4fdc-bcc7-465acd33b29b.jsonl
561314b0-9129-4222-95c7-015db18cc41d.jsonl
56965cfd-076c-4111-abcd-2148f1136ce8.jsonl
56a17d4a-564b-4772-914b-fa71104e43c0.jsonl
56a29b5c-9cd8-452c-b461-c9bead2c6244.jsonl
5828ee6f-5d10-4364-820e-bc9564fb9696.jsonl
59b82846-4269-4253-9b6f-3cd9f244e6d5.jsonl
59baf5aa-0068-46d6-bcfe-ddef87c0f7ac.jsonl
60dc70e8-93d8-44b4-9f85-5e04ee2dde27.jsonl
60e7e957-fbbc-4fae-975c-a96f9001446c.jsonl
615e0a1e-313e-44c3-a5b0-1d4762373126.jsonl
63e2e986-8f7e-4c52-a73d-2c89ccdd3e07.jsonl
640797b2-e1db-4361-8429-6e74d5a711a8.jsonl
6433b8a0-df1b-44a0-8d0c-0df1277b4e09.jsonl
6635deea-4e6b-4f11-bf0c-f47cf4d4181d.jsonl
666bbe0a-e0a0-4512-8a37-89cefb2ea0df.jsonl
67195d4c-c20e-404d-a916-2c860758bd3e.jsonl
68f302b9-4c68-4821-bfe2-8566811c1889.jsonl
6ab33b56-ec38-4241-9164-5dd5b731c3c8.jsonl
6b6756e0-9c0a-4ba9-9051-36b181248085.jsonl
6c5798ff-0812-401c-bcb0-a2080bba8e96.jsonl
6e42e6eb-c055-4285-bfb6-dd32aeeed14b.jsonl
6e5fba94-292b-43af-9f48-694cebb6a335.jsonl
6ecbdf24-c0ee-4e87-9bab-95966f57d79c.jsonl
705f72e4-9a02-454e-b33a-9a545437b871.jsonl
70665a01-68e6-4cdd-8eb7-8ed0c7db6a5d.jsonl
7123d85e-e644-45e2-897b-ba8e0bc532aa.jsonl
714acdfa-4471-4354-baf0-f6ed23021eb1.jsonl
738c094e-c3be-4506-a02d-883da280d8fe.jsonl
746b3d92-40fa-4342-9166-04e5dbb22465.jsonl
7630a997-714f-4f60-9f07-b981b5bf7f9f.jsonl
7a410f60-aa38-45fa-8270-ba4ff29463bd.jsonl
7a92d29c-21b5-4ed6-ae11-e9b285059ccd.jsonl
7c53b90b-b104-4fa6-b112-c1d51e423b9c.jsonl
7d37675b-549b-4b6f-87bf-b4ab0d52f9ee.jsonl
7d5f8d55-c333-486c-be50-2a6c03e14a74.jsonl
7d7c8a26-d104-4fb6-b05c-eca30581a0e4.jsonl
7ddd6e1e-a773-4ced-ae5b-0a2669c9dd57.jsonl
7e4fd693-1839-4c37-9c36-440ef910e8fb.jsonl
7f266608-e087-4cad-9eed-86a89696c24e.jsonl
7f33faae-1e33-436b-89d7-2df0a9352718.jsonl
8112a767-7e7d-4e5b-8ed4-691a4992f019.jsonl
83ac6042-648c-49c3-9d0b-b3730bebcef4.jsonl
8432e23f-86a7-4e5b-8344-3f201e169a7c.jsonl
849f0fca-de06-44e0-b9b4-91a4e30373cc.jsonl
84af45e7-86b2-4437-a9a8-743685c158ec.jsonl
866289d1-8a7c-4776-976d-cd4c176dc251.jsonl
87232e8b-5e45-4cd8-9e03-a71f0ccbf37b.jsonl
88ccbfc7-37c3-4f27-bb6a-62cdf5e75d96.jsonl
890d1d1e-2d0d-4495-ac69-3768b36b85c5.jsonl
8a1f12fd-9ec2-4533-bdf2-68f1659067a1.jsonl
8b914916-7ae1-44ca-a230-78776b758daa.jsonl
8c1a061f-1809-4098-817e-adb0add09e3e.jsonl
8c390948-6d7d-4813-8ff7-964a1fd03ea4.jsonl
8ce5d6ea-2ec2-4c39-b5b7-b8eefce3730c.jsonl
8d093cab-8430-4128-89fd-18e88e2517a6.jsonl
8d345880-9a6c-4359-b5c0-559a86932199.jsonl
8dfcccb1-abb0-4ff3-a2b8-6f8d472b12d4.jsonl
93053f93-c614-4d23-9091-7d03ae025914.jsonl
93f501ee-cd44-44f7-ab9f-eb5de774a06b.jsonl
9448be3f-565a-4387-a2ae-b8c139b63883.jsonl
9529f1c5-ff58-4790-ad5e-b0a06714b268.jsonl
980169f2-5c1e-4ca7-a04a-5df0d7529e12.jsonl
984a09e3-f187-44ac-811f-111e2f7359dc.jsonl
987cd8e2-f36f-41b0-8c2a-382083db3281.jsonl
99c76951-3a12-4409-8932-0ded7e4839b4.jsonl
9cc63974-cbaf-4efb-86aa-9b98e757441f.jsonl
9d4d4a2c-af13-4ead-b0a1-4b20d33a4acd.jsonl
9ec5262d-a4e0-4ab5-9a2e-110608c1bdb1.jsonl
9fb9c006-c128-4fe9-b3b6-c8f3646785df.jsonl
a0c263fb-c5a7-48a1-bbf5-c0c066e4bd9b.jsonl
a0d4a587-e492-4a18-825d-26684ad23e12.jsonl
a1311490-5fc7-45b2-932a-4d136dfb05b3.jsonl
a1727480-bc39-4947-ad19-d6c5facdcc01.jsonl
a2045530-bda6-43c9-8692-b155d4cac751.jsonl
a334302c-11c5-403d-a8f5-15dd9acfea7b.jsonl
a347d1e5-19d8-45d1-9b22-b72548f1d9f0.jsonl
a696fa6e-a36a-4a6c-9dc1-95012d4f83ca.jsonl
a70f8a59-13fb-4ef6-bef5-7dca925f8171.jsonl
a7f0b341-683e-4cb6-aafe-a576ff809987.jsonl
a84f6186-e429-461f-8bc5-a1e9557476bb.jsonl
a8c0fc1c-1f1d-4d99-b493-71d57f2fd6cf.jsonl
a8e8b1e0-853b-491e-94ea-02b770756c3e.jsonl
a9a289c9-fe0d-4095-a1e3-384febcdbe56.jsonl
a9a8a4d9-2f78-47e5-8cb5-9722968709a7.jsonl
a9d87bd9-4dba-458c-89a9-12fe9fd7f8f6.jsonl
ac0d6b9f-df89-41ea-ab8e-3d3a2f74205d.jsonl
acd49e14-6686-42b7-99fd-66203d859266.jsonl
acfde68f-98e8-487a-a8f9-11dd37c6ea2c.jsonl
b28fe6ff-d024-4a3e-ab02-f12cd126513d.jsonl
b31e820f-e161-4053-9ff3-cf4c376a5e1b.jsonl
b3cccff8-e22d-4304-8dcf-d01d6ea0c1c5.jsonl
b64ab32b-c8a3-40b9-8698-f2be62b27121.jsonl
b6baabff-c107-4b40-bd03-23ec1f17100b.jsonl
bc28d6c7-7ce0-4310-b61b-83862495ee59.jsonl
be9c4074-de13-4f3b-8b8b-0cbd38c266b3.jsonl
bf340069-b1a2-4612-869a-475160438fc8.jsonl
c0c3699b-da06-4a9d-b1e5-0443f060bd3a.jsonl
c0fb1946-7a0e-4b5a-8c5e-03a29cf03b69.jsonl
c1f60172-37f0-4b1c-bd9d-40e8bdcf56a8.jsonl
c44f9a44-7c07-4fdf-bf81-3aab92b6b29f.jsonl
c78bcb5f-502c-4b30-b308-3cfd9410a1cb.jsonl
c82870b2-8a7c-45ce-8cfa-e9086b02b602.jsonl
c8f51d89-22c8-4155-bca9-4975fd19b12f.jsonl
c93b3714-0ab1-4d05-982f-3d10b7b25def.jsonl
cb074383-69a5-45e1-a6dd-dbf699797b99.jsonl
cb8e0783-fdbc-4c13-bbae-26a3ff554316.jsonl
cc5c0e30-351f-492f-ae67-c2770852992d.jsonl
ce1351b2-580a-4708-8043-8928fa3c796d.jsonl
cfbe98a7-4e39-41ac-8a96-634158f6a276.jsonl
cfea9e1d-386c-46b1-9bfd-86ff786adb1f.jsonl
d010ce65-fbc5-4699-8ac0-d3287acf43a7.jsonl
d048f4a6-ff21-4c51-b7d2-8e835db328eb.jsonl
d1d05cca-4edb-4abd-be25-c567d782d018.jsonl
d39dd842-bac4-44b1-a94e-833133b288cc.jsonl
d4848f1d-2a66-4f94-ba4f-da2e4beee703.jsonl
d5d80851-00f8-43e5-9c2f-35308a13b4dd.jsonl
d7765168-b996-4278-b919-c3ee9abe406b.jsonl
d8124248-a73c-42b0-b211-ba6bc24a6e8a.jsonl
d9cd0a06-a2c2-4783-815c-0a6dab51905c.jsonl
da29a8df-23de-4961-89a7-97e7f7103073.jsonl
da2a772f-f8bc-44cb-9d08-1025c7585a12.jsonl
da4997b2-6c61-486b-b954-242e387ecc35.jsonl
dac4d016-1f4d-4098-ba6f-125c50402157.jsonl
dace9c44-ab35-44b9-917c-936367e7072a.jsonl
df7a95f4-151d-406b-9b4f-ea5f8f907d4b.jsonl
e1be44c2-54df-41de-ad0a-b3124e74a667.jsonl
e225bdae-e064-42d2-b280-211a048de2aa.jsonl
e3158a01-55c3-4c73-a82f-8d50dec9eddd.jsonl
e40e683f-731f-4a6e-b842-cdca7357f17f.jsonl
e4d4259f-a42d-47f0-afda-bba1ff17a6d1.jsonl
e4fe808e-a41f-40bd-8376-709da033e9ca.jsonl
e640d4ce-29c9-4a53-a5a3-aa304e2c002b.jsonl
e66e2c42-b3ac-457b-8b39-69e794e596ad.jsonl
e92bd853-1770-4533-8730-0c798dfcac79.jsonl
e93890a6-3db8-4f7c-8df6-70c0a7bd017a.jsonl
e9dc0050-dc7b-40c5-8f40-61f041e929a7.jsonl
ea7c24e9-7646-4652-81ac-0b1ac8b6b300.jsonl
eab12a31-465a-4774-9c9e-948ebd6827a3.jsonl
ec81571f-51cc-4ee3-8adb-737ca5fb34bf.jsonl
ecd86da5-08f3-4d20-a642-7353145cc21d.jsonl
ee35970b-88df-49d7-b937-33b453fd2818.jsonl
eea4f3d0-6a05-43b9-a662-38858fc49a92.jsonl
ef3305f1-5c9b-4bcc-8bff-629b3cae4027.jsonl
efdbf138-7c28-4117-9d67-eb21daaebcbf.jsonl
f07e1661-8380-4ac2-bb57-c5809b0d0411.jsonl
f0983b92-5bea-4653-8539-6a711d680bf8.jsonl
f12f4c4d-11c2-4ce2-a538-615916218644.jsonl
f2400045-d341-4b5a-aafa-920efdf9f264.jsonl
f3add73f-aad7-4b2b-bcb6-256578c3029d.jsonl
f493ea34-31ee-494f-b770-92e89f7c8944.jsonl
f505969e-db1f-41ce-b20c-1fb3a7335180.jsonl
f542f6d8-3b53-43a7-998e-8cfec4afd69a.jsonl
f6365fd7-e11a-4c7e-91d1-d6f56b64b42e.jsonl
f667e9a3-4dd7-4729-b143-053b7c3ce138.jsonl
f72f16af-f7c2-4951-aec8-8e1bd885c4dd.jsonl
f7673266-47b2-403d-b86b-f98d9ba56f6b.jsonl
f79a0d97-f51a-4bb8-b021-8cc69bc13bf2.jsonl
f7d149db-4e95-4442-b648-8e240aa21fe8.jsonl
f834957a-a450-41b9-9525-719ad5920ddf.jsonl
f8fc33c3-631b-4c02-b02c-746c479d9b3c.jsonl
f92e1c43-4318-42d7-bf2f-f9c135aa4f25.jsonl
f9bcf3fd-aa84-4d59-9622-4704e8df00f9.jsonl
fc262de2-48bb-44d4-8baf-3e3a1634d75d.jsonl
fda0f3af-b612-423f-8aaa-56b5f9f3f30c.jsonl
EOF
````

- [ ] **Step 2: Check.** Run `ls ~/.local/state/agent-board/metrics/baseline-transcripts | wc -l` → `258`, and `du -sh` of it → about 360M. Any `FAILED` line is reported to the lead with its name (a file pruned in the meantime).

- [ ] **Step 3: No commit** (nothing in the repo changes). Report the count.

### Task 2: metrics_k2.py, the K2 logic and its tests

**Goal:** Create `board/metrics_k2.py` (difficulty, user-turn filter, engine inbox scoring, add-one ratio, permutation test, veto, verdict, fix-commit counting, CI rounds, `evaluate`, `render`) with its count and stats tests.

**Files:**
- Create: `board/metrics_k2.py`
- Create: `board/tests/test_metrics_k2_count.py`
- Create: `board/tests/test_metrics_k2_stats.py`

**Acceptance Criteria:**
- [ ] `python3 -I -B -m unittest discover -s board/tests -p 'test_metrics_k2_*.py'` runs 22 tests, all OK
- [ ] a user turn is a typed or Discord-relayed turn: tool results, hook injections, `<teammate-message`, meta and sidechain lines are not
- [ ] a `message` inbox row and the transcript turn carrying the same Discord message id count once
- [ ] a `signal` row with `payload.note == "from Discord"` is not counted; `enqueue`, `worker`, `timer`, `schedule` and `lead` rows never are
- [ ] a zero intervention count is a value (the add-one ratio of `[0]` and `[0]` is 1.0)
- [ ] veto needs the challenger share above 1.5x the baseline share and at least 2 challenger specs hit; an unscored `post_fixes` (null) is left out of its category and named
- [ ] verdict rule 2 needs at least 8 challenger specs; cost over 1.5 blocks `replace` but never gives `kill or adjust`

**Verify:** `python3 -I -B -m unittest discover -s board/tests -p 'test_metrics_k2_*.py'` → OK

- [ ] **Step 1: Create the two test files** with exactly this content.

`board/tests/test_metrics_k2_count.py`:

````python
import json, sqlite3, sys, tempfile, unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import metrics_k2 as k2  # noqa: E402


def line(ts, content, **kw):
    d = {"type": "user", "timestamp": ts, "message": {"role": "user", "content": content}}
    d.update(kw)
    return json.dumps(d, separators=(",", ":"))


class Difficulty(unittest.TestCase):
    PLAN = "- Create: `board/a.py`\n- Modify: `board/b.py:10-20`\n- Modify: `board/a.py`\n- Create: `docs/superpowers/x.md`\n- Test: `board/tests/t.py`\n"

    def test_heads_and_weights(self):
        d = k2.difficulty({"mechanical": 2, "standard": 1, "frontier": 1}, self.PLAN, ["z.py"])
        self.assertEqual(d, {"files_new": 1, "files_modified": 1, "difficulty": 2 * 1 + 3 + 8 + 2 * 1 + 1})

    def test_no_heads_counts_declared_as_modified(self):   # mutation: drop the fallback -> files_modified 0, fails
        d = k2.difficulty({"standard": 2}, "no heads here", ["a.py", "b.py", "c.py"])
        self.assertEqual(d, {"files_new": 0, "files_modified": 3, "difficulty": 6 + 3})

    def test_unspecified_tier_weighs_as_standard(self):
        self.assertEqual(k2.difficulty({"unspecified": 1}, "", [])["difficulty"], 3)


class Turns(unittest.TestCase):
    def test_filter(self):
        ok = [line("2026-11-20T10:00:00Z", "please do X"),
              line("2026-11-20T10:01:00Z", [{"type": "text", "text": '<channel source="discord" message_id="9">hi</channel>'}])]
        no = [line("2026-11-20T10:02:00Z", [{"type": "tool_result", "tool_use_id": "t", "content": "x"}]),
              line("2026-11-20T10:03:00Z", "<system-reminder>x</system-reminder>"),
              line("2026-11-20T10:04:00Z", '<teammate-message teammate_id="a">x</teammate-message>'),
              line("2026-11-20T10:05:00Z", "meta", isMeta=True), line("2026-11-20T10:06:00Z", "side", isSidechain=True),
              line("2026-11-20T10:07:00Z", "   "), line("2026-11-20T10:08:00Z", "<command-name>/clear</command-name>")]
        got = [k2.user_turn_text(json.loads(x)) for x in ok + no]
        self.assertEqual([g is not None for g in got], [True, True] + [False] * len(no))   # mutation: drop the INJECTED check -> fails

    def test_read_turns_skips_subagents_and_sorts(self):
        with tempfile.TemporaryDirectory() as t:
            t = Path(t)
            (t / "subagents").mkdir()
            (t / "a.jsonl").write_text(line("2026-11-20T10:02:00Z", "b") + "\n" + line("2026-11-20T10:01:00Z", "a") + "\nnot json\n")
            (t / "subagents" / "s.jsonl").write_text(line("2026-11-20T10:03:00Z", "sub") + "\n")
            got = k2.read_turns([t])
        self.assertEqual([x[1] for x in got], ["a", "b"])

    def test_turn_matches(self):
        self.assertTrue(k2.turn_matches('<channel message_id="77">go</channel>', {"message_id": "77", "text": "zzz"}))
        self.assertTrue(k2.turn_matches("go on please", {"message_id": "", "text": "go on"}))
        self.assertFalse(k2.turn_matches("other", {"message_id": "77", "text": "go on"}))


def mkdb(path, rows, jobs=()):
    c = sqlite3.connect(path)
    c.execute("create table inbox(id integer primary key, source text, source_id text, spec text, job text, kind text, payload text, received_at real)")
    c.execute("create table jobs(id text, spec text, needs_you_total real)")
    for i, (spec, src, kind, pl, at) in enumerate(rows):
        c.execute("insert into inbox(source,source_id,spec,kind,payload,received_at) values(?,?,?,?,?,?)", (src, str(i), spec, kind, json.dumps(pl), at))
    for spec, w in jobs:
        c.execute("insert into jobs values('j',?,?)", (spec, w))
    c.commit()
    c.close()


class Score(unittest.TestCase):
    def test_engine_rows_and_dedupe(self):
        with tempfile.TemporaryDirectory() as t:
            db = Path(t) / "e.sqlite"
            mkdb(db, [("A", "button", "tap", {}, 15), ("A", "approval", "hold", {}, 16), (None, "user", "message", {"text": "go", "message_id": "m1"}, 17),
                      ("A", "user", "signal", {"note": "from Discord", "answer": "approve"}, 18),   # the tap above, not counted
                      ("A", "user", "signal", {"answer": "approve", "note": "user: ok"}, 19), ("A", "user", "signal", {}, 20),
                      ("A", "user", "done", {}, 21), ("A", "worker", "status", {}, 22), ("A", "user", "enqueue", {}, 23),
                      (None, "user", "pause", {}, 500)],
                 jobs=[("A", 40.0), ("A", 2.0)])
            rows, waits = k2.read_inbox(db), k2.read_waits(db)
        turns = [(17.5, '<channel message_id="m1">go</channel>'), (30, "typed"), (900, "far away")]
        per, over = k2.score_attention({"A": (10, 100)}, turns, rows, waits)
        self.assertEqual({k: per["A"][k] for k in ("answer", "hold", "message", "nudge", "rescue", "user_turns", "total", "user_wait_s")},
                         {"answer": 2, "hold": 1, "message": 1, "nudge": 1, "rescue": 1, "user_turns": 1, "total": 7, "user_wait_s": 42})
        self.assertEqual((over["nudge"], over["user_turns"]), (1, 1))   # the pause at 500 and the turn at 900 fall outside every window

    def test_baseline_has_only_turns(self):
        per, over = k2.score_attention({"A": (0, 10), "B": (5, 20)}, [(3, "w"), (7, "x"), (15, "y")], [], engine=False)
        # 7 lies in both windows: the one that started later (B) takes it
        self.assertEqual(per, {"A": {"user_turns": 1, "total": 1}, "B": {"user_turns": 2, "total": 2}})

    def test_missing_db(self):
        self.assertEqual((k2.read_inbox("/nonexistent/x.sqlite"), k2.read_waits("/nonexistent/x.sqlite")), ([], {}))


if __name__ == "__main__":
    unittest.main()
````

`board/tests/test_metrics_k2_stats.py`:

````python
import sys, unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import metrics_k2 as k2  # noqa: E402


def run(i, total, tokens=1000, diff=10, batch="b1", **kw):
    d = {"spec": f"s{i}", "batch": batch, "outcome": "merged", "tokens": {"total": tokens}, "difficulty": diff,
         "interventions": {"total": total}, "ready_at": "2026-12-01T00:00:00Z", "ended_at": "2026-12-01T02:00:00Z"}
    d.update(kw)
    return d


class Stats(unittest.TestCase):
    def test_addone_ratio(self):
        self.assertAlmostEqual(k2.addone_ratio([0, 0], [1, 3]), 1 / 3)

    def test_zero_is_a_value(self):
        self.assertAlmostEqual(k2.addone_ratio([0], [0]), 1.0)

    def test_perm_exact_and_sampled(self):
        p, mode = k2.mean_diff_p([0, 0, 0], [4, 5, 6, 7])
        self.assertEqual((mode, round(p, 4)), ("exact", round(1 / 35, 4)))
        p, mode = k2.mean_diff_p([0] * 12, [5] * 12)
        self.assertEqual(mode, "sampled")
        self.assertEqual(k2.mean_diff_p([0] * 12, [5] * 12), (p, mode))   # fixed seed
        self.assertLess(p, 0.01)


class Veto(unittest.TestCase):
    def test_share_over_one_and_a_half_with_two_hits(self):
        chal = [run(i, 0, post_fixes=1 if i < 2 else 0) for i in range(6)]
        base = [run(i, 0, post_fixes=0) for i in range(10)] + [run(11, 0, post_fixes=1)]
        holds, lines = k2.veto(chal, base)
        self.assertTrue(holds)
        self.assertIn("post-merge fixes: challenger 2/6", lines[1])

    def test_one_hit_never_vetoes(self):   # mutation: change `hc >= 2` to `hc >= 1` -> fails
        holds, _ = k2.veto([run(i, 0, post_fixes=1 if i == 0 else 0) for i in range(6)], [run(i, 0, post_fixes=0) for i in range(6)])
        self.assertFalse(holds)

    def test_unscored_post_fixes_are_left_out_and_named(self):
        holds, lines = k2.veto([run(i, 0, post_fixes=None) for i in range(4)], [run(i, 0, post_fixes=0) for i in range(4)])
        self.assertFalse(holds)
        self.assertIn("unscored 4 challenger", lines[1])

    def test_failed_specs_and_fix_waves(self):
        chal = [run(i, 0, outcome="failed", fix_wave=True) for i in range(3)] + [run(9, 0)]
        holds, lines = k2.veto(chal, [run(i, 0) for i in range(8)])
        self.assertTrue(holds)
        self.assertIn("over", lines[0])
        self.assertIn("over", lines[2])


class Verdict(unittest.TestCase):
    def v(self, **kw):
        a = dict(n=8, inc_n=8, inc_batches=2, idx_b=0.5, p_b=0.01, idx_a=1.0, vetoed=False)
        a.update(kw)
        return k2.verdict(**a)

    def test_rules_in_order(self):
        self.assertEqual(self.v(n=3), "too early")
        self.assertEqual(self.v(), "replace")
        self.assertEqual(self.v(idx_b=1.2), "kill or adjust")
        self.assertEqual(self.v(vetoed=True), "kill or adjust")
        self.assertEqual(self.v(idx_a=2.0), "continue")           # cost over 1.5 blocks replace, never kills
        self.assertEqual(self.v(idx_a=2.0, n=16, inc_n=16), "weak evidence")
        self.assertEqual(self.v(inc_batches=1), "continue")
        self.assertEqual(self.v(p_b=0.2), "continue")
        self.assertEqual(self.v(n=7, inc_n=7, idx_b=1.2), "continue")   # mutation: change `n >= 8` in rule 2 to `n >= 4` -> fails


class Evaluate(unittest.TestCase):
    def test_end_to_end_and_render(self):
        base = [run(i, 3, tokens=1000, diff=10, batch="base") for i in range(6)]
        chal = [run(i, 1, tokens=1200, diff=10, batch="b1" if i % 2 else "b2", post_fixes=0) for i in range(8)]
        d = k2.evaluate(chal, base, {})
        self.assertEqual(d["verdict"], "replace")
        self.assertAlmostEqual(d["idx_b"], 2 / 4)
        self.assertAlmostEqual(d["idx_a"], 1.2)
        text = k2.render("engine-c2", d)
        self.assertIn("Verdict: replace", text)
        self.assertIn("Target interventions_per_spec (max 1.0): index 0.500", text)
        self.assertIn("Guardrail cost_per_point (max 1.5): index 1.200, met", text)
        self.assertIn("lead_time_h median 2.0 vs 2.0", text)

    def test_baseline_without_interventions_is_left_out_and_said(self):
        base = [run(i, 3, batch="base") for i in range(3)] + [run(9, None, batch="base", interventions=None)]
        d = k2.evaluate([run(1, 1)], base, {})
        self.assertEqual((d["n_b_index"], len(d["base"])), (3, 4))
        self.assertIn("3 in the interventions index (the headline has fewer baseline specs than the 4", k2.render("engine-c2", d))

    def test_failed_challenger_counts_toward_n_not_the_index(self):
        d = k2.evaluate([run(1, 1), run(2, 1, outcome="failed")], [run(3, 2, batch="base")], {})
        self.assertEqual((d["n"], d["n_c_index"]), (2, 1))

    def test_printed_lines_ci_defects_and_unscored_fixes(self):
        chal = [run(1, 1, ci_red_rounds=2, post_fixes=None), run(2, 1, ci_red_rounds=None, post_fixes=0)]
        defects = [{"spec": "s1", "date": "2026-12-05"}, {"spec": "s1", "date": "2026-12-30"}, {"spec": "other", "date": "2026-12-02"}]
        d = k2.evaluate(chal, [run(3, 2, batch="base")], {}, defects)
        self.assertEqual((d["ci_red"], d["ci_scored"], d["escaped"], d["unfixed"]), (2, 1, 1, ["s1"]))
        text = k2.render("engine-c2", d)
        self.assertIn("red CI rounds 2 over 1 scored challenger specs; escaped defects 1 (within 14 days)", text)
        self.assertIn("Left out of the post-merge fix numbers (under 7 days from the merge, or not yet passed): s1", text)

    def test_is_k2(self):
        self.assertTrue(k2.is_k2({"targets": [{"metric": "cost_per_point", "max": 1.5}]}))
        self.assertFalse(k2.is_k2({"targets": [{"metric": "tokens_per_task", "max": 1.0}]}))


if __name__ == "__main__":
    unittest.main()
````

- [ ] **Step 2: RED.** Run the Verify command. Expected: both files fail to import (`ModuleNotFoundError: No module named 'metrics_k2'`).

- [ ] **Step 3: Create `board/metrics_k2.py`** with exactly this content (it was run once against the tests above; the fix-commit and CI functions are tested in Task 5).

````python
"""K2 effectiveness measure (spec 2026-12-20-k2-effectiveness-measure-design): the user's attention per spec (B), the
quality veto (C) and cost per difficulty point (A). Pure functions over plain data; metrics.py reads the files and calls these."""
import itertools
import json
import math
import random
import re
import sqlite3
import statistics
from collections import Counter
from datetime import datetime
from pathlib import Path

WEIGHTS = {"mechanical": 1, "standard": 3, "frontier": 8}
NEW_W, MOD_W = 2, 1
KINDS = ("answer", "hold", "nudge", "rescue", "drop", "message")
USER_KINDS = ("message", "signal", "done", "drop", "pause", "resume", "stop")
INJECTED = ("<system-reminder", "<command-name>", "<command-message>", "<local-command", "<task-notification",
            "<teammate-message", "<user-prompt-submit-hook", "<bash-", "Caveat:", "[Request interrupted")
EXACT_MAX, SAMPLES = 200000, 20000
HEAD = re.compile(r"^- (Create|Modify):\s*`([^`]+)`", re.M)


def _epoch(s):
    try:
        return datetime.fromisoformat((s or "").replace("Z", "+00:00")).timestamp()
    except ValueError:
        return 0.0


# ---- A: difficulty ----------------------------------------------------------------------------------------------

def difficulty(tiers, plan_text, declared):
    """{"files_new", "files_modified", "difficulty"}: sum(weight[tier] * tasks) + 2 * new + modified. New and modified
    come from the plan's `- Create:` / `- Modify:` heads (docs/superpowers/ paths and `:12-30` line suffixes dropped);
    a plan with neither head counts every declared file as modified."""
    new, mod = set(), set()
    for kind, p in HEAD.findall(plan_text or ""):
        p = re.sub(r":\d[\d,\-]*$", "", p)
        if not p.startswith("docs/superpowers/"):
            (new if kind == "Create" else mod).add(p)
    if not new and not mod:
        mod = set(declared or [])
    mod -= new
    total = sum(WEIGHTS.get(t, WEIGHTS["standard"]) * n for t, n in (tiers or {}).items()) + NEW_W * len(new) + MOD_W * len(mod)
    return {"files_new": len(new), "files_modified": len(mod), "difficulty": total}


# ---- B: the user's turns (group 1) -------------------------------------------------------------------------------

def user_turn_text(d):
    """The text of a transcript line when it is a turn the user typed (a Discord message included), else None."""
    if not isinstance(d, dict) or d.get("type") != "user" or d.get("isMeta") or d.get("isSidechain") or d.get("agentName"):
        return None
    c = (d.get("message") or {}).get("content")
    if isinstance(c, list):
        if any(isinstance(b, dict) and b.get("type") == "tool_result" for b in c):
            return None
        c = "".join(b.get("text", "") for b in c if isinstance(b, dict) and b.get("type") == "text")
    if not isinstance(c, str) or not c.strip() or c.lstrip().startswith(INJECTED):
        return None
    return c


def read_turns(dirs, since=0.0):
    """[(epoch, text)] of every user turn in the lead transcripts under `dirs` (subagents/ left out); a file last written
    before `since` cannot hold a later turn and is not read."""
    out = []
    for d in dirs:
        for f in Path(d).rglob("*.jsonl"):
            if "subagents" in f.parts:
                continue
            try:
                if f.stat().st_mtime < since:
                    continue
                text = f.read_text()
            except OSError:
                continue
            for raw in text.splitlines():
                if '"type":"user"' not in raw:
                    continue
                try:
                    d = json.loads(raw)
                except ValueError:
                    continue
                t = user_turn_text(d)
                if t is not None:
                    out.append((_epoch(d.get("timestamp")), t))
    return sorted(out)


def oldest_ts(dirs):
    """Epoch of the earliest timestamp (first stamped line of each file) in the transcripts under `dirs`; None when none."""
    best = None
    for d in dirs:
        for f in Path(d).rglob("*.jsonl"):
            if "subagents" in f.parts:
                continue
            try:
                with open(f) as fh:
                    for raw in fh:
                        try:
                            ts = json.loads(raw).get("timestamp")
                        except ValueError:
                            continue
                        if ts:
                            e = _epoch(ts)
                            best = e if best is None else min(best, e)
                            break
            except OSError:
                continue
    return best


def turn_matches(text, payload):
    """True when a transcript turn is the desk message `payload` (a `message` inbox row): same Discord message id, else
    the row's text appears in the turn."""
    mid, body = str(payload.get("message_id") or ""), (payload.get("text") or "").strip()
    return bool((mid and mid in text) or (body and body in text))


# ---- B: the engine's rows (group 2) ------------------------------------------------------------------------------

def read_inbox(db_path):
    """[{"spec","source","kind","payload","at"}] of every inbox row, read-only; [] when there is no database."""
    p = Path(db_path)
    if not p.exists():
        return []
    conn = sqlite3.connect(f"file:{p}?mode=ro", uri=True)
    try:
        rows = conn.execute("select spec, source, kind, payload, received_at from inbox").fetchall()
        return [{"spec": s, "source": so, "kind": k, "payload": _payload(pl), "at": at} for s, so, k, pl, at in rows]
    finally:
        conn.close()


def read_specs(db_path):
    """The spec ids the engine database knows (a spec the engine ran has engine-side rows); set() without a database."""
    p = Path(db_path)
    if not p.exists():
        return set()
    conn = sqlite3.connect(f"file:{p}?mode=ro", uri=True)
    try:
        return {s for (s,) in conn.execute("select id from specs")}
    finally:
        conn.close()


def read_waits(db_path):
    """{spec: seconds a job of the spec waited on the user} from jobs.needs_you_total."""
    p = Path(db_path)
    if not p.exists():
        return {}
    conn = sqlite3.connect(f"file:{p}?mode=ro", uri=True)
    try:
        return {s: t or 0 for s, t in conn.execute("select spec, sum(needs_you_total) from jobs group by spec")}
    finally:
        conn.close()


def _payload(text):
    try:
        v = json.loads(text) if text else {}
    except ValueError:
        return {}
    return v if isinstance(v, dict) else {}


def classify(row):
    """The typed kind of a counted inbox row (one of KINDS), None when the row is not a user action."""
    s, k, pl = row["source"], row["kind"], row.get("payload") or {}
    if s == "button":
        return "answer"
    if s == "approval":
        return "hold"
    if s != "user" or k not in USER_KINDS:
        return None
    if k == "signal":
        return None if pl.get("note") == "from Discord" else ("answer" if "answer" in pl else "nudge")
    return {"message": "message", "done": "rescue", "drop": "drop"}.get(k, "nudge")


def window_owner(ts, windows):
    """The spec whose window holds `ts` (the one that started latest when several do), else None."""
    hit = [(lo, s) for s, (lo, hi) in windows.items() if lo <= ts <= hi]
    return max(hit)[1] if hit else None


def score_attention(windows, turns, rows, waits=None, engine=True):
    """({spec: interventions}, overhead). windows {spec: (lo, hi)}; turns from read_turns; rows from read_inbox.
    A row goes to its own spec when that spec has a window, else to the window holding its time, else to the overhead.
    A turn matching a `message` row is the same action and is dropped. interventions = {"user_turns", KINDS..., "total",
    "user_wait_s"}; on the baseline (engine False) only user_turns and total."""
    per = {s: {"user_turns": 0, **{k: 0 for k in KINDS}} for s in windows}
    over = {"user_turns": 0, **{k: 0 for k in KINDS}}
    msgs = []
    if engine:
        for r in rows:
            kind = classify(r)
            if kind is None:
                continue
            spec = r["spec"] if r["spec"] in windows else window_owner(r["at"], windows)
            (per[spec] if spec else over)[kind] += 1
            if kind == "message":
                msgs.append(r["payload"])
    for ts, text in turns:
        if any(turn_matches(text, m) for m in msgs):
            continue
        spec = window_owner(ts, windows)
        (per[spec] if spec else over)["user_turns"] += 1
    for s, d in per.items():
        d["total"] = d["user_turns"] + sum(d[k] for k in KINDS)
        if engine:
            d["user_wait_s"] = int((waits or {}).get(s, 0))
        else:
            for k in KINDS:
                del d[k]
    return per, over


# ---- statistics --------------------------------------------------------------------------------------------------

def addone_ratio(ch, base):
    """(mean(ch) + 1) / (mean(base) + 1)."""
    return (statistics.fmean(ch) + 1) / (statistics.fmean(base) + 1)


def mean_diff_p(ch, base):
    """One-sided permutation test, statistic mean(ch) - mean(base); p = share of splits with a statistic <= observed
    (lower is better). Exact when comb(n+m, m) <= 200000, else 20,000 splits from random.Random(0). -> (p, mode)."""
    vals = list(ch) + list(base)
    m, n, total = len(ch), len(base), sum(vals)
    obs = sum(vals[:m]) / m - sum(vals[m:]) / n

    def stat(idx):
        s = sum(vals[i] for i in idx)
        return s / m - (total - s) / n
    if math.comb(m + n, m) <= EXACT_MAX:
        splits = list(itertools.combinations(range(m + n), m))
        return sum(stat(i) <= obs + 1e-12 for i in splits) / len(splits), "exact"
    rng = random.Random(0)
    return sum(stat(rng.sample(range(m + n), m)) <= obs + 1e-12 for _ in range(SAMPLES)) / SAMPLES, "sampled"


# ---- C: the quality veto -----------------------------------------------------------------------------------------

CATEGORIES = (("failed specs", lambda r: r.get("outcome") == "failed"),
              ("post-merge fixes", lambda r: (r.get("post_fixes") or 0) > 0 if r.get("post_fixes") is not None else None),
              ("fix waves", lambda r: bool(r.get("fix_wave"))))


def veto(chal, base):
    """(holds, lines): per category the share of scored specs with one or more events; it vetoes when the challenger's
    share is above 1.5x the baseline's and at least 2 challenger specs are hit. A spec a category cannot score
    (post_fixes null) is left out of that category and counted in its line."""
    holds, lines = False, []
    for name, pred in CATEGORIES:
        def share(rs):
            scored = [pred(r) for r in rs if pred(r) is not None]
            return sum(scored), len(scored), len(rs) - len(scored)
        hc, nc, uc = share(chal)
        hb, nb, ub = share(base)
        sc, sb = (hc / nc if nc else 0.0), (hb / nb if nb else 0.0)
        over = hc >= 2 and sc > 1.5 * sb
        holds = holds or over
        lines.append(f"{name}: challenger {hc}/{nc} ({sc:.2f}), baseline {hb}/{nb} ({sb:.2f}), limit 1.5x and 2 hit "
                     f"{'over' if over else 'ok'}" + (f"; unscored {uc} challenger, {ub} baseline" if uc or ub else ""))
    return holds, lines


# ---- the verdict -------------------------------------------------------------------------------------------------

def verdict(n, inc_n, inc_batches, idx_b, p_b, idx_a, vetoed):
    """The first rule that applies (spec section "The new gate rule"): n challenger specs, inc_n of them in the index."""
    if n < 4:
        return "too early"
    if n >= 8 and ((idx_b is not None and idx_b > 1.0) or vetoed):
        return "kill or adjust"
    if (inc_n >= 8 and inc_batches >= 2 and idx_b is not None and idx_b <= 1.0 and p_b is not None and p_b < 0.10
            and idx_a is not None and idx_a <= 1.5 and not vetoed):
        return "replace"
    return "weak evidence" if n >= 16 else "continue"


# ---- C: fix commits after the merge, and CI rounds ---------------------------------------------------------------

FIX = re.compile(r"^fix(\([^)]*\))?!?:")
HOT_MIN, FIX_DAYS = 5, 7


def hot_files(runs):
    """Files in the touched_list of HOT_MIN or more of the measured runs."""
    c = Counter(f for r in runs for f in set(r.get("touched_list") or []))
    return {f for f, n in c.items() if n >= HOT_MIN}


def fixes_after(git, merge_sha, merge_ct, base="main"):
    """[(sha, subject, files)] of the non-merge `fix` commits reachable from `base` but not from the merge, committed
    within FIX_DAYS of it. `git(*args)` returns stdout."""
    out = []
    for l in git("log", f"{merge_sha}..{base}", "--no-merges", "--format=%H%x09%ct%x09%s").splitlines():
        sha, ct, subject = l.split("\t", 2)
        if int(ct) <= merge_ct + FIX_DAYS * 86400 and FIX.match(subject):
            out.append((sha, subject, git("show", "--name-only", "--format=", sha).split()))
    return out


def count_post_fixes(fixes, touched, hot, others):
    """Fix commits that count for a spec: not in `others` (shas on another measured spec's branch) and at least half
    of their files in the spec's touched list, hot files not counting toward the half."""
    t = set(touched or []) - set(hot)
    return sum(1 for sha, _, files in fixes if sha not in others and files and 2 * sum(f in t for f in files) >= len(files))


def ci_red_rounds(branch, gh):
    """Failed pull_request workflow runs of `branch`. `gh(*args)` returns the JSON text of `gh run list --json`. None
    for no branch, a gh failure, or no pull_request run (a spec merged without a PR has no CI rounds)."""
    if not branch:
        return None
    try:
        runs = json.loads(gh("run", "list", "--branch", branch, "--event", "pull_request", "--limit", "100", "--json", "conclusion"))
    except (ValueError, OSError, RuntimeError):
        return None
    return sum(1 for r in runs if r.get("conclusion") == "failure") if runs else None


# ---- compare: the engine-c2 evaluation ---------------------------------------------------------------------------

K2_METRICS = ("interventions_per_spec", "cost_per_point")


def is_k2(conf):
    return any(t.get("metric") in K2_METRICS for t in (conf or {}).get("targets") or [])


def _total(r):
    i = r.get("interventions")
    return i.get("total") if isinstance(i, dict) and isinstance(i.get("total"), (int, float)) else None


def _per_point(r):
    t, d = _total(r), r.get("difficulty")
    return t / d if t is not None and d else None


def _cost(r):
    tot, d = (r.get("tokens") or {}).get("total"), r.get("difficulty")
    return tot / d if tot and d else None


def lead_time_h(r):
    a, b = _epoch(r.get("ready_at")), _epoch(r.get("ended_at"))
    return (b - a) / 3600 if a and b and b >= a else None


def _med(vs):
    vs = [v for v in vs if v is not None]
    return statistics.median(vs) if vs else None


def escaped_defects(chal, defects):
    """Hand-written `defect` lines within 14 days of the end of a challenger spec they name (they have no baseline data)."""
    ends = {r["spec"]: _epoch(r.get("ended_at")) for r in chal if r.get("ended_at")}
    n = 0
    for d in defects:
        if d.get("spec") in ends and d.get("date"):
            n += 0 <= (_epoch(d["date"] + "T00:00:00+00:00") - ends[d["spec"]]) / 86400 <= 14
    return int(n)


def evaluate(chal, base, conf, defects=()):
    """The engine-c2 numbers from the last run line per spec of each side. chal/base: run dicts. Returns a dict
    with verdict, indexes, veto and the lines `render` prints."""
    inc_c = [r for r in chal if r.get("outcome") not in ("failed", "kept")]
    inc_b = [r for r in base if r.get("outcome") not in ("failed", "kept")]
    bc, bb = [_total(r) for r in inc_c if _total(r) is not None], [_total(r) for r in inc_b if _total(r) is not None]
    out = {"chal": chal, "base": base, "inc_c": inc_c, "inc_b": inc_b, "n": len(chal), "n_b_index": len(bb), "n_c_index": len(bc),
           "batches": len({r.get("batch") for r in inc_c}), "idx_b": None, "p_b": None, "mode": None, "idx_pp": None,
           "idx_a": None, "mean_c": None, "mean_b": None}
    if bc and bb:
        out["idx_b"], (out["p_b"], out["mode"]) = addone_ratio(bc, bb), mean_diff_p(bc, bb)
        out["mean_c"], out["mean_b"] = statistics.fmean(bc), statistics.fmean(bb)
    pc, pb = [v for v in map(_per_point, inc_c) if v is not None], [v for v in map(_per_point, inc_b) if v is not None]
    if pc and pb and statistics.fmean(pb):
        out["idx_pp"] = statistics.fmean(pc) / statistics.fmean(pb)
    cc, cb = _med([_cost(r) for r in inc_c]), _med([_cost(r) for r in inc_b])
    if cc is not None and cb:
        out["idx_a"] = cc / cb
    out["veto"], out["veto_lines"] = veto(chal, base)
    out["verdict"] = verdict(len(chal), len(bc), len({r.get("batch") for r in inc_c if _total(r) is not None}), out["idx_b"],
                             out["p_b"], out["idx_a"], out["veto"])
    scored = [r["ci_red_rounds"] for r in chal if r.get("ci_red_rounds") is not None]
    out["ci_red"], out["ci_scored"], out["escaped"] = sum(scored), len(scored), escaped_defects(chal, defects)
    out["unfixed"] = [r["spec"] for r in chal if r.get("outcome") in ("merged", "mr") and r.get("post_fixes") is None]
    out["lead_c"], out["lead_b"] = _med([lead_time_h(r) for r in inc_c]), _med([lead_time_h(r) for r in inc_b])
    return out


def render(config, d, overhead=None):
    f = lambda v, n=3: "-" if v is None else f"{v:.{n}f}"
    out = [f"compare {config} (K2: the user's attention per merged spec)", f"Verdict: {d['verdict']}", "",
           f"Challenger specs: {d['n']} over {d['batches']} batches; {d['n_c_index']} in the interventions index",
           f"Baseline specs: {len(d['base'])}; {d['n_b_index']} in the interventions index (the headline has fewer baseline "
           f"specs than the {len(d['base'])} recorded: the rest have no user_turns)"]
    t = f"Target interventions_per_spec (max 1.0): index {f(d['idx_b'])}, mean {f(d['mean_c'], 2)} vs {f(d['mean_b'], 2)}"
    if d["p_b"] is not None:
        t += f", p {d['p_b']:.4f} ({d['mode']})"
    out.append(t + f", {'met' if d['idx_b'] is not None and d['idx_b'] <= 1.0 else 'not met'}")
    out.append(f"Guardrail cost_per_point (max 1.5): index {f(d['idx_a'])}, "
               f"{'met' if d['idx_a'] is not None and d['idx_a'] <= 1.5 else 'not met'}")
    out.append(f"Printed, no target: interventions_per_point ratio of means {f(d['idx_pp'])}; lead_time_h median "
               f"{f(d['lead_c'], 1)} vs {f(d['lead_b'], 1)}")
    rec = lambda rs, k: _med([r.get(k) for r in rs])
    out.append("Recorded counts, median challenger vs baseline (all baseline specs, with or without user_turns): "
               + ", ".join(f"{k} {f(rec(d['inc_c'], k), 1)} vs {f(rec(d['inc_b'], k), 1)}" for k in ("questions", "handoffs", "rulings", "parked")))
    if overhead:
        out.append("Overhead (turns and rows outside every spec window, not counted): " + ", ".join(f"{k} {v}" for k, v in overhead.items()))
    out.append(f"Printed, not in the veto (no baseline data): red CI rounds {d['ci_red']} over {d['ci_scored']} scored challenger specs; "
               f"escaped defects {d['escaped']} (within 14 days)")
    if d["unfixed"]:
        out.append("Left out of the post-merge fix numbers (under 7 days from the merge, or not yet passed): " + ", ".join(d["unfixed"]))
    out.append("Quality veto: " + ("holds" if d["veto"] else "does not hold"))
    out += ["  " + l for l in d["veto_lines"]]
    if d["verdict"] == "weak evidence":
        b_ok = d["idx_b"] is not None and d["idx_b"] <= 1.0
        a_ok = d["idx_a"] is not None and d["idx_a"] <= 1.5
        out.append("The evidence is weak: interventions index is on the " + ("right" if b_ok else "wrong") + " side of 1.0, cost index on the "
                   + ("right" if a_ok else "wrong") + " side of 1.5." + (" B and A disagree: a matched pair (D) is the next step." if b_ok != a_ok else "")
                   + " The user decides.")
    out.append("Per spec in the interventions index (interventions, difficulty, tokens per point, lead time h):")
    for tag, rs in (("challenger", d["inc_c"]), ("baseline", d["inc_b"])):
        for r in (r for r in rs if _total(r) is not None):
            out.append(f"- {tag} {r['spec']}: {_total(r) if _total(r) is not None else '-'}, {r.get('difficulty') or '-'}, "
                       f"{f(_cost(r), 0)}, {f(lead_time_h(r), 1)}")
    return "\n".join(out)
````

- [ ] **Step 4: GREEN.** Run the Verify command. Expected: `Ran 22 tests ... OK`.

- [ ] **Step 5: Mutation check (once each, report the failing test, then revert the edit).** (a) In `user_turn_text` replace `c.lstrip().startswith(INJECTED)` with `False`: `test_filter` fails. (b) In `difficulty` delete the line `mod = set(declared or [])`: `test_no_heads_counts_declared_as_modified` fails. (c) In `veto` change `hc >= 2` to `hc >= 1`: `test_one_hit_never_vetoes` fails. (d) In `verdict` change the rule-2 `n >= 8` to `n >= 4`: `test_rules_in_order` fails. (e) In `score_attention` change `if any(turn_matches(text, m) for m in msgs):` to `if False:`: `test_engine_rows_and_dedupe` fails. (f) In `classify` change `pl.get("note") == "from Discord"` to `False`: the same test fails. Delete bytecode (`find board -name __pycache__ -prune -exec rm -rf {} +`) between runs: an edit of the same size inside one second keeps a stale `.pyc`.

- [ ] **Step 6: Commit** the three files, path-scoped: `git add board/metrics_k2.py board/tests/test_metrics_k2_count.py board/tests/test_metrics_k2_stats.py`, then `git commit -m "feat(metrics): K2 attention, difficulty and verdict logic" -- <the three paths>`; end the message with the attribution trailer your harness specifies.

### Task 3: record writes the K2 fields on the run line

**Goal:** Make `metrics record` add `files_new`, `files_modified`, `difficulty`, `user_turns`, `interventions` (an object) and `approved_at` to the run line, and one `k2_overhead` line per batch, from the lead transcripts and the engine database.

**Files:**
- Modify: `board/metrics.py`
- Create: `board/tests/test_metrics_k2_record.py`
- Read: `board/metrics_k2.py`

**Acceptance Criteria:**
- [ ] `python3 -I -B -m unittest discover -s board/tests -p 'test_metrics_k2_record.py'` runs 5 tests, all OK
- [ ] a baseline spec (not in the engine database `specs` table) gets `interventions` = `{"user_turns": n, "total": n}`; an engine spec also gets `answer`, `hold`, `nudge`, `rescue`, `drop`, `message`, `total` and `user_wait_s`
- [ ] a spec window is the run line `started_at` to `ended_at`, not minus parked time; a turn or null-spec row in two windows goes to the later start; one in none goes to the batch `k2_overhead` line
- [ ] a missing transcript directory leaves `user_turns` and `interventions` null and names them in `missing`; any error in the K2 part gives nulls and one stderr line, never a failed record
- [ ] existing run-line fields, `engine-c1` records and `metrics backfill` output are unchanged except for the new keys

**Verify:** `python3 -I -B -m unittest discover -s board/tests -p 'test_metrics_k2_record.py'` → OK

- [ ] **Step 1: Create `board/tests/test_metrics_k2_record.py`** with exactly this content (it imports `line` and `mkdb` from `test_metrics_k2_count.py`, Task 2).

````python
import contextlib, io, json, os, sqlite3, sys, tempfile, unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import metrics  # noqa: E402
from test_metrics_k2_count import line, mkdb  # noqa: E402


class K2Part(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        t = self.t = Path(self.tmp.name).resolve()
        self.root = t / "proj"
        (t / "engine").mkdir()
        p = mock.patch.dict(os.environ, {"USAGE_ROOT": str(t / "usage"), "TC_ENGINE_DIR": str(t / "engine")})
        p.start()
        self.addCleanup(p.stop)
        self.tdir = t / "usage" / metrics.slug_of(self.root)
        self.tdir.mkdir(parents=True)
        self.lo, self.hi = 1_000_000.0, 1_000_100.0

    def iso(self, e):
        return metrics.utc(e)

    def rec(self, **kw):
        d = {"spec": "S", "batch": "b", "plan": None, "tiers": {"mechanical": 2, "standard": 1}, "declared_list": ["a.py", "b.py"]}
        d.update(kw)
        return d

    def part(self, rec, lines=(), batch_line=None):
        missing = []
        out = metrics._k2_part(self.t, rec, list(lines), batch_line, self.root, self.lo, self.hi, self.hi + 5, missing)
        return out, missing

    def test_baseline_spec_has_turns_only(self):   # no engine db: turns counted, no group 2
        (self.tdir / "a.jsonl").write_text(line(self.iso(self.lo + 10), "hello") + "\n" + line(self.iso(self.lo + 20), "<system-reminder>x</system-reminder>") + "\n")
        out, missing = self.part(self.rec(), batch_line={"at": self.iso(self.lo - 50)})
        self.assertEqual(out["user_turns"], 1)
        self.assertEqual(out["interventions"], {"user_turns": 1, "total": 1})
        self.assertEqual((out["difficulty"], out["approved_at"], missing), (2 + 3 + 2, self.iso(self.lo - 50), []))   # declared 2 files, no heads: modified

    def test_engine_spec_adds_group_two_and_dedupes(self):
        mkdb(self.t / "engine" / "proj.sqlite", [("S", "button", "tap", {}, self.lo + 5), (None, "user", "message", {"text": "go", "message_id": "m1"}, self.lo + 6),
                                                 ("S", "user", "enqueue", {}, self.lo - 10)], jobs=[("S", 30.0)])
        c = sqlite3.connect(self.t / "engine" / "proj.sqlite")
        c.execute("create table specs(id text)")
        c.execute("insert into specs values('S')")
        c.commit()
        c.close()
        (self.tdir / "a.jsonl").write_text(line(self.iso(self.lo + 6), '<channel message_id="m1">go</channel>') + "\n" + line(self.iso(self.lo + 30), "typed") + "\n")
        out, _ = self.part(self.rec(), batch_line={"at": self.iso(self.lo - 50)})
        i = out["interventions"]
        self.assertEqual((i["user_turns"], i["answer"], i["message"], i["total"], i["user_wait_s"]), (1, 1, 1, 3, 30))
        self.assertEqual(out["approved_at"], self.iso(self.lo - 10))

    def test_no_transcript_dir_leaves_turns_null_and_named(self):
        (self.tdir).rmdir()
        out, missing = self.part(self.rec())
        self.assertEqual((out["user_turns"], out["interventions"], "user_turns" in missing, "interventions" in missing), (None, None, True, True))

    def test_failure_gives_nulls(self):
        err = io.StringIO()
        with contextlib.redirect_stderr(err):
            out, missing = self.part({"batch": "b"})   # no "spec": KeyError
        self.assertEqual((out["difficulty"], "user_turns" in missing), (None, True))
        self.assertIn("K2 fields skipped", err.getvalue())

    def test_overhead_line(self):
        rec = {"batch": "b", "at": "T", "k2_overhead": {"user_turns": 2, "answer": 0}}
        self.assertEqual(metrics._k2_overhead_line(rec), {"kind": "k2_overhead", "batch": "b", "at": "T", "user_turns": 2, "answer": 0})
        self.assertNotIn("k2_overhead", rec)
        self.assertIsNone(metrics._k2_overhead_line({"batch": "b", "at": "T", "k2_overhead": None}))


if __name__ == "__main__":
    unittest.main()
````

- [ ] **Step 2: RED.** Run the Verify command. Expected: 5 errors (`AttributeError: module 'metrics' has no attribute '_k2_part'`).

- [ ] **Step 3: Apply this patch to `board/metrics.py`.** Write it to a file outside the repo (your scratch directory), then from the repo root run `patch -p1 --dry-run < <file>` (must print no `FAILED`), then `patch -p1 < <file>`. It adds `import metrics_k2`, the K2 helpers (`engine_db`, `baseline_transcripts`, `_batch_windows`, `_k2_part`, `_k2_overhead_line`), the call in `build_record`, the `k2_overhead` line in `cmd_record`, and the same transient-key drop in `backfill_runs`. It was generated with `diff -u` against `board/metrics.py` at `036ef04b`.

````diff
--- a/board/metrics.py
+++ b/board/metrics.py
@@ -26,6 +26,7 @@
 from pathlib import Path
 
 sys.path.insert(0, str(Path(__file__).resolve().parent))  # python3 -I does not add the script dir
+import metrics_k2  # noqa: E402
 import metrics_lead  # noqa: E402
 import metrics_tasks  # noqa: E402
 import tc_env  # noqa: E402
@@ -1021,9 +1022,73 @@
     if rec["questions"] is None:
         missing.append("questions")
     rec["handoffs"] = count_handoffs(project or Path(root).name, (lo, hi))
+    rec.update(_k2_part(repo, rec, lines, batch_line, root, lo, hi, now, missing))
     return rec
+
+
+# ---- K2: attention, difficulty, post-merge fixes (board/metrics_k2.py has the logic) -----------------------------
+
+K2_NULLS = {"files_new": None, "files_modified": None, "difficulty": None, "user_turns": None, "interventions": None,
+            "approved_at": None, "k2_overhead": None}
+
+
+def engine_db(root):
+    return Path(os.environ.get("TC_ENGINE_DIR") or Path.home() / ".local/state/agent-board/engine") / f"{Path(root).name}.sqlite"
+
+
+def baseline_transcripts():
+    return Path(os.environ.get("TC_STATE") or Path.home() / ".local/state/agent-board") / "metrics/baseline-transcripts"
+
+
+def _batch_windows(lines, batch, spec, lo, hi, now):
+    """{spec: (lo, hi)}: this spec, the batch's other recorded specs (started_at..ended_at) and its started, unrecorded ones (to now)."""
+    out = {}
+    for (b, sp), run in last_runs(lines).items():
+        if b == batch and sp != spec and run.get("started_at") and run.get("ended_at"):
+            out[sp] = (_epoch(run["started_at"]), _epoch(run["ended_at"]))
+    for d in lines:
+        if d.get("kind") == "start" and d.get("batch") == batch and d.get("spec") not in (spec, *out):
+            out[d["spec"]] = (_epoch(d["at"]), now)
+    out[spec] = (lo, hi)
+    return out
 
 
+def _k2_part(repo, rec, lines, batch_line, root, lo, hi, now, missing):
+    """The K2 fields of one run line (difficulty, user_turns, interventions, approved_at, k2_overhead); a failure gives
+    nulls, every name in `missing` and one stderr line."""
+    try:
+        spec = rec["spec"]
+        out = dict(K2_NULLS)
+        plan_text = _read(repo, rec.get("head"), rec["plan"]) if rec.get("plan") else None
+        if rec.get("tiers") is not None:
+            out.update(metrics_k2.difficulty(rec["tiers"], plan_text, rec.get("declared_list")))
+        db = engine_db(root)
+        inbox, engine = metrics_k2.read_inbox(db), spec in metrics_k2.read_specs(db)
+        enq = [r["at"] for r in inbox if r["spec"] == spec and r["source"] == "user" and r["kind"] == "enqueue"]
+        out["approved_at"] = utc(min(enq)) if enq else (batch_line or {}).get("at")
+        d = Path(usage.root()) / slug_of(root)
+        floor = _epoch(batch_line["at"]) if batch_line else lo
+        windows = _batch_windows(lines, rec["batch"], spec, lo, hi, now)
+        if d.is_dir():
+            turns = [x for x in metrics_k2.read_turns([d], since=min(w[0] for w in windows.values())) if x[0] >= floor]
+            rows = [r for r in inbox if r["at"] >= floor]
+            per, over = metrics_k2.score_attention(windows, turns, rows, metrics_k2.read_waits(db), engine=engine)
+            out["interventions"], out["user_turns"], out["k2_overhead"] = per[spec], per[spec]["user_turns"], over
+        for k in ("difficulty", "user_turns", "interventions"):
+            if out[k] is None:
+                missing.append(k)
+        return out
+    except Exception as e:
+        print(f"metrics: record: K2 fields skipped: {type(e).__name__}", file=sys.stderr)
+        missing.extend(k for k in ("difficulty", "user_turns", "interventions") if k not in missing)
+        return dict(K2_NULLS)
+
+
+def _k2_overhead_line(rec):
+    over = rec.pop("k2_overhead", None)
+    return {"kind": "k2_overhead", "batch": rec["batch"], "at": rec["at"], **over} if over else None
+
+
 def _commit_time(repo):
     """sha -> committer time (epoch int) or None for an unknown sha; one git call per sha."""
     seen = {}
@@ -1114,7 +1179,10 @@
             ingest_project(conn, main_root(repo))
         rec = build_record(repo, args.spec, args.batch, args.outcome, time.time(), branch=args.branch, conn=conn, project=args.project,
                            engine_jobs=engine_jobs, budget_spec=budget_spec)
+        over = _k2_overhead_line(rec)
         append(repo, rec)
+        if over:
+            append(repo, over)
         try:   # the task half never fails the run record
             for t in task_lines_for_run(repo, rec, conn):
                 append_task(repo, t)
@@ -2095,6 +2163,7 @@
         rec = build_record(repo, spec, "backfill", "merged", now, conn=conn, project=project,
                            window=(start_ts if start_ts is not None else m["ct"], m["ct"], "derived"),
                            plan=(plan_path, "", m["second"]), merge=m, batch_base=m["first"], backfilled=True)
+        _k2_overhead_line(rec)   # drops the transient key: a backfilled run has no batch overhead
         append(repo, rec)
         have.add(spec)
         written.append(rec)
````

- [ ] **Step 4: GREEN.** Run the Verify command. Expected: `Ran 5 tests ... OK`. Then run `python3 -I -B -m unittest discover -s board/tests -p 'test_metrics_append.py'` → OK.

- [ ] **Step 5: Mutation check (report, then revert).** In `_k2_part` change `engine=engine` to `engine=True`: `test_baseline_spec_has_turns_only` fails (the baseline object would carry the six typed keys). Delete bytecode between runs.

- [ ] **Step 6: Commit** `git add board/metrics.py board/tests/test_metrics_k2_record.py`, then `git commit -m "feat(metrics): record the K2 attention and difficulty fields" -- board/metrics.py board/tests/test_metrics_k2_record.py`; end the message with the attribution trailer your harness specifies.

### Task 4: compare engine-c2 and the K2 gate use the K2 rule

**Goal:** Make `compare_data` and `compare_text` answer a config whose targets are `interventions_per_spec` or `cost_per_point` with the K2 evaluation (`metrics_k2.evaluate` / `render`), so `tmux-ctl metrics compare engine-c2` and `gate K2` use the new rule; `engine-c1` keeps its path.

**Files:**
- Modify: `board/metrics.py`
- Create: `board/tests/test_metrics_k2_compare.py`
- Read: `board/tests/test_metrics_decide.py`

**Acceptance Criteria:**
- [ ] `python3 -I -B -m unittest discover -s board/tests -p 'test_metrics_k2_compare.py'` runs 6 tests, all OK
- [ ] fewer than 4 challenger specs: `gate K2: too early`, exit 3; 8 specs at index 0.25 over 2 batches with no veto: `gate K2: pass`, exit 0; index above 1.0 at 8 specs: `gate K2: fail`, exit 1
- [ ] two or more challenger specs with a post-merge fix (share above 1.5x the baseline) make `Quality veto: holds` and fail the gate
- [ ] `compare engine-c1` still prints its `Target tokens_per_task` line and never the K2 header
- [ ] the overhead line sums the last `k2_overhead` line of each challenger batch

**Verify:** `python3 -I -B -m unittest discover -s board/tests -p 'test_metrics_k2_compare.py'` → OK

- [ ] **Step 1: Create `board/tests/test_metrics_k2_compare.py`** with exactly this content.

````python
import json, sys, unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import metrics  # noqa: E402
from test_metrics_decide import Base  # noqa: E402


class K2Compare(Base):
    def setUp(self):
        super().setUp()
        self.cfg("seq", True)
        self.cfg("engine-c2", False, targets=[{"metric": "interventions_per_spec", "max": 1.0},
                                              {"metric": "cost_per_point", "max": 1.5, "guardrail": True}],
                 veto=["failed_specs", "post_fixes", "fix_waves"])
        (self.repo / "docs/superpowers/metrics/gates/K2.md").write_text('```json:gate\n{"id":"K2","compare":"engine-c2"}\n```\n')

    def spec(self, config, total, batch, **kw):
        kw.update(interventions={"total": total}, difficulty=10, ready_at="2026-12-01T00:00:00Z", ended_at="2026-12-01T03:00:00Z")
        return self.add(config, 100, batch=batch, **kw)

    def fill(self, n_c, c_total=0, b_total=3, post_fixes=0):
        for i in range(8):
            self.spec("seq", b_total, "base")
        for i in range(n_c):
            self.spec("engine-c2", c_total, "b1" if i % 2 else "b2", post_fixes=post_fixes)

    def gate(self):
        return self.main("gate", "K2")

    def test_too_early_under_four(self):
        self.fill(3)
        rc, out, _ = self.gate()
        self.assertEqual((rc, out.splitlines()[0]), (3, "gate K2: too early"))

    def test_replace_passes_the_gate(self):
        self.fill(8)
        rc, out, _ = self.gate()
        self.assertEqual((rc, out.splitlines()[0]), (0, "gate K2: pass"))
        rc, text, _ = self.main("compare", "engine-c2")
        self.assertIn("Verdict: replace", text)
        self.assertIn("Target interventions_per_spec (max 1.0): index 0.250", text)

    def test_more_interventions_than_baseline_fails(self):
        self.fill(8, c_total=5)
        rc, out, _ = self.gate()
        self.assertEqual((rc, out.splitlines()[0]), (1, "gate K2: fail"))

    def test_veto_on_post_merge_fixes_fails(self):   # mutation: drop the post-fix category from veto.CATEGORIES -> passes, test fails
        self.fill(8, post_fixes=1)
        _, text, _ = self.main("compare", "engine-c2")
        self.assertIn("Quality veto: holds", text)
        self.assertEqual(self.gate()[0], 1)

    def test_engine_c1_verdict_path_unchanged(self):
        self.cfg("engine-c1", False, targets=[{"metric": "tokens_per_task", "max": 1.0}])
        self.baseline()
        for v in (50, 52, 54, 56):
            self.add("engine-c1", v, batch="b1")
        _, text, _ = self.main("compare", "engine-c1")
        self.assertIn("Target tokens_per_task", text)
        self.assertNotIn("K2:", text)

    def test_overhead_is_printed_from_the_last_line_per_batch(self):
        self.fill(4)
        for b, n in (("b1", 1), ("b1", 2), ("b2", 4)):
            metrics.append(self.repo, {"kind": "k2_overhead", "batch": b, "at": "x", "user_turns": n})
        _, text, _ = self.main("compare", "engine-c2")
        self.assertIn("Overhead (turns and rows outside every spec window, not counted): user_turns 6", text)


if __name__ == "__main__":
    unittest.main()
````

- [ ] **Step 2: RED.** Run the Verify command. Expected: failures (the K2 targets fall through the old `compare_data` loop and print no K2 header).

- [ ] **Step 3: Apply this patch** (same procedure as Task 3: file outside the repo, `patch -p1 --dry-run`, then `patch -p1`). It must apply on top of Task 3's patch.

````diff
--- a/board/metrics.py
+++ b/board/metrics.py
@@ -1822,6 +1822,10 @@
     inc_c = [r for r in chal if _exclusion(r) is None]
     inc_b = [r for r in base if _exclusion(r) is None]
     veto, veto_lines = quality_veto(chal, base, defects)
+    if metrics_k2.is_k2(conf):
+        d = metrics_k2.evaluate(chal, base, conf, defects)
+        d.update(config=config, conf=conf, overhead=_k2_overhead(lines, chal))
+        return d
     out = {"config": config, "conf": conf, "base": base, "chal": chal, "inc_c": inc_c, "inc_b": inc_b,
            "veto": veto, "veto_lines": veto_lines, "targets": []}
     for t in conf.get("targets") or []:
@@ -1881,8 +1885,21 @@
     return out
 
 
+def _k2_overhead(lines, chal):
+    """Sum of the last k2_overhead line of each challenger batch."""
+    last = {d["batch"]: d for d in lines if d.get("kind") == "k2_overhead"}
+    tot = {}
+    for b in {r.get("batch") for r in chal}:
+        for k, v in (last.get(b) or {}).items():
+            if isinstance(v, int) and not isinstance(v, bool):
+                tot[k] = tot.get(k, 0) + v
+    return tot
+
+
 def compare_text(repo, config):
     d = compare_data(repo, config)
+    if metrics_k2.is_k2(d["conf"]):
+        return metrics_k2.render(config, d, d["overhead"])
     cache = {}
     bases = sorted({r.get("config") for r in d["base"]})
     out = [f"compare {config} (baseline: {', '.join(str(b) for b in bases)})", f"Verdict: {d['verdict']}", LIMIT_SENTENCE, ""]
````

- [ ] **Step 4: GREEN.** Run the Verify command. Expected: `Ran 6 tests ... OK`.

- [ ] **Step 5: Mutation check (report, then revert).** In `board/metrics_k2.py` `CATEGORIES`, replace the post-merge-fixes predicate with `lambda r: False`: `test_veto_on_post_merge_fixes_fails` fails. Delete bytecode between runs.

- [ ] **Step 6: Commit** `git add board/metrics.py board/tests/test_metrics_k2_compare.py`, then `git commit -m "feat(metrics): compare and gate K2 by the user's attention" -- board/metrics.py board/tests/test_metrics_k2_compare.py`; end the message with the attribution trailer your harness specifies.

### Task 5: metrics backfill-k2 adds difficulty, 7-day fixes, baseline turns

**Goal:** Add `metrics backfill-k2 [--apply] [--ci] [--transcripts DIR] [--log P]`: for the last run line of each baseline or `engine-c2` spec it appends a new run line (`k2_backfilled: true`) carrying the K2 fields it can now have: difficulty, `post_fixes`, baseline `user_turns`/`interventions`, and with `--ci` `ci_red_rounds`.

**Files:**
- Modify: `board/metrics.py`
- Create: `board/tests/test_metrics_k2_backfill.py`
- Read: `board/metrics_k2.py`

**Acceptance Criteria:**
- [ ] `python3 -I -B -m unittest discover -s board/tests -p 'test_metrics_k2_backfill.py'` runs 8 tests, all OK
- [ ] a fix commit counts only when it is a non-merge `fix` commit after the merge and within 7 days, not on another measured spec's branch, with at least half its files in the spec's `touched_list` (files touched by 5 or more measured specs do not count toward the half)
- [ ] inside 7 days of the merge `post_fixes` stays unwritten (unscored, never 0)
- [ ] baseline `user_turns` is written only when the spec window starts at or after the oldest copied transcript; an earlier spec stays null, never 0
- [ ] runs of `engine-c1` and of any other non-baseline config are never touched; without `--apply` nothing is written; with it each changed spec gets exactly one appended line
- [ ] the dry run on the live log finishes inside the Task 7 `tmux-ctl run -t 600` (measured 3 min 51 s on 2026-12-20)

**Verify:** `python3 -I -B -m unittest discover -s board/tests -p 'test_metrics_k2_backfill.py'` → OK

- [ ] **Step 1: Create `board/tests/test_metrics_k2_backfill.py`** with exactly this content (it builds temp git repos with dated commits; it takes about 15 s).

````python
import json, os, subprocess, sys, unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import metrics  # noqa: E402
import metrics_k2  # noqa: E402
from test_metrics_decide import Base  # noqa: E402
from test_metrics_k2_count import line  # noqa: E402

DAY = 86400
T0 = 1_800_000_000


class Fixes(Base):
    def git(self, *a, at=None):
        env = dict(os.environ, GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@t", GIT_COMMITTER_NAME="t", GIT_COMMITTER_EMAIL="t@t")
        if at:
            env["GIT_COMMITTER_DATE"] = env["GIT_AUTHOR_DATE"] = f"{int(at)} +0000"
        return subprocess.run(["git", "-C", str(self.repo), *a], env=env, check=True, capture_output=True, text=True).stdout.strip()

    def commit(self, msg, files, at):
        for f in files:
            (self.repo / f).parent.mkdir(parents=True, exist_ok=True)
            with open(self.repo / f, "a") as fh:
                fh.write(msg + "\n")
        self.git("add", *files)
        self.git("commit", "-q", "-m", msg, at=at)
        return self.git("rev-parse", "HEAD")

    def setUp(self):
        super().setUp()
        self.cfg("seq-sdd", True)
        self.commit("chore: root", ["README.md"], T0)
        self.git("checkout", "-q", "-b", "spec1")
        self.commit("feat: spec one", ["a.py", "b.py"], T0 + 10)
        self.git("checkout", "-q", "main")
        self.git("merge", "-q", "--no-ff", "-m", "Merge branch 'spec1'", "spec1", at=T0 + 100)
        self.merge = self.git("rev-parse", "HEAD")
        self.base, self.head = self.git("rev-parse", "HEAD^1"), self.git("rev-parse", "HEAD^2")

    def run_line(self, **kw):
        d = {"kind": "run", "batch": "backfill", "spec": "docs/superpowers/specs/s1.md", "config": "seq-sdd", "outcome": "merged",
             "merge": self.merge, "base": self.base, "head": self.head, "touched_list": ["a.py", "b.py"], "ended_at": metrics.utc(T0 + 100),
             "started_at": metrics.utc(T0), "at": metrics.utc(T0 + 100), "tiers": {"standard": 1}, "plan": None, "declared_list": ["a.py"]}
        d.update(kw)
        metrics.append(self.repo, d)

    def test_counts_only_qualifying_fix_commits(self):
        self.commit("fix: right file", ["a.py"], T0 + 2 * DAY)                    # counts
        self.commit("feat: not a fix", ["a.py"], T0 + 2 * DAY)                    # not a fix
        self.commit("fix: too late", ["a.py"], T0 + 9 * DAY)                      # after 7 days
        self.commit("fix(scope): half the files", ["a.py", "z.py"], T0 + 3 * DAY)   # half in the list: counts
        self.commit("fix: other files", ["y.py", "z.py"], T0 + 3 * DAY)           # none in the list
        self.run_line()
        got = metrics.k2_backfill(self.repo, now=T0 + 20 * DAY)
        self.assertEqual([n["post_fixes"] for _, n in got], [2])
        self.assertEqual(got[0][0]["k2_backfilled"], True)

    def test_unscored_inside_seven_days(self):   # mutation: drop the `now >=` guard -> post_fixes 0 is written, test fails
        self.run_line()
        got = metrics.k2_backfill(self.repo, now=T0 + 3 * DAY)
        self.assertNotIn("post_fixes", got[0][1])

    def test_fix_on_another_measured_spec_branch_is_not_counted(self):
        self.git("checkout", "-q", "-b", "spec2")
        fixsha = self.commit("fix: lands with spec two", ["a.py"], T0 + 2 * DAY)
        self.git("checkout", "-q", "main")
        self.git("merge", "-q", "--no-ff", "-m", "Merge branch 'spec2'", "spec2", at=T0 + 2 * DAY + 5)
        m2 = self.git("rev-parse", "HEAD")
        self.run_line()
        self.run_line(spec="docs/superpowers/specs/s2.md", merge=m2, base=self.git("rev-parse", "HEAD^1"), head=fixsha,
                      touched_list=["q.py"], ended_at=metrics.utc(T0 + 2 * DAY + 5))
        got = dict((r["spec"].rsplit("/", 1)[1], n) for r, n in metrics.k2_backfill(self.repo, now=T0 + 20 * DAY))
        self.assertEqual(got["s1.md"]["post_fixes"], 0)

    def test_hot_files_do_not_count_toward_the_half(self):
        self.commit("fix: only a hot file", ["a.py"], T0 + 2 * DAY)
        for i in range(5):   # five other measured specs also touched a.py
            self.run_line(spec=f"docs/superpowers/specs/h{i}.md", base="0" * 40, head="0" * 40, merge=None, touched_list=["a.py"], outcome="merged")
        self.run_line()
        got = {r["spec"].rsplit("/", 1)[1]: n for r, n in metrics.k2_backfill(self.repo, now=T0 + 20 * DAY)}
        self.assertEqual(got["s1.md"]["post_fixes"], 0)

    def test_difficulty_and_apply_append_only(self):
        self.run_line()
        rc, out, _ = self.main("backfill-k2")
        self.assertIn("would backfill", out)
        n = len(metrics.read_log(self.repo)[0])
        rc, out, _ = self.main("backfill-k2", "--apply")
        lines = metrics.read_log(self.repo)[0]
        self.assertEqual(len(lines), n + 1)
        last = metrics.last_runs(lines)[("backfill", "docs/superpowers/specs/s1.md")]
        self.assertEqual((last["difficulty"], last["files_modified"], last["k2_backfilled"]), (3 + 1, 1, True))
        self.assertEqual(self.main("backfill-k2")[1].splitlines()[-1].startswith("0 run lines"), True)   # a second pass finds nothing... for difficulty

    def test_engine_c1_lines_are_never_touched(self):
        self.cfg("engine-c1", False)
        self.run_line(batch="b9", spec="docs/superpowers/specs/c1.md", config="engine-c1")
        self.assertEqual(metrics.k2_backfill(self.repo, now=T0 + 20 * DAY), [])

    def test_baseline_turns_only_when_the_window_is_inside_the_copies(self):
        d = self.t / "copies"
        d.mkdir()
        (d / "a.jsonl").write_text(line(metrics.utc(T0 - 1000), "early") + "\n" + line(metrics.utc(T0 + 50), "inside") + "\n")
        self.run_line()
        self.run_line(spec="docs/superpowers/specs/old.md", started_at=metrics.utc(T0 - 5000), ended_at=metrics.utc(T0 - 4000), merge=None, base=None, head=None)
        got = {r["spec"].rsplit("/", 1)[1]: n for r, n in metrics.k2_backfill(self.repo, now=T0 + DAY, transcripts=d)}
        self.assertEqual(got["s1.md"]["interventions"], {"user_turns": 1, "total": 1})
        self.assertNotIn("interventions", got.get("old.md", {}))   # starts before the oldest copy: unscored, not 0


class Ci(unittest.TestCase):
    def test_counts_failures_and_none_without_runs(self):
        gh = lambda *a: json.dumps([{"conclusion": "failure"}, {"conclusion": "success"}, {"conclusion": "failure"}])
        self.assertEqual(metrics_k2.ci_red_rounds("b", gh), 2)
        self.assertIsNone(metrics_k2.ci_red_rounds("b", lambda *a: "[]"))
        self.assertIsNone(metrics_k2.ci_red_rounds(None, gh))
        def boom(*a):
            raise RuntimeError("no gh")
        self.assertIsNone(metrics_k2.ci_red_rounds("b", boom))


if __name__ == "__main__":
    unittest.main()
````

- [ ] **Step 2: RED.** Run the Verify command. Expected: failures (`AttributeError: module 'metrics' has no attribute 'k2_backfill'`) in the `Fixes` tests; the `Ci` test passes already.

- [ ] **Step 3: Apply this patch** (same procedure; it applies on top of Tasks 3 and 4). The `backfill-k2` name is added to `SUBS` and to the module docstring only; `bin/tmux-ctl` is not touched (its `metrics <sub>` line already passes any sub through, and its header's hard-coded `sed` range stays valid).

````diff
--- a/board/metrics.py
+++ b/board/metrics.py
@@ -8,7 +8,7 @@
 Task log (docs/superpowers/metrics/tasks.jsonl, same rules): one line per plan task, written by `record` and by
 `backfill-tasks`; readers take the last line per (batch, spec, task_id).
 
-CLI: metrics.py [--repo DIR] <batch start|start|record|defect|append|has|runs|report|compare|backfill|backfill-tasks|analyze|recommend|weekly|gate|status> ...
+CLI: metrics.py [--repo DIR] <batch start|start|record|defect|append|has|runs|report|compare|backfill|backfill-k2|backfill-tasks|analyze|recommend|weekly|gate|status> ...
 A failing command prints one line `metrics: <sub>: <reason>` to stderr and exits 1. `tmux-ctl metrics` calls this.
 """
 import argparse
@@ -33,7 +33,7 @@
 import usage  # noqa: E402
 
 METRICS_DIR = Path("docs/superpowers/metrics")
-SUBS = ("batch start", "start", "record", "defect", "report", "compare", "backfill", "backfill-tasks", "analyze", "recommend", "weekly", "gate", "status", "append", "has", "runs")
+SUBS = ("batch start", "start", "record", "defect", "report", "compare", "backfill", "backfill-k2", "backfill-tasks", "analyze", "recommend", "weekly", "gate", "status", "append", "has", "runs")
 STAGE1_KINDS = ("batch", "start", "run", "defect")   # written by their own commands, never by `append`
 
 
@@ -1605,6 +1605,11 @@
     bf.add_argument("--project")
     bf.add_argument("--usage-db")
     bf.add_argument("--no-ingest", action="store_true")
+    bk = sp.add_parser("backfill-k2", parents=[common])
+    bk.add_argument("--apply", action="store_true")
+    bk.add_argument("--ci", action="store_true")
+    bk.add_argument("--transcripts")
+    bk.add_argument("--log")
     return ap
 
 
@@ -2429,6 +2434,73 @@
         print(f"backfilled {len(recs)} specs")
     finally:
         LOG_OVERRIDE = None
+
+
+def k2_backfill(repo, now=None, transcripts=None, gh=None):
+    """[(new run line, {field: value})] for the last run line of each baseline or engine-c2 spec that lacks a K2 field it can
+    now have: difficulty, post_fixes (merged 7 days ago or more), user_turns/interventions for a baseline spec whose whole
+    window lies inside the copied transcripts, ci_red_rounds when `gh` is given. Nothing is written here."""
+    repo, now, cache = Path(repo), now or time.time(), {}
+    lines, _ = read_log(repo)
+    last = last_runs(lines)
+    cfg = lambda r: _config_of(repo, cache, r.get("config")) or {}
+    chosen = [r for r in last.values() if cfg(r).get("baseline") is True or r.get("config") == "engine-c2"]
+    measured = [r for r in last.values() if r.get("outcome") in ("merged", "mr")]
+    hot = metrics_k2.hot_files(measured)
+    dirs = [transcripts] if transcripts and Path(transcripts).is_dir() else []
+    oldest = metrics_k2.oldest_ts(dirs) if dirs else None
+    base_windows = {r["spec"]: (_epoch(r["started_at"]), _epoch(r["ended_at"])) for r in last.values()
+                    if cfg(r).get("baseline") is True and r.get("started_at") and r.get("ended_at")}
+    turns = metrics_k2.read_turns(dirs) if oldest is not None else []
+    git = lambda *a: _git(repo, *a)
+    own_shas = {}   # commit sha -> specs whose branch (base..head) holds it; filled when the first merged run needs it
+    out = []
+    for r in chosen:
+        new = {}
+        if r.get("difficulty") is None and r.get("tiers") is not None:
+            plan_text = _read(repo, r.get("head"), r["plan"]) if r.get("plan") else None
+            new.update(metrics_k2.difficulty(r["tiers"], plan_text, r.get("declared_list")))
+        if r.get("post_fixes") is None and r.get("merge") and r.get("ended_at") and now >= _epoch(r["ended_at"]) + metrics_k2.FIX_DAYS * 86400:
+            if not own_shas:
+                for o in measured:
+                    if o.get("base") and o.get("head"):
+                        for sha in _git_try(repo, "rev-list", f"{o['base']}..{o['head']}")[1].split():
+                            own_shas.setdefault(sha, set()).add(o["spec"])
+            others = {sha for sha, owners in own_shas.items() if owners - {r["spec"]}}
+            try:
+                fixes = metrics_k2.fixes_after(git, r["merge"], _epoch(r["ended_at"]))
+                new["post_fixes"] = metrics_k2.count_post_fixes(fixes, r.get("touched_list"), hot, others)
+            except MetricsError:   # a merge commit this checkout no longer has: left unscored
+                pass
+        if (r.get("interventions") is None and oldest is not None and cfg(r).get("baseline") is True
+                and r["spec"] in base_windows and base_windows[r["spec"]][0] >= oldest):
+            per, _ = metrics_k2.score_attention(base_windows, turns, [], engine=False)
+            new["interventions"], new["user_turns"] = per[r["spec"]], per[r["spec"]]["user_turns"]
+        if gh and r.get("ci_red_rounds") is None and r.get("branch"):
+            n = metrics_k2.ci_red_rounds(r["branch"], gh)
+            if n is not None:
+                new["ci_red_rounds"] = n
+        if new:
+            out.append(({**r, **new, "k2_backfilled": True}, new))
+    return out
+
+
+def _gh(*args):
+    p = subprocess.run(["gh", *args], capture_output=True, text=True)
+    if p.returncode != 0:
+        raise RuntimeError(p.stderr.strip()[-200:])
+    return p.stdout
+
+
+def cmd_backfill_k2(repo, args):
+    def go():
+        got = k2_backfill(repo, transcripts=args.transcripts or baseline_transcripts(), gh=_gh if args.ci else None)
+        for rec, new in got:
+            print(f"{'backfilled' if args.apply else 'would backfill'} {rec['spec']}: " + ", ".join(f"{k} {v if k != 'interventions' else v['total']}" for k, v in new.items()))
+            if args.apply:
+                append(repo, rec)
+        print(f"{len(got)} run lines {'appended' if args.apply else 'to backfill (dry run: add --apply)'}")
+    _with_log(args, go)
 
 
 def _with_log(args, fn):
@@ -2849,7 +2921,7 @@
             args.spec = rel_spec(repo, args.spec)
         rc = {"batch": cmd_batch_start, "start": cmd_start, "defect": cmd_defect, "record": cmd_record, "report": cmd_report,
               "compare": cmd_compare, "gate": cmd_gate, "status": cmd_status, "backfill": cmd_backfill,
-              "backfill-tasks": cmd_backfill_tasks, "append": cmd_append, "has": cmd_has, "runs": cmd_runs, "analyze": cmd_analyze, "recommend": cmd_recommend, "weekly": cmd_weekly}[args.sub](repo, args)
+              "backfill-k2": cmd_backfill_k2, "backfill-tasks": cmd_backfill_tasks, "append": cmd_append, "has": cmd_has, "runs": cmd_runs, "analyze": cmd_analyze, "recommend": cmd_recommend, "weekly": cmd_weekly}[args.sub](repo, args)
         return rc or 0
     except Exception as e:  # MetricsError or anything else: one line, never a traceback
         print(f"metrics: {sub}: {e}", file=sys.stderr)
````

- [ ] **Step 4: GREEN.** Run the Verify command. Expected: `Ran 8 tests ... OK`.

- [ ] **Step 5: Mutation check (report each, then revert; delete bytecode between runs).** (a) In `k2_backfill` replace `now >= _epoch(r["ended_at"]) + metrics_k2.FIX_DAYS * 86400` with `True`: `test_unscored_inside_seven_days` fails. (b) In `metrics_k2.count_post_fixes` replace `set(touched or []) - set(hot)` with `set(touched or [])`: `test_hot_files_do_not_count_toward_the_half` fails. (c) In the same function replace `sha not in others and files` with `files`: `test_fix_on_another_measured_spec_branch_is_not_counted` fails. (d) In `k2_backfill` delete `and base_windows[r["spec"]][0] >= oldest`: `test_baseline_turns_only_when_the_window_is_inside_the_copies` fails. (e) In `k2_backfill` replace the `chosen` filter with `if True`: `test_engine_c1_lines_are_never_touched` fails.

- [ ] **Step 6: Commit** `git add board/metrics.py board/tests/test_metrics_k2_backfill.py`, then `git commit -m "feat(metrics): backfill-k2 for difficulty, post-merge fixes and baseline turns" -- board/metrics.py board/tests/test_metrics_k2_backfill.py`; end the message with the attribution trailer your harness specifies.

### Task 6: engine-c2 config, K2 gate file, before-note

**Goal:** Create `configs/engine-c2.md`, point `gates/K2.md` at `engine-c2`, and record `gate K2` as it prints before the change in a new note that Task 7 completes.

**Files:**
- Create: `docs/superpowers/metrics/configs/engine-c2.md`
- Modify: `docs/superpowers/metrics/gates/K2.md`
- Create: `docs/superpowers/notes/2026-12-20-k2-live-check.md`

**Acceptance Criteria:**
- [ ] the note's `## Before` section holds the output of `python3 board/metrics.py gate K2` taken before the edit (expected `gate K2: too early` and the line `compare engine-c1: continue` or `too early`)
- [ ] `configs/engine-c2.md` carries the `json:config` fence below, `"baseline": false`, and `"since": null`
- [ ] `gates/K2.md` carries `{"id":"K2","compare":"engine-c2"}`; `configs/engine-c1.md` is unchanged (`git diff --stat -- docs/superpowers/metrics/configs/engine-c1.md` prints nothing)
- [ ] after the edit `python3 board/metrics.py gate K2` prints `gate K2: too early` and exits 3 (no `engine-c2` spec exists yet)

**Verify:** `python3 board/metrics.py gate K2; echo rc=$?` → gate K2: too early … rc=3

- [ ] **Step 1: Capture "before".** Run `python3 board/metrics.py gate K2; echo rc=$?` and create `docs/superpowers/notes/2026-12-20-k2-live-check.md` with the title `# K2 live check` and a section `## Before` that holds the command and its output verbatim.

- [ ] **Step 2: Create `docs/superpowers/metrics/configs/engine-c2.md`** with exactly:

````markdown
# engine-c2

The queue run by the engine (`pcee-engine`) after S1 and S2, judged by K2 on the user's attention instead of on tokens
(design: `docs/superpowers/specs/2026-12-20-k2-effectiveness-measure-design.md`). Target: at most 1.0 add-one ratio of
interventions per merged spec against the baseline (`interventions_per_spec`). Guardrail: cost per difficulty point at
most 1.5x the baseline's (`cost_per_point`). Veto: failed specs, post-merge fixes, fix waves. `engine-c1` stays as it was.

Membership comes from the lead's `--config engine-c2` flag on `metrics batch start` only. The lead writes the date it
first used the flag in `since` below; the code does not read it.

```json:config
{"id": "engine-c2", "baseline": false, "targets": [{"metric": "interventions_per_spec", "max": 1.0}, {"metric": "cost_per_point", "max": 1.5, "guardrail": true}], "veto": ["failed_specs", "post_fixes", "fix_waves"], "since": null}
```
````

- [ ] **Step 3: Replace `docs/superpowers/metrics/gates/K2.md`** with exactly:

````markdown
# K2

The checkpoint for the engine (`pcee-engine`): `engine-c2` is compared with the baseline by the K2 rule: the user's
attention per merged spec (headline), a quality veto, and cost per difficulty point as a guardrail (design:
`docs/superpowers/specs/2026-12-20-k2-effectiveness-measure-design.md`). The rule needs at least 8 engine specs over at
least 2 batches, so K2 prints `too early` until then.

```json:gate
{"id":"K2","compare":"engine-c2"}
```
````

- [ ] **Step 4: Verify.** Run the Verify command. Expected: first line `gate K2: too early`, then `compare engine-c2: too early`, then `rc=3`.

- [ ] **Step 5: Commit** `git add docs/superpowers/metrics/configs/engine-c2.md docs/superpowers/metrics/gates/K2.md docs/superpowers/notes/2026-12-20-k2-live-check.md`, then `git commit -m "feat(metrics): engine-c2 config and the K2 gate on it" -- <the three paths>`; end the message with the attribution trailer your harness specifies.

### Task 7: live check of the K2 measure on the real log and database

**Goal:** Audit the finished K2 measure against the user's real state, read-only, and finish the note `docs/superpowers/notes/2026-12-20-k2-live-check.md`. Nothing is appended to `runs.jsonl` here: the lead runs `backfill-k2 --apply` after reading the note.

**Files:**
- Modify: `docs/superpowers/notes/2026-12-20-k2-live-check.md`
- Read: `~/.local/state/agent-board/engine/agent-board.sqlite`, `docs/superpowers/metrics/runs.jsonl`

**Acceptance Criteria:**
- [ ] the note has exactly 6 `## ` sections, in order: `Before`, `Filter check`, `Compare`, `Gate`, `Backfill dry run`, `Suites`
- [ ] `Filter check` states, from `sqlite3 -readonly` queries on the live engine database: the number of user `signal` rows with `payload.note = 'from Discord'`, how many of them have a `button` or `approval` row of the same spec within 10 s, and the unmatched ones with their ids; it says whether the pairing is one to one, and if it is not, how the counted total moves (the spec's B filter is wrong if it is not), and sends that to the lead
- [ ] `Compare` holds the real output of `tmux-ctl metrics compare engine-c2` on the live log: `Verdict: too early`, `Challenger specs: 0`, baseline 42 specs, and the count of baseline specs in the interventions index (0 until `backfill-k2 --apply`)
- [ ] `Gate` holds `tmux-ctl metrics gate K2` after the change (`gate K2: too early`, exit 3) beside the `Before` output
- [ ] `Backfill dry run` holds `tmux-ctl metrics backfill-k2` (no `--apply`) with its last line and the number of baseline specs that would get `interventions` (the design expected 21, the transcript list covers fewer: state the real number), the number that would get `post_fixes`, and the line count of `runs.jsonl` before and after (unchanged)
- [ ] `Suites` holds the rc line of `python3 -I -B -m unittest discover -s board/tests -p 'test_metrics_*.py'` and of the project test command from `docs/superpowers/engine.json`, each run through `tmux-ctl run`, with the runner's own summary line
- [ ] a one-line `Result` under the title says pass or names the failed check

**Verify:** `grep -c '^## ' docs/superpowers/notes/2026-12-20-k2-live-check.md` → 6

Method (the executor chooses the commands; these are the contract):

1. Filter check, read-only: `sqlite3 -readonly ~/.local/state/agent-board/engine/agent-board.sqlite` with `json_extract(payload,'$.note')` on `inbox` rows (`source='user' AND kind='signal'`) and a join to `source IN ('button','approval')` rows on the same `spec` with `abs(received_at - received_at) <= 10`. At planning time the live database held 101 user signals, 42 `from Discord`, 77 `button` and 72 `approval` rows.
2. Compare and gate: `tmux-ctl metrics compare engine-c2` and `tmux-ctl metrics gate K2`, each a plain command.
3. Backfill dry run: `tmux-ctl run -t 600 tests "python3 board/metrics.py backfill-k2 > <scratch file>; echo rc=$?"` (it took 3 min 51 s at planning time; never pass `--apply`); read the file for the counts. `wc -l docs/superpowers/metrics/runs.jsonl` before and after.
4. Suites: `tmux-ctl run -t 1200 tests "python3 -I -B -m unittest discover -s board/tests -p 'test_metrics_*.py'; echo rc=$?"` (216 tests, about 5 minutes at planning time) and the engine.json `test` command; read each verdict from the runner's own summary line.
5. A failed check is written in the note and sent to the lead; nothing is edited to make it pass.
