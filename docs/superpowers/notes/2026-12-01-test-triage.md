# agent-board test triage (2026-12-01)

Which tests are critical, and which can go. Read-only classification by two analysts (board/tests; everything else), from file headers, test names and the code under test; timing and failures from the last 40 full runs in `~/.local/state/agent-board/tests/history.jsonl`. No test was run for this.

## Summary

| class | board files / s | rest files / s | total files | total s | action |
|---|---|---|---|---|---|
| CRITICAL | 43 / 1,511 | 65 / 1,092 (+29 engine files) | 108 | 2,603 | keep; the slow ones get shrunk or moved to CI |
| KEEP-SHRINK | 18 / 563 | 32 / 466 (+11 engine files) | 50 | 1,029 | keep a few cases each |
| CUT | 61 / 1,288 | 78 / 384 (+11 engine files) | 139 | 1,672 | delete now |
| CUT-WITH-CODE | 22 / 47 | 22 / 431 | 44 | 478 | delete with S1 / S3 / S4 |
| helper / fixture | 63 | 133 | 196 | – | goes with its users |

Seconds are summed medians per job (job-seconds, not wall time); the engine is one 432 s job and is counted by files. Deleting CUT now removes about 1,670 job-seconds (about a third of the suite); the stages take another 480.

**Critical means** a bug would lose the user's work or data (worktree/branch removal, merges, kills, DB writes), leak a secret or bypass a permission or approval gate, silently stall or mis-merge the engine queue, or stop agents from starting. The top ones: the worktree-safety classify/recent tests, `test_paneclass`, `test_improve_apply`, `test_discord_merge`, `test_scout_decisions`, `test_restore_engine`, `test_dream`, `test_watch_runs_fixes` (secret redaction), `test_gauth`; engine `engine_integrate`, `engine_core`, `engine_hold`, `engine_resume`, `engine_steps`, `desk_match`; `test_agent_cleanup`, `test_ctl_dialog_press`, `test_e2e_isolation`, `test_clean_env`.

## Before deleting
- Test files import each other: `test_watch_runs_fixes` (critical) imports `test_watch_runs` (S1); `test_metrics_log` and `test_metrics_record_usage` supply helpers to other metrics tests. Check importers before each delete.
- Shared fixtures: `board/tests/fixtures/dream/claude`, `fixtures/relay/*`, `tools/tests/fixtures/{approve,dialogs,discord-watch}` are used across folders.
- Gaps found: no test of the board's POST 403 without `X-Dash-Token`; `claude/plugin/mods/*.test.ts` (the kill-guard mod that survives S4) and the bridge suite are run by neither `all.zsh` nor CI; `/new-project` lives only in `#command-center`, which Decision 12 drops.
- `test_all_runner.zsh` tests `all.zsh`'s verdict on stub jobs (no reruns), classed KEEP-SHRINK, though track T1 lists it as a meta-test.

## board/tests (triage-board)


Files in the area (`git ls-files board/tests`, same set as `find` without `__pycache__`): **207**. Rows below: **207** (144 test files, 63 helper/fixture files).

Median seconds and failures come from the last 40 `"full": true` lines of `history.jsonl`; fewer than 40 runs means the job is newer. Seconds are job time under parallel load, not wall time. No test was run.

Rule used between the two cut classes: CUT-WITH-CODE when the stage-deleted code acts (presses, types, kills, restarts, gates) or feeds such an action; CUT when it only displays or reports.

| file | lines | median s | fails/40 | class | why (≤ 15 words) |
|---|---|---|---|---|---|
| test_improve_apply.py | 543 | 348.9 | 0/22 | CRITICAL | Commits/reverts on main; protected paths applied unapproved. Shrink hard. |
| test_scout_draft.py | 420 | 199.5 | 1/40 | CRITICAL | Unsure: revert deletes files; wrong checkout loses work. Shrink hard. |
| test_worktree_safety_classify.py | 283 | 152.8 | 2/40 | CRITICAL | Dirty, unmerged or in-use worktree classed safe to delete. Shrink. |
| test_dream.py | 643 | 151.3 | 1/40 | CRITICAL | Nightly model rewrite loses shared context; shrink to failure/restore cases. |
| test_worktree_safety_recent.py | 336 | 126.2 | 2/40 | CRITICAL | Sweep deletes unmerged branch or worktree outside agent dir. Shrink. |
| test_dream_actions.py | 394 | 91.6 | 0/40 | CRITICAL | Revert destroys context entries added since the run; shrink. |
| test_scout_decisions.py | 375 | 85.2 | 0/40 | CRITICAL | Commits to live main, force-removes worktrees and branches. Shrink. |
| test_worktree_board.py | 123 | 54.4 | 1/40 | CRITICAL | Stop agent removes unmerged or dirty worktree. |
| test_worktree_board_remove.py | 132 | 45.0 | 0/40 | CRITICAL | Board remove destroys worktree while its process still runs. |
| test_discord_merge.py | 362 | 44.5 | 0/40 | CRITICAL | Stale or injected merge approval merges wrong code; rewrite at S4. |
| test_worktree_safety_squash.py | 252 | 43.1 | 0/40 | CRITICAL | Squash-merge check deletes unmerged commits. |
| test_restore_engine.py | 249 | 38.4 | 0/40 | CRITICAL | After reboot an unfinished queue silently never restarts. |
| test_worktree_lock.py | 129 | 20.8 | 0/40 | CRITICAL | Removes worktree locked by live Claude, or dirty tree. |
| test_session_root_path.py | 253 | 15.2 | 0/40 | CRITICAL | Wrong root (home repo) starts agents or worktree actions there. |
| test_gauth.py | 272 | 14.8 | 0/40 | CRITICAL | Auth code or token leaks; config not 0600. |
| test_improve_store.py | 290 | 10.7 | 0/22 | CRITICAL | Unsure: engine DB writes and state transitions that gate apply. |
| test_context.py | 311 | 10.5 | 0/40 | CRITICAL | Concurrent adds or caps lose shared context entries (S5 replaces). |
| test_metrics_decide.py | 313 | 8.8 | 0/40 | CRITICAL | Unsure: `metrics gate` fails or passes engine lead-run specs. |
| test_scout_fetch.py | 580 | 6.4 | 0/40 | CRITICAL | SSRF through redirects; GitHub token sent to other hosts. |
| test_session_path.py | 101 | 6.1 | 0/40 | CRITICAL | Unsure: agent and worktree actions run in the wrong repo. |
| test_dirs.py | 235 | 5.0 | 0/40 | CRITICAL | Unsure, only token-less HTTP refusal test found; rest is listing UI. |
| test_newproject.py | 508 | 4.4 | 0/40 | CRITICAL | Unsure: bot token handling, project creation; /new-project needs command-center. |
| test_artifacts.py | 601 | 4.3 | 0/40 | CRITICAL | Plan moves/saves overwrite user files; HTTP read allowlist leaks files. |
| test_scout_sources.py | 969 | 4.0 | 0/40 | CRITICAL | URL safety and allowlist gate on added sources; shrink. |
| test_improve_trials.py | 220 | 3.2 | 0/22 | CRITICAL | Patch path escape writes outside the trial worktree. |
| test_improve_eval.py | 417 | 1.7 | 0/22 | CRITICAL | Auto-apply versus await-approval decision, breach revert. |
| test_scout_fetch_local.py | 422 | 1.7 | 0/40 | CRITICAL | Discord token leaks; links from non-allowlisted authors accepted. |
| test_watch_runs_fixes.py | 467 | 1.3 | 0/16 | CRITICAL | Secrets shown unredacted (survives S1); wrong process killed. |
| test_tc_env.py | 127 | 1.1 | 0/40 | CRITICAL | Shell/Python prompt regex or state dir drift breaks dialog detection. |
| test_ideas.py | 212 | 1.0 | 0/40 | CRITICAL | User ideas file: lost edits, concurrent writes, legacy migration (S5). |
| test_dream_check.py | 304 | 1.0 | 0/40 | CRITICAL | Validator that rejects a model rewrite dropping context entries. |
| test_improve_discord.py | 302 | 1.0 | 0/22 | CRITICAL | Unsure: approval clicks apply to main; stale/double click must refuse. |
| test_restore_tick.py | 567 | 0.9 | 0/40 | CRITICAL | After reboot leads not restarted, or restarted twice. |
| test_scout_post.py | 304 | 0.9 | 0/40 | CRITICAL | Unsure: approve click commits spec; double click must not repeat. |
| test_paneclass.py | 735 | 0.7 | 0/40 | CRITICAL | Misread pane state: keys typed into permission dialogs or busy agents. |
| test_restore.py | 261 | 0.7 | 0/40 | CRITICAL | Bad snapshot save overwrites the only record of sessions to restore. |
| test_agent_controls.py | 145 | 0.7 | 0/40 | CRITICAL | Board stop kills wrong tmux window; non-workers must be refused. |
| test_input_busy.py | 34 | 0.6 | 0/36 | CRITICAL | Board types over and submits the user's half-typed input. |
| test_newproject_ops.py | 86 | 0.6 | 0/40 | CRITICAL | Bot token leaks to logs or posts; rewrite at S4. |
| test_newproject_ssl.py | 71 | 0.4 | 0/40 | CRITICAL | Unsure: disabled TLS verification exposes bot token. |
| test_engine_lines.py | 142 | 0.4 | 0/40 | CRITICAL | Engine lines lost or repeated; lead never learns queue needs it. |
| test_improve_class.py | 122 | 0.3 | 0/22 | CRITICAL | Protected or high-risk change classified low gets auto-applied. |
| test_dream_settings.py | 65 | 0.3 | 0/40 | CRITICAL | Permission gate: wider allow rule lets nightly model write anywhere. |
| test_scout_weekly.py | 649 | 193.8 | 0/40 | KEEP-SHRINK | Keep one end-to-end, dry run, failure alert; cut skip/CLI variants. |
| test_metrics_record_usage.py | 544 | 157.3 | 0/40 | KEEP-SHRINK | Keep RecordCommand smoke (engine calls record); cut attribution variants. |
| test_metrics_append.py | 134 | 107.3 | 0/40 | KEEP-SHRINK | Engine uses `metrics has` for idempotency; keep that, one append. |
| test_discover.py | 314 | 23.3 | 0/40 | KEEP-SHRINK | Keep model env scrub and bad-reply cases; cut collect/CLI variants. |
| test_gitlab_sync.py | 498 | 17.8 | 0/40 | KEEP-SHRINK | Creates/closes real GitLab issues; keep idempotency, rate limit (S5). |
| test_metrics_log.py | 218 | 17.5 | 0/40 | KEEP-SHRINK | Engine calls `metrics start`; keep few; others import its Base. |
| test_usage.py | 1166 | 9.2 | 0/40 | KEEP-SHRINK | Cost analytics; keep ingest dedupe and price tiers. |
| test_improve_pick.py | 186 | 7.4 | 0/22 | KEEP-SHRINK | Keep reply parsing and trial-cap cases; cut failure variants. |
| test_metrics_halves.py | 165 | 6.7 | 0/22 | KEEP-SHRINK | Verdicts feed improve keep/revert; keep HalvesTest table only. |
| test_improve_adapters.py | 359 | 5.7 | 0/22 | KEEP-SHRINK | Keep one observer-to-apply round trip; cut source variants. |
| test_restore_schedule.py | 195 | 5.5 | 0/40 | KEEP-SHRINK | Keep plist and uninstall-marks-restored; cut status variants. |
| test_overview.py | 431 | 3.8 | 0/40 | KEEP-SHRINK | Digest feeds watch and Discord; keep record shape, needs-you. |
| test_ideas_actions.py | 123 | 2.6 | 0/40 | KEEP-SHRINK | Board move/edit of ideas; keep stale-409 and move. |
| test_planview.py | 441 | 2.3 | 0/40 | KEEP-SHRINK | Lead task-list resolution; keep lead matching and fallback. |
| test_ctxsize.py | 138 | 1.3 | 0/40 | KEEP-SHRINK | Engine context guard runs it; keep reader cases, cut doc estimate. |
| test_ideas_gitlab_ui.py | 101 | 0.8 | 0/40 | KEEP-SHRINK | Keep only the no-innerHTML injection case; cut link/warning UI. |
| test_agent_spawn.py | 70 | 0.6 | 0/40 | KEEP-SHRINK | Keep model/effort validation; cut index.html form pins. |
| test_findings.py | 149 | 0.5 | 0/40 | KEEP-SHRINK | Locked decision store for scout approvals; keep store and decide cases. |
| test_discord_dialogs.py | 1340 | 13.1 | 0/40 | CUT-WITH-CODE | S4. Wrong or double permission-dialog press bypasses approval. |
| test_relay.py | 829 | 6.6 | 0/40 | CUT-WITH-CODE | S1. Respawn kills busy lead or fails to restart it. |
| test_discord_feed.py | 1083 | 5.2 | 0/40 | CUT-WITH-CODE | S4. Outbox every poster writes; also feed lines and card text. |
| test_restart_orchestrator.py | 209 | 3.2 | 0/40 | CUT-WITH-CODE | S1. Restart kills busy lead or user's session. |
| test_watch_stall.py | 626 | 2.5 | 0/13 | CUT-WITH-CODE | S1. Wrong Escape interrupts agents or answers dialogs. |
| test_discord_ops.py | 1444 | 2.2 | 0/40 | CUT-WITH-CODE | S4. Only guard on ops allowlist and gauth code leak. |
| test_watch_limit.py | 330 | 2.0 | 0/13 | CUT-WITH-CODE | S1. Watch types or sends Escape during usage limit. |
| test_watch_awake_real.py | 102 | 1.9 | 0/40 | CUT-WITH-CODE | S1. One real awake-on run from the watch. |
| test_discord_controls.py | 573 | 1.8 | 0/40 | CUT-WITH-CODE | S4. allowFrom gate on Discord clicks and slash commands. |
| test_discord_wiring.py | 564 | 1.6 | 1/40 | CUT-WITH-CODE | S4. Bridge keeper and tick wiring; keeper cases move, rewrite then. |
| test_stall_wiring.py | 110 | 1.2 | 0/13 | CUT-WITH-CODE | S1. Escape sender wiring into real panes. |
| test_watch_runs_wiring.py | 58 | 0.9 | 0/23 | CUT-WITH-CODE | S1. Teammate line typed over pending input. |
| test_discord_lead_line.py | 135 | 0.8 | 0/5 | CUT-WITH-CODE | S4. Click lines refused, not held, when no lead runs. |
| test_discord_gates.py | 219 | 0.8 | 0/40 | CUT-WITH-CODE | S4. User gate marked done only by allowlisted click. |
| test_watch_runs.py | 359 | 0.6 | 0/23 | CUT-WITH-CODE | S1. Run watch kills the wrong process. |
| test_watch_wiring.py | 67 | 0.6 | 0/40 | CUT-WITH-CODE | S1. Watch wiring into the overview tick. |
| test_orchestrator_path.py | 78 | 0.5 | 0/40 | CUT-WITH-CODE | S1. Relay respawn fails to start lead. |
| test_overview_stall.py | 128 | 0.5 | 0/13 | CUT-WITH-CODE | S1. Inputs deciding the stall watch's Escape. |
| test_watch.py | 216 | 0.4 | 0/40 | CUT-WITH-CODE | S1. Night watch silent: stalled queue unnoticed. |
| test_overview_watch.py | 147 | 0.4 | 0/40 | CUT-WITH-CODE | S1. Inputs deciding night watch nudges. |
| test_notify_watch.py | 113 | 0.3 | 0/40 | CUT-WITH-CODE | S1. Stall conditions that trigger watch nudges. |
| test_overseer.py | 77 | 0.3 | 1/40 | CUT-WITH-CODE | S1. Overseer read-only permission settings; gate while it runs. |
| test_metrics_backfill_privacy.py | 77 | 337.0 | 0/40 | CUT | Meta-test rerunning metrics tests; move committed-log privacy case first. |
| test_metrics_record_git.py | 531 | 335.9 | 0/40 | CUT | Analytics git resolution; 39 near-variants; record failure never blocks. |
| test_metrics_backfill.py | 260 | 171.4 | 1/40 | CUT | Rarely used backfill; real-repo appendix comparison. |
| test_metrics_tasks_log.py | 373 | 151.5 | 0/40 | CUT | Per-task analytics log and backfill. |
| test_metrics_record_manifest.py | 175 | 27.2 | 0/40 | CUT | Analytics manifest fields. |
| test_poll_efficiency.py | 246 | 25.7 | 0/40 | CUT | Performance pins on tmux exec counts and ETags. |
| test_discover_repo.py | 462 | 24.4 | 0/40 | CUT | Candidate finders (TODOs, rulings, dependencies); analytics. |
| test_discover_nightly.py | 378 | 22.9 | 0/40 | CUT | Nightly discovery digest runner; low-value digest. |
| test_metrics_report.py | 414 | 22.8 | 0/40 | CUT | Analytics report text; queue report step only reads it. |
| test_metrics_weekly.py | 483 | 18.8 | 0/40 | CUT | Weekly analytics digest. |
| test_metrics_recommend.py | 425 | 18.5 | 0/40 | CUT | Model recommendations for analytics report. |
| test_reload.py | 146 | 16.6 | 0/40 | CUT | Dev self-reload of board server; timing based. |
| test_scout_schedule.py | 243 | 10.3 | 0/40 | CUT | LaunchAgent plists; schedule near-duplicate. |
| test_stall_watch_real.py | 167 | 9.2 | 1/13 | CUT | Real-timing S1 watch run, failed 1/13; unit tests cover it. |
| test_metrics_control.py | 108 | 9.2 | 0/40 | CUT | Control-token share analytics; imports record_usage Base. |
| test_metrics_fixwave.py | 93 | 7.7 | 0/40 | CUT | Metrics path resolution fixes; analytics. |
| test_discover_schedule.py | 230 | 7.0 | 0/40 | CUT | LaunchAgent plist; schedule near-duplicate. |
| test_analytics_schedule.py | 227 | 6.9 | 0/40 | CUT | LaunchAgent plist; near-duplicate of four other schedule tests. |
| test_dream_schedule.py | 196 | 6.2 | 0/40 | CUT | LaunchAgent plist; schedule near-duplicate. |
| test_overview_api.py | 163 | 6.1 | 0/40 | CUT | Mostly overseer spawn and home page payload; S1 code. |
| test_scout_pack.py | 188 | 6.0 | 0/40 | CUT | Weekly context pack for scout digest. |
| test_scout_eval.py | 242 | 4.9 | 0/40 | CUT | Model output filtering for weekly digest. |
| test_metrics_gate_k1.py | 103 | 4.3 | 0/40 | CUT | One gate config's verdicts; metrics_decide covers gate logic. |
| test_scout_isolation.py | 69 | 4.2 | 3/40 | CUT | Meta-test rerunning scout_weekly base; flaky 3/40. |
| test_taskwin_cli.py | 253 | 3.7 | 0/40 | CUT | Tasks window CLI and keys; cosmetic. |
| test_metrics_analyze.py | 445 | 3.4 | 0/40 | CUT | Analytics trends and flags. |
| test_overview_home_ui.py | 222 | 3.0 | 0/40 | CUT | Home page UI logic and contrast; cosmetic. |
| test_activity.py | 145 | 2.6 | 0/40 | CUT | Activity drawer UI and API; cosmetic board feature. |
| test_metrics_ask.py | 68 | 2.4 | 0/40 | CUT | Analytics on asks; engine treats append failure as non-blocking. |
| test_discord_ideas_wiring.py | 232 | 1.3 | 0/40 | CUT | Wiring for /ideas; ops and overseer routes die in S4/S1. |
| test_discord_ideas.py | 450 | 1.3 | 0/40 | CUT | Discord /ideas buttons; rarely used; ideas.py tested separately. |
| test_taskwin_screens.py | 414 | 0.8 | 0/40 | CUT | Tasks window screens; cosmetic. |
| test_ideas_kick.py | 185 | 0.8 | 0/40 | CUT | Background GitLab sync kick; rarely used, S5 removes. |
| test_terminal_session.py | 89 | 0.8 | 0/40 | CUT | Hides the landing tmux card; cosmetic. |
| test_ideas_switch.py | 75 | 0.8 | 0/40 | CUT | Board UI redraw on project switch; cosmetic. |
| test_discord_badge.py | 118 | 0.7 | 0/40 | CUT | Cosmetic Discord badge on lead card. |
| test_notify.py | 230 | 0.7 | 0/40 | CUT | Notification banners and text; S1 deletes idle alerts. |
| test_lead_state_wiring.py | 135 | 0.6 | 0/36 | CUT | S1 code; wiring of the lead status file. |
| test_server_warning.py | 42 | 0.6 | 0/40 | CUT | Cosmetic server warning caching. |
| test_artifacts_switch.py | 73 | 0.6 | 0/40 | CUT | Board UI redraw on project switch; cosmetic. |
| test_lead_state.py | 265 | 0.6 | 0/36 | CUT | S1 code; status file for display, transcript reading. |
| test_analytics_post.py | 268 | 0.6 | 0/40 | CUT | Weekly analytics Discord post; analytics feature. |
| test_dream_discord.py | 173 | 0.6 | 0/40 | CUT | Dream notification text and click relay. |
| test_discover_post.py | 354 | 0.6 | 0/40 | CUT | Discovery digest post and File/Dismiss clicks. |
| test_taskwin.py | 622 | 0.6 | 0/40 | CUT | Tasks window rendering; cosmetic. |
| test_server_bind.py | 29 | 0.6 | 0/40 | CUT | Startup DNS delay seen on macOS CI. |
| test_ideas_dropped_ui.py | 92 | 0.6 | 0/40 | CUT | "Show dropped" UI toggle. |
| test_discord_digest.py | 163 | 0.5 | 0/40 | CUT | Daily digest post. |
| test_metrics_lead.py | 408 | 0.5 | 0/40 | CUT | Lead handoff analytics. |
| test_taskwin_hist.py | 207 | 0.5 | 0/40 | CUT | Tasks window history; pins real repo ledgers. |
| test_server_warn_ui.py | 40 | 0.4 | 0/40 | CUT | Warning banner UI. |
| test_discover_tests.py | 273 | 0.4 | 0/40 | CUT | Flaky/slow test finder; analytics. |
| test_ticker.py | 186 | 0.4 | 0/40 | CUT | Discord status line text. |
| test_feed_engine_specs.py | 100 | 0.4 | 0/40 | CUT | Suppresses duplicate Discord posts; notification noise only, S4 replaces. |
| test_metrics_tasks.py | 441 | 0.3 | 0/40 | CUT | Per-task analytics parsing. |
| test_ideas_issue.py | 96 | 0.3 | 0/40 | CUT | GitLab token parsing on idea lines; rarely used, S5 removes. |
| test_taskwin_state.py | 173 | 0.3 | 0/40 | CUT | Tasks window state and journal; cosmetic. |
| test_server_cwd.py | 57 | 0.3 | 0/40 | CUT | tmux cwd warning, Linux suffix case. |
| test_taskwin_ui.py | 135 | 0.3 | 0/40 | CUT | Tasks window key handling; cosmetic. |
| test_scout_docs.py | 26 | 0.3 | 0/40 | CUT | Wording pins on orchestrator.md, README, INSTALL. |
| test_boundary_rules.py | 46 | 0.3 | 0/40 | CUT | Wording pins on orchestrator.md and handoff skill; S3 deletes both. |
| fake_glab.py | 53 | – | – | helper | helper — goes with its users: gitlab_sync. |
| fixtures/agent-status/README.md | 6 | – | – | helper | helper — goes with its users: overview, paneclass. |
| fixtures/agent-status/busy-tool.json | 1 | – | – | helper | helper — goes with its users: overview, overview_api, paneclass. |
| fixtures/agent-status/old.json | 1 | – | – | helper | helper — goes with its users: overview, paneclass. |
| fixtures/agent-status/real-new-fields.json | 1 | – | – | helper | helper — goes with its users: overview, paneclass. |
| fixtures/agent-status/waiting-permission.json | 1 | – | – | helper | helper — goes with its users: overview, paneclass. |
| fixtures/agent-status/waiting-question.json | 1 | – | – | helper | helper — goes with its users: overview, paneclass. |
| fixtures/ctxsize/README.md | 35 | – | – | helper | helper — goes with its users: ctxsize. |
| fixtures/ctxsize/lead.jsonl | 10 | – | – | helper | helper — goes with its users: ctxsize. |
| fixtures/discord_feed/ledgers/drt/progress.md | 82 | – | – | helper | helper — goes with its users: discord_feed. |
| fixtures/discord_feed/ledgers/ea1/progress.md | 88 | – | – | helper | helper — goes with its users: discord_feed. |
| fixtures/discord_feed/tasks/1.json | 18 | – | – | helper | helper — goes with its users: discord_feed. |
| fixtures/discord_feed/tasks/19.json | 10 | – | – | helper | helper — goes with its users: discord_feed. |
| fixtures/discord_feed/tasks/3.json | 20 | – | – | helper | helper — goes with its users: discord_feed. |
| fixtures/dream/claude | 120 | – | – | helper | helper — goes with its users: dream, dream_actions; also tools/tests/test_ctl_dream.zsh. |
| fixtures/fake_claude_recommend.sh | 11 | – | – | helper | helper — goes with its users: metrics_recommend, metrics_weekly; all CUT. |
| fixtures/glab/get-404.txt | 26 | – | – | helper | helper — goes with its users: gitlab_sync. |
| fixtures/glab/list-empty-200.txt | 34 | – | – | helper | helper — goes with its users: gitlab_sync. |
| fixtures/metrics/remote-access-progress.md | 107 | – | – | helper | helper — goes with its users: metrics_record_git; all CUT. |
| fixtures/metrics/remote-access.tasks.json | 70 | – | – | helper | helper — goes with its users: metrics_record_git; all CUT. |
| fixtures/planview/README.md | 10 | – | – | helper | helper — goes with its users: planview, overview, taskwin_cli. |
| fixtures/planview/artifacts-proj.jsonl | 2 | – | – | helper | helper — goes with its users: planview, overview, taskwin_cli. |
| fixtures/planview/repo/docs/superpowers/plans/2026-01-01-demo.md.tasks.json | 29 | – | – | helper | helper — goes with its users: planview, overview, taskwin_cli. |
| fixtures/planview/sessions/1001.json | 24 | – | – | helper | helper — goes with its users: planview, overview, taskwin_cli. |
| fixtures/planview/sessions/1002.json | 24 | – | – | helper | helper — goes with its users: planview, overview, taskwin_cli. |
| fixtures/planview/tasks/session-11111111/1.json | 14 | – | – | helper | helper — goes with its users: planview, overview, taskwin_cli. |
| fixtures/planview/tasks/session-11111111/2.json | 14 | – | – | helper | helper — goes with its users: planview, overview, taskwin_cli. |
| fixtures/planview/tasks/session-11111111/3.json | 13 | – | – | helper | helper — goes with its users: planview, overview, taskwin_cli. |
| fixtures/planview/tasks/session-22222222/1.json | 9 | – | – | helper | helper — goes with its users: planview, overview, taskwin_cli. |
| fixtures/relay/README.md | 7 | – | – | helper | helper — goes with its users: relay, paneclass. |
| fixtures/relay/idle-lead-tasklist.txt | 22 | – | – | helper | helper — goes with its users: relay, paneclass. |
| fixtures/relay/working-lead.txt | 22 | – | – | helper | helper — goes with its users: relay, paneclass. |
| fixtures/scout/anthropic_engineering.index.html | 4 | – | – | helper | helper — goes with its users: scout_fetch. |
| fixtures/scout/anthropic_news.index.html | 4 | – | – | helper | helper — goes with its users: scout_fetch. |
| fixtures/scout/api_release_notes.html | 0 | – | – | helper | helper — goes with its users: scout_fetch. |
| fixtures/scout/cc_changelog-changed.html | 0 | – | – | helper | helper — goes with its users: scout_fetch. |
| fixtures/scout/cc_changelog-navonly.html | 0 | – | – | helper | helper — goes with its users: scout_fetch. |
| fixtures/scout/cc_changelog.html | 0 | – | – | helper | helper — goes with its users: scout_fetch. |
| fixtures/scout/changelog.md | 56 | – | – | helper | helper — goes with its users: scout_fetch. |
| fixtures/scout/claude_blog_rss.xml | 28 | – | – | helper | helper — goes with its users: scout_fetch, scout_sources, scout_weekly. |
| fixtures/scout/claude_com_blog.index.html | 6 | – | – | helper | helper — orphan, no user found by grep; safe to delete. |
| fixtures/scout/models_overview.html | 0 | – | – | helper | helper — goes with its users: scout_fetch. |
| fixtures/scout/npm.json | 1 | – | – | helper | helper — goes with its users: scout_fetch. |
| fixtures/scout/plugins_installed.json | 25 | – | – | helper | helper — goes with its users: scout_fetch_local, scout_sources. |
| fixtures/scout/plugins_known_marketplaces.json | 17 | – | – | helper | helper — goes with its users: scout_fetch_local. |
| fixtures/scout/pricing.html | 0 | – | – | helper | helper — goes with its users: scout_fetch. |
| fixtures/scout/sp_remote.json | 21 | – | – | helper | helper — goes with its users: scout_fetch_local. |
| fixtures/stall/fake_claude.c | 42 | – | – | helper | helper — goes with its users: stall_watch_real; all CUT. |
| fixtures/taskwin/narrow.txt | 8 | – | – | helper | helper — goes with its users: taskwin; all CUT. |
| fixtures/taskwin/wide.txt | 11 | – | – | helper | helper — goes with its users: taskwin; all CUT. |
| fixtures/usage/fable-5-2.jsonl | 10 | – | – | helper | helper — goes with its users: usage. |
| fixtures/usage/fable-teammate.jsonl | 30 | – | – | helper | helper — goes with its users: usage. |
| fixtures/usage/haiku-long-prompt.jsonl | 61 | – | – | helper | helper — goes with its users: usage. |
| fixtures/usage/haiku-with-subagent.jsonl | 5 | – | – | helper | helper — goes with its users: usage. |
| fixtures/usage/haiku-with-subagent/subagents/agent-ab2f85c014a90b86f.jsonl | 2 | – | – | helper | helper — goes with its users: usage. |
| fixtures/usage/opus-1m.jsonl | 5 | – | – | helper | helper — goes with its users: usage. |
| fixtures/usage/opus-lead.jsonl | 4 | – | – | helper | helper — goes with its users: usage. |
| fixtures/usage/opus-teammate.jsonl | 4 | – | – | helper | helper — goes with its users: usage. |
| fixtures/usage/sonnet-lead.jsonl | 9 | – | – | helper | helper — goes with its users: usage. |
| improve_fixtures.py | 31 | – | – | helper | helper — goes with its users: 7 tests (improve_*). |
| metrics_fixtures.py | 20 | – | – | helper | helper — goes with its users: 7 tests (metrics_*). |
| worktree_board_fixtures.py | 75 | – | – | helper | helper — goes with its users: worktree_board, worktree_board_remove. |
| worktree_fixtures.py | 157 | – | – | helper | helper — goes with its users: 5 tests (worktree_*). |


## tools, engine, bridge, hooks, skills, statusline (triage-rest)

## Table

Sorted by class (CRITICAL, KEEP-SHRINK, CUT-WITH-CODE, CUT, helper), then median seconds descending. Engine rows show test counts instead of seconds; the engine job is red 19/40, so `fails/40` for them is the whole job. CUT-WITH-CODE names its stage in the why column.

| file | lines | median s | fails/40 | class | why (≤ 15 words) |
|---|---|---|---|---|---|
| `tools/tests/test_trust.py` | 566 | 170.2 | 0/2 | CRITICAL | tmux-ctl trust edits ~/.claude.json: only one key, bad JSON untouched (170 s, shrink) |
| `tools/tests/test_install.zsh` | 277 | 108.0 | 0/40 | CRITICAL | install/migrate/uninstall rewrite ~/.claude and tmux.conf; backups (108 s, shrinkable) |
| `tools/tests/test_engine_start.zsh` | 194 | 94.8 | 0/40 | CRITICAL | engine start: one per project, clean lead env; queue never starts otherwise (95 s) |
| `tools/tests/test_claude_orchestrator_dc.zsh` | 286 | 92.2 | 0/40 | CRITICAL | lead launcher args and channel choice: a wrong line means no lead (slow, shrinkable) |
| `tools/tests/test_ctl_dialog_press.zsh` | 222 | 86.6 | 0/40 | CRITICAL | the one actuator: keys answer a dialog only if screen equals --expect |
| `tools/tests/test_ctl_awake.zsh` | 425 | 82.0 | 0/40 | CRITICAL | keep-awake hold and sudo disablesleep: queue sleeps or setting left on (165 checks) |
| `tools/tests/test_ctl_dialog_show.zsh` | 272 | 76.2 | 0/40 | CRITICAL | parse of the dialog the approver sees; unsure vs shrink, pure parser, shrinkable |
| `tools/tests/test_ctl_lanes.zsh` | 53 | 50.3 | 1/40 | CRITICAL | lane reaping closes windows: must spare a running command (unsure vs shrink) |
| `tools/tests/test_agent_trust.zsh` | 83 | 30.6 | 0/2 | CRITICAL | folder trust written to claude.json before worker starts; scratch HOME |
| `tools/tests/test_ctl_wait_gone.zsh` | 99 | 28.4 | 0/40 | CRITICAL | kills leftover teammate windows at timeout; exact-name match only |
| `tools/tests/test_dedicated_server.zsh` | 179 | 28.3 | 0/40 | CRITICAL | resolver must pick agent-board tmux server, never the user server (unsure vs shrink) |
| `tools/tests/test_ctl_discord.zsh` | 200 | 27.9 | 0/40 | CRITICAL | bot token and access.json allowlist writes: mode 600, no secret echoed |
| `tools/tests/test_agent_cleanup.zsh` | 77 | 21.7 | 0/40 | CRITICAL | worktree/branch removal: live, dirty and held worktrees must survive |
| `tools/tests/test_claude_config_link.zsh` | 69 | 20.9 | 0/40 | CRITICAL | links ~/.claude config: backs up user files, never clobbers or follows links |
| `tools/tests/test_e2e_isolation.zsh` | 120 | 19.4 | 0/40 | CRITICAL | install and use leave user ~/.claude, tmux conf and own tmux server untouched |
| `tools/tests/test_ctl_project.zsh` | 111 | 17.1 | 0/40 | CRITICAL | project new/start: refuses non-empty folders, removes only its own failed clone |
| `tools/tests/test_agent_dir.zsh` | 74 | 15.9 | 0/40 | CRITICAL | launch line --dir/--resume and ENGINE_ vars: engine jobs start in right worktree |
| `tools/tests/test_plugin.zsh` | 237 | 15.5 | 0/40 | CRITICAL | manifest valid, engine-hold registered first; about 60 rule-prose pins can go |
| `tools/tests/test_discord_launcher.zsh` | 176 | 14.5 | 0/40 | CRITICAL | lead starts without a Discord token; token never in argv; node version gate |
| `tools/tests/test_clean_env.zsh` | 92 | 14.1 | 0/1 | CRITICAL | leaked Claude session variables (a token) must not reach servers, panes, engine |
| `claude/skills/docs-report/tests/test_cloud_read.py` | 244 | 13.3 (job shared by its files) | 0/40 | CRITICAL | read-only allowlist for gcloud/bq: mutating forms must never run |
| `tools/tests/test_agent_launch.zsh` | 74 | 13.1 | 0/40 | CRITICAL | long task reaches claude intact; launch files mode 600; bad names refused |
| `tools/tests/test_session_closed.zsh` | 50 | 10.2 | 0/40 | CRITICAL | session-closed hook deletes project state: hostile names run nothing, delete nothing |
| `claude/hooks/tests/test-superpowers-hook.sh` | 101 | 9.4 | 0/40 | CRITICAL | Stop-guard short-circuit; a wrong skip bypasses user-gate revalidation |
| `tools/tests/test_lead_stop_guard.zsh` | 106 | 8.4 | 0/40 | CRITICAL | lead cannot end turn with teammates pending or handoff unrelayed; else work stops |
| `tools/tests/test_restore_e2e.zsh` | 90 | 6.7 | 0/40 | CRITICAL | reboot restore recreates leads and restarts unfinished engine queues |
| `tools/tests/test_prompt_argv.zsh` | 49 | 5.5 | 0/40 | CRITICAL | every launcher passes rules by file and session env; lead marker set |
| `tools/tests/test_agent_name_guard.zsh` | 37 | 3.3 | 0/40 | CRITICAL | gate denying unnamed or fork agents; unsure vs shrink, small and cheap |
| `claude/hooks/tests/test-engine-hold.sh` | 69 | 3.3 | 0/28 | CRITICAL | the approval gate for engine workers: held calls denied, fails closed |
| `tools/tests/test_superpowers_hook.zsh` | 68 | 2.4 | 0/40 | CRITICAL | plugin-guard resolution: a miss silently skips user-gate revalidation (cheap) |
| `claude/hooks/tests/test-discord-env-scrub.sh` | 48 | 1.4 | 0/40 | CRITICAL | bot token and state dir never reach Bash-tool shells; no second gateway |
| `tools/tests/test_install_lib.py` | 199 | 0.3 | 0/40 | CRITICAL | strips our entries from settings.json/tmux.conf; leaves non-canonical files alone |
| `engine/test/clean_env.test.js` | 107 | n/a (one engine job; 4 tests) | n/a (engine job 19/40) | CRITICAL | leaked Claude env must not reach engine panes and tmux servers |
| `engine/test/desk_cli.test.js` | 292 | n/a (one engine job; 15 tests) | n/a (engine job 19/40) | CRITICAL | inbox-add is the Discord to engine input path; preflight counts desk work |
| `engine/test/desk_core.test.js` | 919 | n/a (one engine job; 30 tests) | n/a (engine job 19/40) | CRITICAL | desk skip kills the running suite; confirm, pause, status; no stuck locks |
| `engine/test/desk_match.test.js` | 114 | n/a (one engine job; 10 tests) | n/a (engine job 19/40) | CRITICAL | never-list refuses push, access, permission asks from Discord; exact command words |
| `engine/test/desk_pass.test.js` | 62 | n/a (one engine job; 6 tests) | n/a (engine job 19/40) | CRITICAL | one-time Confirm pass: expired, used or mismatched pass refused |
| `engine/test/engine_backend.test.js` | 589 | n/a (one engine job; 34 tests) | n/a (engine job 19/40) | CRITICAL | starting and closing worker panes, usage-limit detection, adopting running jobs |
| `engine/test/engine_budget.test.js` | 319 | n/a (one engine job; 14 tests) | n/a (engine job 19/40) | CRITICAL | attempt and token caps park a looping spec; unsure vs shrink |
| `engine/test/engine_cli.test.js` | 618 | n/a (one engine job; 35 tests) | n/a (engine job 19/40) | CRITICAL | engine CLI exit codes, enqueue symlink escape refused, run beside unfinished spec |
| `engine/test/engine_compile.test.js` | 176 | n/a (one engine job; 10 tests) | n/a (engine job 19/40) | CRITICAL | plan compile and report parsing: wrong parse runs the wrong work |
| `engine/test/engine_core.test.js` | 1944 | n/a (one engine job; 78 tests) | n/a (engine job 19/40) | CRITICAL | the state machine: plan to done, retry, park, resume (1,944 lines, shrinkable) |
| `engine/test/engine_db.test.js` | 363 | n/a (one engine job; 18 tests) | n/a (engine job 19/40) | CRITICAL | schema, migration of aged databases, transactions: DB writes must not corrupt |
| `engine/test/engine_drop.test.js` | 500 | n/a (one engine job; 18 tests) | n/a (engine job 19/40) | CRITICAL | drop never applies a held approve; refuses running or integrating specs |
| `engine/test/engine_hold.test.js` | 376 | n/a (one engine job; 25 tests) | n/a (engine job 19/40) | CRITICAL | approval hold rules: rm/write outside worktree, push, held without a pass |
| `engine/test/engine_holds_core.test.js` | 637 | n/a (one engine job; 25 tests) | n/a (engine job 19/40) | CRITICAL | approve/deny/fail of a held call: one pass, exact resume, no double job |
| `engine/test/engine_inbox.test.js` | 241 | n/a (one engine job; 12 tests) | n/a (engine job 19/40) | CRITICAL | inbox drain and signal acceptance: answers applied once, bad rows rolled back |
| `engine/test/engine_integrate.test.js` | 1260 | n/a (one engine job; 59 tests) | n/a (engine job 19/40) | CRITICAL | merge, revert on red, never push main, worktree removal, locks (1,260 lines) |
| `engine/test/engine_locks.test.js` | 127 | n/a (one engine job; 8 tests) | n/a (engine job 19/40) | CRITICAL | suite and main locks stop two merges or suites at once |
| `engine/test/engine_pr_watch.test.js` | 628 | n/a (one engine job; 36 tests) | n/a (engine job 19/40) | CRITICAL | merges a PR only when checks are green; pulls main safely |
| `engine/test/engine_queue.test.js` | 682 | n/a (one engine job; 19 tests) | n/a (engine job 19/40) | CRITICAL | queue runner: enqueue, start, gates, stale batch rows, lead lines |
| `engine/test/engine_queue_parking.test.js` | 632 | n/a (one engine job; 16 tests) | n/a (engine job 19/40) | CRITICAL | parked specs: queue proceeds, ends once, answers resume in order |
| `engine/test/engine_queue_report.test.js` | 429 | n/a (one engine job; 21 tests) | n/a (engine job 19/40) | CRITICAL | report commit touches live checkout: only listed paths; render cases cuttable |
| `engine/test/engine_rebuild.test.js` | 124 | n/a (one engine job; 9 tests) | n/a (engine job 19/40) | CRITICAL | rebuild --apply rewrites the DB: refuses with a live lock, keeps backup |
| `engine/test/engine_resume.test.js` | 403 | n/a (one engine job; 7 tests) | n/a (engine job 19/40) | CRITICAL | kill at every event kind, resume: same outcome, no double merge |
| `engine/test/engine_steps.test.js` | 299 | n/a (one engine job; 14 tests) | n/a (engine job 19/40) | CRITICAL | step idempotency: merge, push, commit and worktree_remove run exactly once |
| `engine/test/engine_strategy.test.js` | 796 | n/a (one engine job; 50 tests) | n/a (engine job 19/40) | CRITICAL | pure decisions: red bounces, review tiers, never merge on red; cheap |
| `engine/test/engine_trust.test.js` | 554 | n/a (one engine job; 27 tests) | n/a (engine job 19/40) | CRITICAL | worker folder trust: write guard, dialog detection, fresh attempt on approve |
| `engine/test/improve_holds.test.js` | 437 | n/a (one engine job; 19 tests) | n/a (engine job 19/40) | CRITICAL | protected files held for engine workers; weekly schedule half cuttable |
| `engine/test/improve_merge.test.js` | 247 | n/a (one engine job; 13 tests) | n/a (engine job 19/40) | CRITICAL | engine merge-branch: one commit on main, protected paths refused |
| `engine/test/trust_dialog_fixtures.test.js` | 25 | n/a (one engine job; 2 tests) | n/a (engine job 19/40) | CRITICAL | trust-dialog detection line against real captures (2 tests) |
| `tools/discord-bridge/test/bridge.test.js` | 1063 | n/a (not in all.zsh; 93 tests) | n/a | CRITICAL | outbox send, allowlist on every click, file exfil guard; prompt op goes with S4 |
| `tools/discord-bridge/test/commands.test.js` | 591 | n/a (not in all.zsh; 53 tests) | n/a | CRITICAL | slash commands authorize allowlisted users only; ops half goes with S4 |
| `tools/discord-bridge/test/desk.test.js` | 891 | n/a (not in all.zsh; 60 tests) | n/a | CRITICAL | Discord to engine desk: user-only answers, Start confirm, cards once |
| `tools/tests/check_real_dream_gate.zsh` | 149 | n/a (not run by all.zsh) | n/a | CRITICAL | manual: real claude proves the dream permission gate; 0 suite seconds |
| `tools/tests/test_all_runner.zsh` | 522 | 126.1 | 0/40 | KEEP-SHRINK | all.zsh verdict/exit/history on stubs (not a rerun); spec T1 lists it for deletion |
| `tools/tests/test_desk_e2e.zsh` | 91 | 49.1 | 0/6 | KEEP-SHRINK | desk end to end as production runs it; keep one real run |
| `tools/tests/test_bg_parallel.zsh` | 13 | 42.6 | 0/40 | KEEP-SHRINK | concurrent runs must not interleave typed lines; 42 s for 2 checks |
| `tools/tests/test_run_long_line.zsh` | 72 | 39.7 | 0/40 | KEEP-SHRINK | long commands reach a fresh lane intact, not truncated; 40 s |
| `tools/tests/test_run_summary.zsh` | 64 | 38.3 | 0/40 | KEEP-SHRINK | keep truthful exit through a pipe; cut summary flavours and cap races |
| `tools/tests/test_ctl_discord_channel.zsh` | 160 | 26.1 | 0/40 | KEEP-SHRINK | bridge start/stop refusals and status; keep refusals and stop, cut the rest |
| `tools/tests/test_layout.zsh` | 60 | 24.8 | 0/40 | KEEP-SHRINK | dev layout migration keeps busy user windows; cut cosmetic window checks |
| `tools/tests/test_ctl_busy.zsh` | 17 | 22.7 | 0/40 | KEEP-SHRINK | never type into a busy pane; one case is enough |
| `tools/tests/test_bg.zsh` | 24 | 21.1 | 0/40 | KEEP-SHRINK | tmux-ctl run/send records, user shell untouched; keep run, record, list |
| `tools/tests/test_discord_holder.zsh` | 99 | 20.1 | 0/40 | KEEP-SHRINK | detects live holder of bot state dir; keep real process-tree cases |
| `tools/tests/test_ctl_discord_send.zsh` | 109 | 10.9 | 0/40 | KEEP-SHRINK | file send limits and no token in state or output; cut usage lines |
| `tools/tests/test_teammate_window.zsh` | 43 | 8.8 | 0/40 | KEEP-SHRINK | teammate panes move to their own window; wait-gone and stop guard rely on it |
| `tools/tests/test_agent_model.zsh` | 42 | 7.6 | 0/40 | KEEP-SHRINK | model/effort flags and refusals; keep default and one bad value |
| `tools/tests/test_fresh_path.zsh` | 57 | 5.9 | 0/40 | KEEP-SHRINK | fresh install finds tmux and helpers; keep the three resolution cases |
| `tools/tests/test_shutdown_record.zsh` | 65 | 5.7 | 0/40 | KEEP-SHRINK | feeds the lead stop guard its pending names; keep dedupe and fail-open |
| `tools/tests/test_context_inject.zsh` | 87 | 5.7 | 0/40 | KEEP-SHRINK | SessionStart injection (becomes the project card); keep cap and no-file cases |
| `tools/tests/test_agent_env.zsh` | 61 | 4.4 | 0/40 | KEEP-SHRINK | worker env, --env passthrough; keep three cases, nudge-off part dies with S4 |
| `tools/tests/test_plan_handoff_guard.zsh` | 31 | 2.4 | 0/40 | KEEP-SHRINK | denies the handoff question that would block a lead; S4 merges two guards |
| `tools/tests/test_harness.zsh` | 17 | 1.9 | 0/40 | KEEP-SHRINK | lib.zsh teardown never touches the live server; cheap guard of every test |
| `tools/tests/test_tc_tmux_cwd.zsh` | 21 | 1.9 | 0/40 | KEEP-SHRINK | tmux server starts from HOME so panes never land in a deleted dir |
| `engine/test/engine_ask.test.js` | 315 | n/a (one engine job; 8 tests) | n/a (engine job 19/40) | KEEP-SHRINK | park kind and recommendation plumbing; keep one park case, cut metrics line |
| `engine/test/engine_evidence.test.js` | 72 | n/a (one engine job; 7 tests) | n/a (engine job 19/40) | KEEP-SHRINK | pure text of parked question and rerun argv; keep rerunArgv |
| `engine/test/engine_migrate.test.js` | 409 | n/a (one engine job; 19 tests) | n/a (engine job 19/40) | KEEP-SHRINK | one-time plist migration done; keep wake install and leak guard |
| `engine/test/engine_schedule.test.js` | 198 | n/a (one engine job; 10 tests) | n/a (engine job 19/40) | KEEP-SHRINK | schedule rows CLI; keep add, rm and project scoping |
| `engine/test/engine_schedule_core.test.js` | 292 | n/a (one engine job; 11 tests) | n/a (engine job 19/40) | KEEP-SHRINK | schedule rows in a running engine; keep the kill-resume case |
| `engine/test/engine_schedule_rules.test.js` | 99 | n/a (one engine job; 9 tests) | n/a (engine job 19/40) | KEEP-SHRINK | daily/weekly/every rules and DST; cheap pure table |
| `engine/test/engine_stale_wait.test.js` | 311 | n/a (one engine job; 13 tests) | n/a (engine job 19/40) | KEEP-SHRINK | stale wait re-posts at 30/90 min; keep not-twice-across-restart |
| `engine/test/engine_wake.test.js` | 369 | n/a (one engine job; 18 tests) | n/a (engine job 19/40) | KEEP-SHRINK | launchd wake heartbeat: due rows run once, lock respected |
| `engine/test/improve.test.js` | 380 | n/a (one engine job; 18 tests) | n/a (engine job 19/40) | KEEP-SHRINK | trial overlays and variants; keep no-write-in-main-checkout cases |
| `engine/test/manifest.test.js` | 185 | n/a (one engine job; 17 tests) | n/a (engine job 19/40) | KEEP-SHRINK | plan manifest and findPlan decide which plan enqueue runs |
| `engine/test/stale_facts.test.js` | 181 | n/a (one engine job; 21 tests) | n/a (engine job 19/40) | KEEP-SHRINK | stale check gates spec start; facts and append cases are analytics |
| `tools/discord-bridge/test/outbox.test.js` | 97 | n/a (not in all.zsh; 8 tests) | n/a | KEEP-SHRINK | outbox ordering and failed/ handling; fold into bridge tests |
| `tools/tests/test_ctl_relay.zsh` | 149 | 57.8 | 0/40 | CUT-WITH-CODE | S1 deletes relay; until then guards lead-only relay and handoff marks |
| `tools/tests/test_discord_always_on.zsh` | 153 | 53.2 | 2/40 | CUT-WITH-CODE | S1 deletes the watchdog; checks user typed text is untouched, flaky 2/40 |
| `tools/tests/test_ctl_lead_restart.zsh` | 127 | 35.8 | 0/40 | CUT-WITH-CODE | S1 deletes lead-restart; respawns the lead pane until then |
| `tools/tests/test_ctl_approve_show.zsh` | 47 | 35.5 | 0/40 | CUT-WITH-CODE | S4 drops approve policy; read-only show, overlaps dialog_show (35 s) |
| `tools/tests/test_worktree_hook.zsh` | 111 | 32.1 | 0/40 | CUT-WITH-CODE | S4 moves worktree-sweep into the engine; hook only triggers the sweep |
| `tools/tests/test_ctl_approve.zsh` | 80 | 31.9 | 0/40 | CUT-WITH-CODE | S4 drops approve policy; presses permission Yes/No, refuses swapped prompts |
| `tools/tests/test_ctl_discord_ops.zsh` | 130 | 25.4 | 0/40 | CUT-WITH-CODE | S4 drops #command-center and #approvals; ops bot state and merge-request |
| `tools/tests/test_ctl_approve_expect.zsh` | 54 | 25.0 | 0/40 | CUT-WITH-CODE | S4 drops approve policy; --expect must match every preview line |
| `tools/tests/test_ctl_approve_misc.zsh` | 58 | 23.4 | 0/40 | CUT-WITH-CODE | S4 drops approve policy; blank --expect, copy mode, worker windows |
| `tools/tests/test_ctl_approve_spoof.zsh` | 53 | 22.4 | 0/40 | CUT-WITH-CODE | S4 drops approve policy; spoofed option text in the preview |
| `tools/tests/test_run_watch_e2e.zsh` | 126 | 21.3 | 2/23 | CUT-WITH-CODE | S1 deletes the run watch; it kills runaway runs by PID, flaky 2/23 |
| `tools/tests/test_remote_ask_guard.zsh` | 212 | 16.0 | 0/40 | CUT-WITH-CODE | S4 deletes remote ask/marker rules; denies questions nobody will see |
| `tools/tests/test_kill_guard.zsh` | 73 | 15.6 | 0/40 | CUT-WITH-CODE | S4 deletes the script, keeps the mod; blocks pkill of Claude sessions |
| `tools/tests/test_night_watch_e2e.zsh` | 105 | 9.5 | 0/40 | CUT-WITH-CODE | S1 deletes the night watch; it alerts when a teammate dies |
| `tools/tests/test_hook_gate.zsh` | 58 | 7.4 | 0/40 | CUT-WITH-CODE | S4 deletes bash-mirror and kill-guard script; scoped/legacy run-once checks |
| `tools/tests/test_handoff_arm.zsh` | 81 | 5.5 | 0/23 | CUT-WITH-CODE | S3 deletes the handoff skill; arms the stop guard after a handoff doc |
| `tools/tests/test_ctl_approve_tall.zsh` | 23 | 5.4 | 0/40 | CUT-WITH-CODE | S4 drops approve policy; prompt taller than the pane is refused |
| `tools/tests/test_remote_marker.zsh` | 51 | 3.9 | 0/40 | CUT-WITH-CODE | S4 deletes remote-marker hook |
| `tools/tests/test_discord_watch.py` | 803 | 3.7 | 0/40 | CUT-WITH-CODE | S1 deletes the discord watchdog; keys typed into lead panes until then |
| `tools/discord-bridge/test/newproject.test.js` | 226 | n/a (not in all.zsh; 19 tests) | n/a | CUT-WITH-CODE | S4 drops the _ops bridge; /new-project writes a token file |
| `tools/discord-bridge/test/ops.test.js` | 401 | n/a (not in all.zsh; 33 tests) | n/a | CUT-WITH-CODE | S4 drops the _ops bridge; merge/keep approval buttons live until then |
| `tools/discord-bridge/test/watch.test.js` | 127 | n/a (not in all.zsh; 9 tests) | n/a | CUT-WITH-CODE | S1 deletes the night watch; bridge down-post |
| `claude/skills/docs-architecture/tests/test_ci_procfile.py` | 91 | 31.5 (job shared by its files) | 0/40 | CUT | docs skill parser for GCP repos, unrelated to the board |
| `claude/skills/docs-architecture/tests/test_final_fixes.py` | 106 | 31.5 (job shared by its files) | 0/40 | CUT | docs skill parser for GCP repos, unrelated to the board |
| `claude/skills/docs-architecture/tests/test_since.py` | 132 | 31.5 (job shared by its files) | 0/40 | CUT | docs skill diff of terraform, unrelated to the board |
| `claude/skills/docs-architecture/tests/test_terraform_components.py` | 72 | 31.5 (job shared by its files) | 0/40 | CUT | docs skill terraform extractor, unrelated to the board |
| `claude/skills/docs-architecture/tests/test_terraform_edges.py` | 114 | 31.5 (job shared by its files) | 0/40 | CUT | docs skill terraform extractor, unrelated to the board |
| `tools/tests/test_ctl_panes.zsh` | 20 | 24.3 | 0/40 | CUT | run/read basics, duplicates test_bg |
| `tools/tests/test_overseer.zsh` | 82 | 22.4 | 0/40 | CUT | overseer lifecycle; S1 deletes the overseer, #command-center dropped |
| `tools/tests/test_bg_interrupt.zsh` | 35 | 22.1 | 0/40 | CUT | record bookkeeping on TERM, timing race, 22 s |
| `tools/tests/test_artifact_hook.zsh` | 127 | 18.9 | 0/40 | CUT | artifact panel manifest, cosmetic |
| `tools/tests/test_ctl_context.zsh` | 45 | 17.6 | 0/40 | CUT | shared context CLI; S5 replaces it, board tests cover context.py |
| `tools/tests/test_mirror.zsh` | 61 | 17.3 | 0/40 | CUT | bash-mirror feed, S4 deletes it; cosmetic |
| `tools/tests/test_teammate_hooks.zsh` | 185 | 16.5 | 6/40 | CUT | teammate reminder text and timing, flaky 6/40; S1 watchdog covers |
| `tools/tests/test_ctl_opts.zsh` | 14 | 15.5 | 0/40 | CUT | option-order usage errors, 15 s for 7 checks |
| `tools/tests/test_repo_paths.zsh` | 75 | 15.4 | 4/40 | CUT | path resolution with empty HOME, flaky 4/40, overlaps fresh_path |
| `tools/tests/test_e2e.zsh` | 16 | 14.4 | 0/40 | CUT | feed and lane smoke, duplicates mirror and lanes |
| `tools/tests/test_ctl_interrupt.zsh` | 37 | 14.3 | 1/40 | CUT | timeout log bookkeeping, flaky 1/40, low value |
| `tools/tests/test_ctl_dream.zsh` | 78 | 14.0 | 0/40 | CUT | CLI wrapper of dream, duplicates board test_dream; help-text pins |
| `claude/hooks/tests/test-task-observer-session-start.sh` | 76 | 11.2 | 0/40 | CUT | task-observer stub text; reads real workspace; startup row removed |
| `tools/tests/test_context_recall.zsh` | 114 | 11.1 | 0/40 | CUT | recall hook: S4 merges, S5 replaces with the vault |
| `claude/hooks/tests/test-context-size-guard.sh` | 104 | 11.1 | 0/40 | CUT | context size warning text; S1/S3 context swap replaces it |
| `tools/tests/test_context_recall_file.zsh` | 86 | 10.5 | 0/24 | CUT | recall-on-read hook: S5 replaces with the vault |
| `tools/tests/test_bg_lock.zsh` | 27 | 10.1 | 5/40 | CUT | latency bounds, flaky 5/40, low-value timing |
| `tools/tests/test_ctl_improve.zsh` | 31 | 7.0 | 0/22 | CUT | CLI wrapper of improve, duplicates board and engine improve tests |
| `tools/tests/test_bg_fresh.zsh` | 14 | 6.5 | 0/40 | CUT | slow first-use lane message, low value |
| `tools/tests/test_discord_ideas_cli.zsh` | 53 | 6.5 | 1/40 | CUT | overseer ideas flow; S1 deletes the overseer, flaky 1/40 |
| `tools/tests/test_tasks_window.zsh` | 27 | 6.5 | 0/40 | CUT | tasks window layout, cosmetic |
| `tools/tests/test_ctl_teammates.zsh` | 35 | 6.0 | 0/40 | CUT | teammates listing, status display only |
| `tools/tests/test_discord_migrate.zsh` | 63 | 5.9 | 0/40 | CUT | one-time telegram migration, done |
| `claude/hooks/tests/test-spawn-record.sh` | 76 | 5.8 | 0/40 | CUT | analytics tap; S4 moves it into the engine |
| `tools/tests/test_ctl_artifact.zsh` | 27 | 5.6 | 0/40 | CUT | artifact kind filter, cosmetic |
| `tools/tests/test_hook_resolve.zsh` | 39 | 4.5 | 0/40 | CUT | hook symlink resolution for mirror and artifact hooks |
| `tools/tests/test_server_cwd.zsh` | 30 | 4.0 | 0/40 | CUT | duplicates test_tc_tmux_cwd; warning line only |
| `tools/tests/test_ctl_metrics_schedule.zsh` | 46 | 3.8 | 0/40 | CUT | analytics schedule via launchd |
| `tools/tests/test_overseer_channel.zsh` | 66 | 3.5 | 0/40 | CUT | overseer channel and prose pins; S1 deletes it |
| `tools/tests/test_dev_no_lead.zsh` | 17 | 3.4 | 0/40 | CUT | DEV_NO_LEAD layout, duplicates test_layout |
| `tools/tests/test_grouped.zsh` | 18 | 3.1 | 0/40 | CUT | feed log keys for web views, cosmetic |
| `claude/hooks/tests/test-spec-boundary-nudge.sh` | 47 | 2.6 | 0/40 | CUT | reminder text after a task update |
| `claude/hooks/tests/test-revise-claude-md-nudge.sh` | 27 | 2.2 | 0/40 | CUT | nudge hook; S4 deletes it |
| `claude/statusline/tests/test_statusline.py` | 83 | 1.8 | 0/40 | CUT | statusline tap, display only |
| `tools/tests/test_discord_cache.zsh` | 41 | 1.7 | 0/40 | CUT | failure-cache helper, rarely used |
| `tools/tests/test_ctl_registry.zsh` | 11 | 1.6 | 0/40 | CUT | wrapper usage lines |
| `tools/tests/test_queue_engine_rule.zsh` | 50 | 1.1 | 0/40 | CUT | grep pins of orchestrator.md wording; S3 deletes it |
| `tools/tests/test_queue_ask_rule.zsh` | 32 | 1.0 | 0/40 | CUT | grep pins of orchestrator.md wording; S3 deletes it |
| `claude/skills/docs-compose/tests/test_sources_check.py` | 101 | 0.8 (job shared by its files) | 0/40 | CUT | docs skill Sources tab checker, unrelated to the board |
| `claude/hooks/tests/test-task-observer-review.sh` | 23 | 0.7 | 0/40 | CUT | task-observer helper, not core |
| `engine/test/analyse.test.js` | 166 | n/a (one engine job; 9 tests) | n/a (engine job 19/40) | CUT | registry analytics document |
| `engine/test/cli.test.js` | 39 | n/a (one engine job; 4 tests) | n/a (engine job 19/40) | CUT | registry CLI usage lines and a test helper self-test |
| `engine/test/desk_cards.test.js` | 81 | n/a (one engine job; 6 tests) | n/a (engine job 19/40) | CUT | card button wording and colours; S4 question table replaces cards |
| `engine/test/desk_lead.test.js` | 1812 | n/a (one engine job; 74 tests) | n/a (engine job 19/40) | CUT | on-demand leads, off since S0; S1 deletes lifecycle and lead_tmux (1,812 lines) |
| `engine/test/desk_read.test.js` | 325 | n/a (one engine job; 16 tests) | n/a (engine job 19/40) | CUT | model reading of free text, off since S0; S3 deletes the free-form path |
| `engine/test/engine_backend_wrappers.test.js` | 34 | n/a (one engine job; 2 tests) | n/a (engine job 19/40) | CUT | meta-test scanning test files for usage forwarding |
| `engine/test/gate.test.js` | 36 | n/a (one engine job; 1 tests) | n/a (engine job 19/40) | CUT | metrics gate round trip, niche entry gates |
| `engine/test/graphs.test.js` | 115 | n/a (one engine job; 13 tests) | n/a (engine job 19/40) | CUT | registry wave graph analytics |
| `engine/test/improve_ledger.test.js` | 32 | n/a (one engine job; 5 tests) | n/a (engine job 19/40) | CUT | ledger line rendering for analytics |
| `engine/test/registry_main.test.js` | 17 | n/a (one engine job; 1 tests) | n/a (engine job 19/40) | CUT | registry error line |
| `engine/test/report.test.js` | 165 | n/a (one engine job; 8 tests) | n/a (engine job 19/40) | CUT | registry report analytics |
| `tools/discord-bridge/test/liveness-bridge.test.js` | 382 | n/a (not in all.zsh; 24 tests) | n/a | CUT | lead liveness reactions; S1 deletes liveness |
| `tools/discord-bridge/test/liveness.test.js` | 69 | n/a (not in all.zsh; 8 tests) | n/a | CUT | lead liveness reactions; S1 deletes liveness |
| `tools/discord-bridge/test/scout-reply.test.js` | 85 | n/a (not in all.zsh; 6 tests) | n/a | CUT | scout reply arming, rarely used feature |
| `tools/discord-bridge/test/scout-source.test.js` | 253 | n/a (not in all.zsh; 18 tests) | n/a | CUT | scout /source requests, rarely used feature |
| `tools/tests/check_real_dialog_show.zsh` | 63 | n/a (not run by all.zsh) | n/a | CUT | manual real-server check of dialog show; S4 reworks dialogs |
| `tools/tests/check_real_migrate_plan.zsh` | 16 | n/a (not run by all.zsh) | n/a | CUT | manual; pins the pre-migration install, says retire after migrating |
| `tools/tests/check_real_queue_reliability.zsh` | 71 | n/a (not run by all.zsh) | n/a | CUT | manual real check of a 2026-11 spec, one-off evidence |
| `tools/tests/e2e-agent-status.md` | 273 | n/a (not run by all.zsh) | n/a | CUT | recorded manual run, not a test; board tests cite it as provenance |
| `tools/tests/e2e-awake.md` | 96 | n/a (not run by all.zsh) | n/a | CUT | recorded manual run, not a test |
| `tools/tests/e2e-context.zsh` | 75 | n/a (not run by all.zsh) | n/a | CUT | manual real-claude e2e of shared context; S5 replaces it |
| `tools/tests/e2e-lead-named-agents.md` | 68 | n/a (not run by all.zsh) | n/a | CUT | recorded manual run, not a test |
| `tools/tests/e2e-mod-overview.md` | 115 | n/a (not run by all.zsh) | n/a | CUT | recorded manual run; board tests cite it as provenance |
| `tools/tests/e2e-mod-overview/diffpaths.py` | 22 | n/a (not run by all.zsh) | n/a | CUT | script used only by the e2e-mod-overview record |
| `tools/tests/e2e-mod-overview/render-ovrow.js` | 16 | n/a (not run by all.zsh) | n/a | CUT | script used only by the e2e-mod-overview record |
| `tools/tests/e2e-overnight-queue.md` | 61 | n/a (not run by all.zsh) | n/a | CUT | manual procedure and result, not a test |
| `tools/tests/e2e-overseer.zsh` | 209 | n/a (not run by all.zsh) | n/a | CUT | manual six-minute overseer e2e; S1 deletes the overseer |
| `tools/tests/e2e-remote-access.md` | 23 | n/a (not run by all.zsh) | n/a | CUT | manual phone checklist for remote access |
| `tools/tests/e2e-remote-discord-only.md` | 94 | n/a (not run by all.zsh) | n/a | CUT | manual phone checklist, S4 reworks Discord |
| `tools/tests/e2e-shell-hooks.md` | 85 | n/a (not run by all.zsh) | n/a | CUT | recorded manual run of kill-guard, bash-mirror mods |
| `tools/tests/e2e-tasks-window.zsh` | 71 | n/a (not run by all.zsh) | n/a | CUT | manual tasks window e2e, cosmetic |
| `tools/tests/e2e-team-band.md` | 843 | n/a (not run by all.zsh) | n/a | CUT | recorded manual run (843 lines); board tests cite it |
| `tools/tests/e2e-usage-gauges.md` | 1233 | n/a (not run by all.zsh) | n/a | CUT | recorded manual run (1,233 lines); a mod test cites it |
| `claude/hooks/tests/fixtures/README.md` | 19 | n/a | n/a | helper | helper — goes with its users: documents claude/hooks/tests/fixtures fixtures |
| `claude/hooks/tests/fixtures/agent-posttooluse.json` | 5 | n/a | n/a | helper | helper — goes with its users: test-spawn-record.sh |
| `claude/hooks/tests/fixtures/context-transcript.jsonl` | 4 | n/a | n/a | helper | helper — goes with its users: test-context-size-guard.sh |
| `claude/hooks/tests/fixtures/gate-taskcreate-line.jsonl` | 1 | n/a | n/a | helper | helper — goes with its users: test-superpowers-hook.sh |
| `claude/hooks/tests/fixtures/review-out-budget.txt` | 1 | n/a | n/a | helper | helper — goes with its users: test-task-observer-review.sh |
| `claude/hooks/tests/fixtures/review-out-limit.txt` | 1 | n/a | n/a | helper | helper — goes with its users: test-task-observer-review.sh |
| `claude/hooks/tests/fixtures/review-out-ok.txt` | 13 | n/a | n/a | helper | helper — goes with its users: test-task-observer-review.sh |
| `claude/hooks/tests/fixtures/skill-listing-line.jsonl` | 1 | n/a | n/a | helper | helper — goes with its users: test-superpowers-hook.sh |
| `claude/hooks/tests/fixtures/stop-input.json` | 1 | n/a | n/a | helper | helper — goes with its users: test-superpowers-hook.sh |
| `claude/hooks/tests/fixtures/taskupdate-posttooluse.json` | 1 | n/a | n/a | helper | helper — goes with its users: test-spec-boundary-nudge.sh |
| `claude/skills/docs-architecture/tests/fixtures/mgr/.gitlab-ci.yml` | 58 | n/a | n/a | helper | helper — goes with its users: engine_strategy.test.js, test_ci_procfile.py, test_final_fixes.py, test_postmerge.py |
| `claude/skills/docs-architecture/tests/fixtures/mgr/SOURCE.txt` | 20 | n/a | n/a | helper | helper — goes with its users: no direct reference found (loaded by directory) |
| `claude/skills/docs-architecture/tests/fixtures/mgr/ci/actions/landing-zone/.gitlab-ci-landing-zone.yml` | 160 | n/a | n/a | helper | helper — goes with its users: test_ci_procfile.py |
| `claude/skills/docs-architecture/tests/fixtures/mgr/infra/ledger/applied-events.tf` | 20 | n/a | n/a | helper | helper — goes with its users: test_terraform_edges.py |
| `claude/skills/docs-architecture/tests/fixtures/mgr/infra/ledger/archive-monitoring.tf` | 28 | n/a | n/a | helper | helper — goes with its users: no direct reference found (loaded by directory) |
| `claude/skills/docs-architecture/tests/fixtures/mgr/infra/ledger/extraction-routing.tf` | 73 | n/a | n/a | helper | helper — goes with its users: no direct reference found (loaded by directory) |
| `claude/skills/docs-architecture/tests/fixtures/mgr/infra/ledger/main.tf` | 249 | n/a | n/a | helper | helper — goes with its users: test_ci_procfile.py, test_final_fixes.py, test_since.py, test_terraform_components.py +1 |
| `claude/skills/docs-architecture/tests/fixtures/mgr/infra/ledger/network.tf` | 31 | n/a | n/a | helper | helper — goes with its users: no direct reference found (loaded by directory) |
| `claude/skills/docs-architecture/tests/fixtures/mgr/infra/ledger/outputs.tf` | 64 | n/a | n/a | helper | helper — goes with its users: no direct reference found (loaded by directory) |
| `claude/skills/docs-architecture/tests/fixtures/mgr/infra/ledger/pipeline-events.tf` | 121 | n/a | n/a | helper | helper — goes with its users: test_terraform_components.py, test_terraform_edges.py |
| `claude/skills/docs-architecture/tests/fixtures/mgr/infra/ledger/snapshot-writers.tf` | 8 | n/a | n/a | helper | helper — goes with its users: no direct reference found (loaded by directory) |
| `claude/skills/docs-architecture/tests/fixtures/mgr/infra/ledger/variables.tf` | 221 | n/a | n/a | helper | helper — goes with its users: no direct reference found (loaded by directory) |
| `claude/skills/docs-architecture/tests/fixtures/mgr/landing-zone/fast-bootstrap/identity.tf` | 158 | n/a | n/a | helper | helper — goes with its users: test_since.py, test_terraform_edges.py |
| `claude/skills/docs-architecture/tests/fixtures/mgr/landing-zone/fast-bootstrap/main.tf` | 84 | n/a | n/a | helper | helper — goes with its users: test_ci_procfile.py, test_final_fixes.py, test_since.py, test_terraform_components.py +1 |
| `claude/skills/docs-architecture/tests/fixtures/mgr/landing-zone/fast-bootstrap/outputs.tf` | 101 | n/a | n/a | helper | helper — goes with its users: no direct reference found (loaded by directory) |
| `claude/skills/docs-architecture/tests/fixtures/mgr/landing-zone/fast-bootstrap/security-access.tf` | 51 | n/a | n/a | helper | helper — goes with its users: no direct reference found (loaded by directory) |
| `claude/skills/docs-architecture/tests/fixtures/mgr/landing-zone/fast-bootstrap/tenant-contracts.tf` | 12 | n/a | n/a | helper | helper — goes with its users: no direct reference found (loaded by directory) |
| `claude/skills/docs-architecture/tests/fixtures/mgr/landing-zone/fast-bootstrap/variables.tf` | 122 | n/a | n/a | helper | helper — goes with its users: no direct reference found (loaded by directory) |
| `claude/skills/docs-architecture/tests/fixtures/mgr/landing-zone/fast-bootstrap/versions.tf` | 19 | n/a | n/a | helper | helper — goes with its users: no direct reference found (loaded by directory) |
| `claude/skills/docs-architecture/tests/fixtures/mgr/tools/cloudrun-ledger-layer/Procfile` | 1 | n/a | n/a | helper | helper — goes with its users: test_ci_procfile.py |
| `claude/skills/docs-architecture/tests/fixtures/planner-binding/after.tf` | 28 | n/a | n/a | helper | helper — goes with its users: no direct reference found (loaded by directory) |
| `claude/skills/docs-architecture/tests/fixtures/planner-binding/before.tf` | 28 | n/a | n/a | helper | helper — goes with its users: no direct reference found (loaded by directory) |
| `claude/skills/docs-architecture/tests/helpers.py` | 17 | n/a | n/a | helper | helper — goes with its users: fixture path helper of the docs-architecture tests |
| `claude/skills/docs-compose/tests/fixtures/sources-tab-real.md` | 7 | n/a | n/a | helper | helper — goes with its users: test_sources_check.py |
| `claude/statusline/tests/fixtures/statusline-sample-start.json` | 42 | n/a | n/a | helper | helper — goes with its users: no direct reference found (loaded by directory) |
| `claude/statusline/tests/fixtures/statusline-sample.json` | 75 | n/a | n/a | helper | helper — goes with its users: test_statusline.py, test_usage.py |
| `engine/test/engine_helpers.js` | 73 | n/a | n/a | helper | helper — goes with its users: tmpEnv, scratch repos and tmux for the engine tests |
| `engine/test/fixtures/README-trust.md` | 75 | n/a | n/a | helper | helper — goes with its users: how the trust fixtures were captured |
| `engine/test/fixtures/engine/fake-worker.js` | 61 | n/a | n/a | helper | helper — goes with its users: fake worker process of engine_backend.test.js |
| `engine/test/fixtures/past13.json` | 150 | n/a | n/a | helper | helper — goes with its users: real batch data of graphs.test.js |
| `engine/test/fixtures/trust-dialog-hooks.txt` | 50 | n/a | n/a | helper | helper — goes with its users: trust screen with hooks |
| `engine/test/fixtures/trust-dialog.txt` | 50 | n/a | n/a | helper | helper — goes with its users: trust screen |
| `engine/test/helpers.js` | 46 | n/a | n/a | helper | helper — goes with its users: registry CLI runner and scratchRepo for registry tests |
| `tools/discord-bridge/test/fake-client.js` | 181 | n/a | n/a | helper | helper — goes with its users: fake Discord client used by 8 bridge test files |
| `tools/tests/all.zsh` | 258 | n/a | n/a | helper | helper — goes with its users: the runner itself (jobs, caps, history); track T edits it, never delete |
| `tools/tests/approve_common.zsh` | 43 | n/a | n/a | helper | helper — goes with its users: shared setup of the six test_ctl_approve files |
| `tools/tests/bg_common.zsh` | 8 | n/a | n/a | helper | helper — goes with its users: shared setup of test_bg, _fresh, _interrupt, _lock, _parallel |
| `tools/tests/dialog_common.zsh` | 77 | n/a | n/a | helper | helper — goes with its users: shared setup of test_ctl_dialog_show and _press |
| `tools/tests/fixtures/approve/README.md` | 63 | n/a | n/a | helper | helper — goes with its users: documents approve fixtures |
| `tools/tests/fixtures/approve/after-no-arrows.txt` | 8 | n/a | n/a | helper | helper — goes with its users: approve.zsh, approve_common.zsh, dialog.zsh, dialog_common.zsh +3 |
| `tools/tests/fixtures/approve/after-yes.txt` | 50 | n/a | n/a | helper | helper — goes with its users: test_paneclass.py |
| `tools/tests/fixtures/approve/bash-auto-countdown.txt` | 49 | n/a | n/a | helper | helper — goes with its users: test_ctl_approve.zsh, test_ctl_approve_show.zsh, test_ctl_dialog_show.zsh |
| `tools/tests/fixtures/approve/bash-git.txt` | 50 | n/a | n/a | helper | helper — goes with its users: approve_common.zsh, test_ctl_approve.zsh, test_ctl_approve_expect.zsh, test_ctl_approve_misc.zsh +7 |
| `tools/tests/fixtures/approve/bash-multiline.txt` | 50 | n/a | n/a | helper | helper — goes with its users: test_ctl_approve_misc.zsh, test_ctl_approve_show.zsh |
| `tools/tests/fixtures/approve/bash-teammate-divider.txt` | 49 | n/a | n/a | helper | helper — goes with its users: test_ctl_approve_show.zsh, test_ctl_dialog_show.zsh, test_paneclass.py |
| `tools/tests/fixtures/approve/bash-touch.txt` | 50 | n/a | n/a | helper | helper — goes with its users: approve_common.zsh, test_ctl_approve_misc.zsh, test_ctl_approve_spoof.zsh, test_ctl_dialog_press.zsh |
| `tools/tests/fixtures/approve/lead-tasklist-more-lines.txt` | 50 | n/a | n/a | helper | helper — goes with its users: dialog.zsh, test_ctl_approve_tall.zsh, test_ctl_dialog_show.zsh, test_paneclass.py |
| `tools/tests/fixtures/approve/no-prompt.txt` | 50 | n/a | n/a | helper | helper — goes with its users: test_ctl_approve_show.zsh, test_ctl_dialog_press.zsh, test_ctl_dialog_show.zsh, test_discord_dialogs.py +1 |
| `tools/tests/fixtures/approve/write.txt` | 50 | n/a | n/a | helper | helper — goes with its users: approve_common.zsh, test_ctl_approve.zsh, test_ctl_approve_expect.zsh, test_ctl_approve_show.zsh +2 |
| `tools/tests/fixtures/awake/README.md` | 12 | n/a | n/a | helper | helper — goes with its users: documents awake fixtures |
| `tools/tests/fixtures/awake/batt-ac-10.txt` | 2 | n/a | n/a | helper | helper — goes with its users: test_ctl_awake.zsh |
| `tools/tests/fixtures/awake/batt-ac.txt` | 2 | n/a | n/a | helper | helper — goes with its users: test_ctl_awake.zsh |
| `tools/tests/fixtures/awake/batt-battery-10.txt` | 2 | n/a | n/a | helper | helper — goes with its users: test_ctl_awake.zsh |
| `tools/tests/fixtures/awake/batt-battery-25.txt` | 2 | n/a | n/a | helper | helper — goes with its users: test_ctl_awake.zsh |
| `tools/tests/fixtures/awake/batt-battery.txt` | 2 | n/a | n/a | helper | helper — goes with its users: test_ctl_awake.zsh |
| `tools/tests/fixtures/awake/log-sleeps-kinds.txt` | 18 | n/a | n/a | helper | helper — goes with its users: test_ctl_awake.zsh |
| `tools/tests/fixtures/awake/log-sleeps.txt` | 40 | n/a | n/a | helper | helper — goes with its users: test_ctl_awake.zsh |
| `tools/tests/fixtures/awake/sudo-l-allowed.txt` | 1 | n/a | n/a | helper | helper — goes with its users: test_ctl_awake.zsh |
| `tools/tests/fixtures/awake/sudo-l-privmgr.txt` | 1 | n/a | n/a | helper | helper — goes with its users: test_ctl_awake.zsh |
| `tools/tests/fixtures/context-recall/brief.md` | 1 | n/a | n/a | helper | helper — goes with its users: clean_env.test.js, engine_backend.test.js, engine_trust.test.js, test_agent_dir.zsh +2 |
| `tools/tests/fixtures/dialogs/README.md` | 112 | n/a | n/a | helper | helper — goes with its users: documents dialogs fixtures |
| `tools/tests/fixtures/dialogs/check.py` | 53 | n/a | n/a | helper | helper — goes with its users: test_dream_check.py, test_local_check.py, test_sources_check.py |
| `tools/tests/fixtures/dialogs/expect/plan.json` | 23 | n/a | n/a | helper | helper — goes with its users: test_ctl_dialog_show.zsh, test_scout_draft.py, test_scout_weekly.py |
| `tools/tests/fixtures/dialogs/expect/question-handoff.json` | 28 | n/a | n/a | helper | helper — goes with its users: dialog.zsh, dialog_common.zsh, test_ctl_dialog_press.zsh, test_discord_dialogs.py |
| `tools/tests/fixtures/dialogs/expect/question-multi.json` | 33 | n/a | n/a | helper | helper — goes with its users: dialog.zsh, dialog_common.zsh, test_ctl_dialog_press.zsh, test_discord_dialogs.py |
| `tools/tests/fixtures/dialogs/expect/question-named-session.json` | 28 | n/a | n/a | helper | helper — goes with its users: dialog.zsh, dialog_common.zsh, test_ctl_dialog_press.zsh, test_discord_dialogs.py |
| `tools/tests/fixtures/dialogs/expect/question-review.json` | 18 | n/a | n/a | helper | helper — goes with its users: dialog.zsh, dialog_common.zsh, test_ctl_dialog_press.zsh, test_discord_dialogs.py |
| `tools/tests/fixtures/dialogs/expect/question-single.json` | 28 | n/a | n/a | helper | helper — goes with its users: test_ctl_dialog_show.zsh |
| `tools/tests/fixtures/dialogs/expect/question-two.json` | 28 | n/a | n/a | helper | helper — goes with its users: dialog.zsh, dialog_common.zsh, test_ctl_dialog_press.zsh, test_discord_dialogs.py |
| `tools/tests/fixtures/dialogs/expect/resume-70.json` | 18 | n/a | n/a | helper | helper — goes with its users: dialog.zsh, dialog_common.zsh, test_ctl_dialog_press.zsh, test_discord_dialogs.py |
| `tools/tests/fixtures/dialogs/expect/resume-80.json` | 18 | n/a | n/a | helper | helper — goes with its users: dialog.zsh, dialog_common.zsh, test_ctl_dialog_press.zsh, test_discord_dialogs.py |
| `tools/tests/fixtures/dialogs/expect/resume.json` | 18 | n/a | n/a | helper | helper — goes with its users: dialog.zsh, dialog_common.zsh, test_ctl_dialog_press.zsh, test_discord_dialogs.py |
| `tools/tests/fixtures/dialogs/expect/team-request.json` | 24 | n/a | n/a | helper | helper — goes with its users: test_ctl_dialog_show.zsh |
| `tools/tests/fixtures/dialogs/expect/trust.json` | 18 | n/a | n/a | helper | helper — goes with its users: test_ctl_dialog_show.zsh |
| `tools/tests/fixtures/dialogs/plan.txt` | 50 | n/a | n/a | helper | helper — goes with its users: check_real_migrate_plan.zsh, dialog.zsh, test_ctl_dialog_press.zsh, test_ctl_dialog_show.zsh |
| `tools/tests/fixtures/dialogs/question-handoff.txt` | 50 | n/a | n/a | helper | helper — goes with its users: dialog.zsh, dialog_common.zsh, test_ctl_dialog_press.zsh, test_discord_dialogs.py |
| `tools/tests/fixtures/dialogs/question-multi.txt` | 50 | n/a | n/a | helper | helper — goes with its users: test_ctl_dialog_press.zsh |
| `tools/tests/fixtures/dialogs/question-named-session.txt` | 23 | n/a | n/a | helper | helper — goes with its users: test_ctl_dialog_show.zsh |
| `tools/tests/fixtures/dialogs/question-review.txt` | 23 | n/a | n/a | helper | helper — goes with its users: dialog.zsh, dialog_common.zsh, test_ctl_dialog_press.zsh, test_discord_dialogs.py |
| `tools/tests/fixtures/dialogs/question-single.txt` | 50 | n/a | n/a | helper | helper — goes with its users: test_ctl_dialog_press.zsh, test_ctl_dialog_show.zsh, test_discord_dialogs.py |
| `tools/tests/fixtures/dialogs/question-two.txt` | 50 | n/a | n/a | helper | helper — goes with its users: dialog.zsh, dialog_common.zsh, test_ctl_dialog_press.zsh, test_discord_dialogs.py |
| `tools/tests/fixtures/dialogs/resume-70.txt` | 30 | n/a | n/a | helper | helper — goes with its users: dialog.zsh, test_paneclass.py |
| `tools/tests/fixtures/dialogs/resume-80.txt` | 30 | n/a | n/a | helper | helper — goes with its users: dialog.zsh |
| `tools/tests/fixtures/dialogs/resume.txt` | 50 | n/a | n/a | helper | helper — goes with its users: dialog.zsh, test_ctl_dialog_press.zsh |
| `tools/tests/fixtures/dialogs/team-request.txt` | 49 | n/a | n/a | helper | helper — goes with its users: test_ctl_dialog_press.zsh, test_ctl_dialog_show.zsh, test_discord_dialogs.py |
| `tools/tests/fixtures/dialogs/team-waiting.txt` | 49 | n/a | n/a | helper | helper — goes with its users: test_ctl_dialog_show.zsh, test_discord_dialogs.py, test_paneclass.py |
| `tools/tests/fixtures/dialogs/trust.txt` | 50 | n/a | n/a | helper | helper — goes with its users: dialog.zsh, test_ctl_dialog_press.zsh, test_ctl_dialog_show.zsh, trust_dialog_fixtures.test.js |
| `tools/tests/fixtures/discord-watch/README.md` | 13 | n/a | n/a | helper | helper — goes with its users: documents discord-watch fixtures |
| `tools/tests/fixtures/discord-watch/after-turn.txt` | 50 | n/a | n/a | helper | helper — goes with its users: test_discord_watch.py |
| `tools/tests/fixtures/discord-watch/idle-with-teammates.txt` | 48 | n/a | n/a | helper | helper — goes with its users: test_paneclass.py |
| `tools/tests/fixtures/discord-watch/idle.txt` | 50 | n/a | n/a | helper | helper — goes with its users: test_discord_watch.py |
| `tools/tests/fixtures/discord-watch/real-ghost-suggestion.ansi` | 50 | n/a | n/a | helper | helper — goes with its users: discord_watch.py |
| `tools/tests/fixtures/discord-watch/real-idle-1.txt` | 50 | n/a | n/a | helper | helper — goes with its users: test_discord_watch.py |
| `tools/tests/fixtures/discord-watch/real-idle-2.txt` | 50 | n/a | n/a | helper | helper — goes with its users: test_discord_watch.py |
| `tools/tests/fixtures/discord-watch/real-typed-text.ansi` | 50 | n/a | n/a | helper | helper — goes with its users: test_discord_watch.py |
| `tools/tests/fixtures/discord-watch/reconnect-ok.txt` | 50 | n/a | n/a | helper | helper — goes with its users: test_discord_watch.py |
| `tools/tests/fixtures/discord-watch/reconnect-unknown.txt` | 50 | n/a | n/a | helper | helper — goes with its users: test_discord_watch.py |
| `tools/tests/fixtures/discord-watch/reconnecting.txt` | 50 | n/a | n/a | helper | helper — goes with its users: test_discord_watch.py |
| `tools/tests/fixtures/discord-watch/turn-start-task-label-elapsed.txt` | 48 | n/a | n/a | helper | helper — goes with its users: test_paneclass.py |
| `tools/tests/fixtures/discord-watch/turn-start-task-label.txt` | 48 | n/a | n/a | helper | helper — goes with its users: test_paneclass.py |
| `tools/tests/fixtures/discord-watch/turn-wrapped-posttooluse.txt` | 48 | n/a | n/a | helper | helper — goes with its users: test_paneclass.py |
| `tools/tests/fixtures/discord-watch/turn-wrapped-stop-hooks.txt` | 48 | n/a | n/a | helper | helper — goes with its users: test_paneclass.py |
| `tools/tests/fixtures/discord-watch/typed-input.txt` | 50 | n/a | n/a | helper | helper — goes with its users: test_discord_watch.py |
| `tools/tests/fixtures/discord-watch/typed-list.txt` | 50 | n/a | n/a | helper | helper — goes with its users: test_discord_watch.py |
| `tools/tests/fixtures/discord-watch/working.txt` | 50 | n/a | n/a | helper | helper — goes with its users: test_discord_watch.py, test_paneclass.py |
| `tools/tests/fixtures/docs-hook/README.md` | 43 | n/a | n/a | helper | helper — goes with its users: documents docs-hook fixtures |
| `tools/tests/fixtures/docs-hook/create.json` | 36 | n/a | n/a | helper | helper — goes with its users: test_artifact_hook.zsh |
| `tools/tests/fixtures/docs-hook/read.json` | 38 | n/a | n/a | helper | helper — goes with its users: test_artifact_hook.zsh |
| `tools/tests/fixtures/docs-hook/update.json` | 53 | n/a | n/a | helper | helper — goes with its users: test_artifact_hook.zsh |
| `tools/tests/fixtures/expected-migrate-plan.txt` | 65 | n/a | n/a | helper | helper — goes with its users: check_real_migrate_plan.zsh |
| `tools/tests/fixtures/fail.json` | 10 | n/a | n/a | helper | helper — goes with its users: test_mirror.zsh |
| `tools/tests/fixtures/fake_claude_tui.zsh` | 30 | n/a | n/a | helper | helper — goes with its users: test_discord_always_on.zsh |
| `tools/tests/fixtures/fake_claude_tui_broken.zsh` | 22 | n/a | n/a | helper | helper — goes with its users: test_discord_always_on.zsh |
| `tools/tests/fixtures/migrate/settings.expected.json` | 70 | n/a | n/a | helper | helper — goes with its users: test_install.zsh |
| `tools/tests/fixtures/migrate/settings.seed.json` | 110 | n/a | n/a | helper | helper — goes with its users: test_install.zsh |
| `tools/tests/fixtures/migrate/tmux.expected.conf` | 14 | n/a | n/a | helper | helper — goes with its users: test_install.zsh |
| `tools/tests/fixtures/migrate/tmux.seed.conf` | 19 | n/a | n/a | helper | helper — goes with its users: test_install.zsh |
| `tools/tests/fixtures/multiline.json` | 13 | n/a | n/a | helper | helper — goes with its users: test_mirror.zsh |
| `tools/tests/fixtures/ok.json` | 14 | n/a | n/a | helper | helper — goes with its users: test_dedicated_server.zsh, test_e2e.zsh, test_e2e_isolation.zsh, test_grouped.zsh +3 |
| `tools/tests/fixtures/remote/transcript-channel.jsonl` | 7 | n/a | n/a | helper | helper — goes with its users: test_remote_ask_guard.zsh |
| `tools/tests/fixtures/tmuxctl.json` | 13 | n/a | n/a | helper | helper — goes with its users: test_hook_gate.zsh, test_mirror.zsh |
| `tools/tests/lib.zsh` | 67 | n/a | n/a | helper | helper — goes with its users: scratch tmux server, check/ok/fail; used by about 90 zsh tests |
| `tools/tests/run-all.zsh` | 9 | n/a | n/a | helper | helper — goes with its users: serial runner CI calls today; retire when CI calls all.zsh |

