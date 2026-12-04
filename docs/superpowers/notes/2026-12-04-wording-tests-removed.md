# Wording and meta tests removed (2026-12-04)

Scope: every file under `board/tests/`, `tools/tests/`, `engine/test/` and `claude/hooks/tests/` (fixtures aside) matching `git grep -lE '\.md|SKILL|README|INSTALL'`, except `tools/tests/test_all_runner.zsh` (owned by the all.zsh tier task). No file under `claude/hooks/tests/` matches outside its fixtures. No whole file was deleted by this task: no remaining file only pinned wording. 4 files lost checks, 108 are kept unchanged.

Not a test, left as is: `tools/tests/fixtures/dialogs/check.py` is a hand-run structure check of the dialog fixtures (it wants five headings and one row per capture in that folder's README); no suite runs it.

| file | class (deleted / checks removed / kept) | md read | why |
|---|---|---|---|
| `board/tests/test_metrics_backfill_privacy.py` | deleted (already, by 99dc6d5) | docs/superpowers/metrics/runs.jsonl (not md) | Meta-test rerunning the metrics tests; gone before this task. `test_committed_run_log` is now `TestCommittedRunLogPrivacy` in `board/tests/test_metrics_append.py`: moved from board/tests/test_metrics_backfill_privacy.py (lost in the cut, restored). Same patterns on every line; runs alone in under 2 s and reruns no suite. |
| `board/tests/test_scout_isolation.py` | deleted (already, by 99dc6d5) | none | Meta-test on the scout_weekly base; gone before this task. It held one isolation case (median 4.2 s in the triage), no privacy case under 2 s, so nothing moved. No `tools/tests/test_scout_isolation*` ever matched. |
| `board/tests/test_discover.py` | checks removed (1 method, 1 assert) | claude/discover.md | `PromptTest.test_prompt_content` (9 phrases of discover.md) and `assertIn("value", stdin)` (a word only discover.md supplies). `test_argv_cwd_env_stdin` keeps the argv and cwd asserts. |
| `board/tests/test_overseer.py` | checks removed (4 asserts) | claude/overseer.md | 3 phrases and the 200-byte minimum of overseer.md. Kept: the prompt file exists; the launcher and settings asserts (read-only permission gate). |
| `board/tests/test_scout_draft.py` | checks removed (7 phrases) | claude/scout-draft.md (through the model's stdin) | `proposed, not approved` and the six `## …` headings, which come only from scout-draft.md. CRITICAL file, stays; kept: argv and cwd of the model run, the code-composed header and target path, the finding's text in the prompt, revision prompt, and every main-checkout-untouched and protected-path check (revert deletes files, wrong checkout loses work). Other `.md` paths are temp-repo files. |
| `tools/tests/test_plugin.zsh` | checks removed (57 checks) | claude/orchestrator.md, claude/worker.md, claude/plugin/skills/handoff/SKILL.md, README.md, docs/INSTALL.md, docs/CUSTOMIZATION.md | Removed every phrase, heading, line-number, count and negative grep on rule and doc prose (52), and the 5 greps on the free-text `description` of plugin.json (registration and presence of those hooks and mods stay checked from hooks.json and the files). CRITICAL file, stays. Kept md reads: the skills and agents exist (file list); the handoff skill's frontmatter has no `disable-model-invocation` (frontmatter parse: the lead can hand off on its own); every skill/agent name in orchestrator.md and worker.md resolves to a shipped one (reference integrity: a rule cannot name a missing skill; it still honours the `If installed` / `do not invoke` markers on that line); no `/Users/` path under `claude/` (shipped files stay portable). Other kept checks read JSON manifests, executables, symlinks, `ab_claude_args` and a headless probe: plugin loads, `engine-hold` registered first, hooks scoped, no double hook run. |
| `board/tests/test_artifacts.py` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `board/tests/test_context.py` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `board/tests/test_ctxsize.py` | kept | named in a comment or docstring only | No .md file is opened. |
| `board/tests/test_discord_feed.py` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `board/tests/test_discord_ops.py` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `board/tests/test_dream.py` | kept | claude/dream.md | Data: the model's stdin must equal the file plus the code's suffix; any wording passes. |
| `board/tests/test_dream_actions.py` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `board/tests/test_dream_check.py` | kept | ~/.local/state/agent-board/context/*.md (skipped when absent); temp files | Data: parses real context files; not rule prose. |
| `board/tests/test_dream_settings.py` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `board/tests/test_gitlab_sync.py` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `board/tests/test_ideas.py` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `board/tests/test_ideas_actions.py` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `board/tests/test_improve_adapters.py` | kept | claude/skills/docs-compose/SKILL.md, claude/worker.md (copied as base text); temp files | Data: appends a marker line to a copy and diffs it; no assert depends on the prose. |
| `board/tests/test_improve_apply.py` | kept | temp repo files | Patch, apply and revert on a scratch repo. |
| `board/tests/test_improve_class.py` | kept | none (patch text and path strings) | Classifies paths and diffs given in the test; also reads a JSON vector file. |
| `board/tests/test_improve_discord.py` | kept | temp repo files | Approval clicks on a scratch repo. |
| `board/tests/test_improve_eval.py` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `board/tests/test_improve_pick.py` | kept | claude/improve-rank.md; temp files | Data: stdin starts with the file's content, whatever it says. |
| `board/tests/test_improve_store.py` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `board/tests/test_improve_trials.py` | kept | temp repo files | Trial patches on a scratch repo. |
| `board/tests/test_metrics_append.py` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `board/tests/test_metrics_decide.py` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `board/tests/test_metrics_halves.py` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `board/tests/test_metrics_log.py` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `board/tests/test_metrics_record_usage.py` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `board/tests/test_newproject.py` | kept | named in a comment or docstring only | No .md file is opened. |
| `board/tests/test_newproject_ops.py` | kept | named in a comment or docstring only | No .md file is opened. |
| `board/tests/test_notify_watch.py` | kept | named in a comment or docstring only | No .md file is opened. |
| `board/tests/test_orchestrator_path.py` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `board/tests/test_overview.py` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `board/tests/test_overview_stall.py` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `board/tests/test_overview_watch.py` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `board/tests/test_paneclass.py` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `board/tests/test_planview.py` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `board/tests/test_relay.py` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `board/tests/test_scout_decisions.py` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `board/tests/test_scout_fetch.py` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `board/tests/test_scout_post.py` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `board/tests/test_scout_sources.py` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `board/tests/test_scout_weekly.py` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `board/tests/test_stall_wiring.py` | kept | named in a comment or docstring only | No .md file is opened. |
| `board/tests/test_watch.py` | kept | named in a comment or docstring only | No .md file is opened. |
| `board/tests/test_watch_limit.py` | kept | named in a comment or docstring only | No .md file is opened. |
| `board/tests/test_watch_runs.py` | kept | named in a comment or docstring only | No .md file is opened. |
| `board/tests/test_watch_runs_fixes.py` | kept | named in a comment or docstring only | No .md file is opened. |
| `board/tests/test_watch_runs_wiring.py` | kept | named in a comment or docstring only | No .md file is opened. |
| `board/tests/test_watch_stall.py` | kept | named in a comment or docstring only | No .md file is opened. |
| `board/tests/test_watch_wiring.py` | kept | named in a comment or docstring only | No .md file is opened. |
| `board/tests/test_worktree_lock.py` | kept | named in a comment or docstring only | No .md file is opened. |
| `engine/test/clean_env.test.js` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `engine/test/desk_cli.test.js` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `engine/test/desk_core.test.js` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `engine/test/desk_match.test.js` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `engine/test/engine_ask.test.js` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `engine/test/engine_backend.test.js` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `engine/test/engine_budget.test.js` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `engine/test/engine_cli.test.js` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `engine/test/engine_compile.test.js` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `engine/test/engine_core.test.js` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `engine/test/engine_db.test.js` | kept | none (spec path strings) | Slug function input. |
| `engine/test/engine_drop.test.js` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `engine/test/engine_helpers.js` | kept | README.md it writes in a temp repo | Test helper. |
| `engine/test/engine_hold.test.js` | kept | none (paths in a temp worktree) | Hold rules match paths. |
| `engine/test/engine_holds_core.test.js` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `engine/test/engine_integrate.test.js` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `engine/test/engine_pr_watch.test.js` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `engine/test/engine_queue.test.js` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `engine/test/engine_queue_parking.test.js` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `engine/test/engine_queue_report.test.js` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `engine/test/engine_resume.test.js` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `engine/test/engine_schedule_core.test.js` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `engine/test/engine_stale_wait.test.js` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `engine/test/engine_steps.test.js` | kept | none (spec path string) | Event fixture value. |
| `engine/test/engine_strategy.test.js` | kept | none (path strings) | Review-tier path matching. |
| `engine/test/engine_trust.test.js` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `engine/test/improve.test.js` | kept | claude/worker.md (base of a scratch patch); fake repo skill files | Data: appends a marker and checks the marker reaches the trial brief; the champion stays byte-equal. |
| `engine/test/improve_holds.test.js` | kept | temp repo files; docs/superpowers/improve/protected.txt and glob-vectors.json (not md) | Approval hold on protected paths. |
| `engine/test/improve_merge.test.js` | kept | temp repo files | Protected paths refused at merge. |
| `engine/test/manifest.test.js` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `engine/test/stale_facts.test.js` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `engine/test/trust_dialog_fixtures.test.js` | kept | fixtures/README-trust.md named in a comment | Comment only; reads .txt captures. |
| `tools/tests/check_real_dream_gate.zsh` | kept | temp run files core.md, archive.md | Manual gate check on its own scratch files. |
| `tools/tests/test_agent_dir.zsh` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `tools/tests/test_agent_trust.zsh` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `tools/tests/test_claude_config_link.zsh` | kept | claude/CLAUDE.md; scratch HOME files | Data: the repo file was not overwritten through the link. |
| `tools/tests/test_claude_orchestrator_dc.zsh` | kept | claude/orchestrator.md (copied into a scratch repo) | Data: the copied launcher needs the file to exist; content is never checked. |
| `tools/tests/test_context_inject.zsh` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `tools/tests/test_ctl_approve.zsh` | kept | named in a comment or docstring only | No .md file is opened. |
| `tools/tests/test_ctl_approve_misc.zsh` | kept | named in a comment or docstring only | No .md file is opened. |
| `tools/tests/test_ctl_dialog_press.zsh` | kept | named in a comment or docstring only | No .md file is opened. |
| `tools/tests/test_ctl_lead_restart.zsh` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `tools/tests/test_ctl_relay.zsh` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `tools/tests/test_dedicated_server.zsh` | kept | named in a comment or docstring only | No .md file is opened. |
| `tools/tests/test_desk_e2e.zsh` | kept | named in a comment or docstring only | No .md file is opened. |
| `tools/tests/test_discord_launcher.zsh` | kept | none (`INSTALL` is an output marker of a fake bun) | No .md file is opened. |
| `tools/tests/test_discord_watch.py` | kept | named in a comment or docstring only | No .md file is opened. |
| `tools/tests/test_e2e_isolation.zsh` | kept | scratch HOME skill and agent files | Install leaves the user's files untouched. |
| `tools/tests/test_fresh_path.zsh` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `tools/tests/test_handoff_arm.zsh` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `tools/tests/test_hook_gate.zsh` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `tools/tests/test_install.zsh` | kept | scratch HOME links to claude/orchestrator.md, worker.md; scratch skill files | File list: install and migrate move or keep links; no content read. |
| `tools/tests/test_night_watch_e2e.zsh` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `tools/tests/test_plan_handoff_guard.zsh` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `tools/tests/test_prompt_argv.zsh` | kept | claude/orchestrator.md, claude/worker.md (paths in argv only) | Path check: the launchers pass the rules by file. |
| `tools/tests/test_remote_ask_guard.zsh` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `tools/tests/test_run_watch_e2e.zsh` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `tools/tests/test_session_closed.zsh` | kept | temp or fixture paths only | The `.md` names are files the test writes in a temp dir, fixture data or strings passed to the code; no rule or doc file of the repo is read. |
| `tools/tests/test_tc_tmux_cwd.zsh` | kept | named in a comment or docstring only | No .md file is opened. |

## Fixtures removed

None. The removed checks read only live rule files (`claude/*.md`, the handoff skill, docs), which are product files, not fixtures. `git diff 99dc6d5 -- board/tests tools/tests/test_plugin.zsh | grep -E '^-.*fixtures'` prints nothing: no removed line named a fixture. The two meta-tests used no fixture of their own; the fixtures their cut orphaned are listed in commit 99dc6d5.
