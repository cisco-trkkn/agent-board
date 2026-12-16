# Progress

Task 1: dispatched s4-d1-worktree-sweep·implement1 (mechanical, haiku)
Task 1: green check ok (verify rc 0) — f454bbc10f68
Task 2: dispatched s4-d1-worktree-sweep·implement2 (mechanical, haiku)
Task 2: green check ok (verify rc 0) — 2df60a5c9469
Task 3: dispatched s4-d1-worktree-sweep·implement3 (mechanical, haiku)
Task 3: green check ok (verify rc 0) — 66f48c321a79
Task -: dispatched s4-d1-worktree-sweep·review (standard, sonnet)
Task 1: review ✅ clean
Task 1: complete (commits 9dde3d80f668..66f48c321a79, review clean)
Task 2: review ❌ 1 finding(s): docs/ARCHITECTURE.md:132 still says `.superpowers/` keeps a worktree (`ignored files: …`) and omits the archive; line 134 still says every sweep decision is appended and the board shows the last run. Both now contradict the code.
Task 3: review ❌ 1 finding(s): A new worktree reusing the name of one removed by the board, `worktrees remove` or `git worktree remove` never logs its first `kept`/`stale` when the reason matches: `_last_logged` (board/worktree_safety.py:569) is reset only by the sweep's own `removed` row. Reproduced with ws.remove() in a temp repo (one log row instead of a second `kept`). Add a test and e.g. have a full sweep write a 'gone' row for remembered names with no worktree, ignored by last_sweep().
Task 2: minor (deferred): docs/INSTALL.md:136 does not say that files in `.superpowers/` other than *.md and engine/** are deleted without being archived.
Task 2: fix round 1
Task 2: dispatched s4-d1-worktree-sweep·implement2-r3 (mechanical, haiku)
Task 2: green check ok (verify rc 0) — 854efca59bd2
Task 2: dispatched s4-d1-worktree-sweep·review2 (mechanical, haiku)
Task 2: review ❌ 1 finding(s): _removable() treats all of .superpowers/ as removable, but archive_notes() copies only *.md files and files under .superpowers/engine/. A non-md file elsewhere under .superpowers/ is deleted by git worktree remove without being archived, which contradicts the spec's goal that nothing written there is lost. Archive every file under .superpowers/, or keep the worktree when such a file exists. No test covers it. (board/worktree_safety.py:146, :198, :404)
Task 2: minor (deferred): The Removable tests cover only .md notes; no test exercises a non-md file under .superpowers/.
Task 2: fix round 2
Task 2: dispatched s4-d1-worktree-sweep·implement2-r4 (mechanical, haiku)
Task 2: green check ok (verify rc 0) — 57fbc47bfa6d
Task 2: dispatched s4-d1-worktree-sweep·review2 (standard, sonnet)
Task 2: review ❌ 1 finding(s): _unarchived_notes() (board/worktree_safety.py:188-203) counts the SDD-generated .superpowers/sdd/.gitignore ('*') as an unarchivable note, so worktrees holding only notes stay kept: on the real repo six worktrees (context-provenance, engine-jobs-no-agents-gaps, engine-keeps-going, leaner-first-turn, plan-quality-gates, remote-no-lost-messages) report ignored files: .superpowers/ for that file alone, and s1-engine-owns-panes for three .log files. This fails acceptance criterion 1 and spec goal 1. Suggested: archive every non-link, non-cache file under .superpowers/ and drop _unarchived_notes; add a test with sdd/.gitignore.
Task 2: minor (deferred): _unarchived_notes() does not skip CACHE_NAMES or *.pyc, so a .DS_Store or __pycache__ inside .superpowers/ keeps the worktree (read from code, not reproduced).
Task 2: minor (deferred): docs/INSTALL.md and docs/ARCHITECTURE.md do not mention that a non-archivable file under .superpowers/ keeps the worktree.
Task 2: fix round 3
Task 2: dispatched s4-d1-worktree-sweep·implement2-r5 (mechanical, haiku)
Task 2: green check ok (verify rc 0) — fee2b952e88c
Task 2: dispatched s4-d1-worktree-sweep·review2 (standard, sonnet)
Task 2: review ✅ clean
Task 2: complete (commits f454bbc10f68..fee2b952e88c, review clean)
Task 2: minor (deferred): A removal via remove() (board/CLI) or by hand logs no 'removed' row, so _last_logged keeps the old entry and a later worktree with the same name and kept reason gets no first 'kept' log row (board/worktree_safety.py _last_logged).
Task 2: minor (deferred): INSTALL.md and ARCHITECTURE.md say kept or stale is logged again when its reason changes, but a stale row's reason (age in days) changes daily and is deliberately not re-logged.
Task 3: fix round 1
Task 3: dispatched s4-d1-worktree-sweep·implement3-r6 (mechanical, haiku)
Task 3: green check ok (verify rc 0) — 59e856c00e06
Task 3: dispatched s4-d1-worktree-sweep·review3 (standard, sonnet)
Task 3: review ❌ 1 finding(s): A worktree removed outside remove() (plain `git worktree remove`) keeps its kept/stale row as the name's memory, so a new worktree of that name never logs its first kept (board/worktree_safety.py:570-582); reproduced in a temp repo even with a full sweep in between. E.g. have a full sweep write a 'gone' row, ignored by last_sweep(), and add a test.
Task 3: minor (deferred): _clean (board/worktree_safety.py:565) does not replace '\r'; a reason with one (e.g. ssh stderr in 'fetch failed: ...') splits on read, so the same kept row is appended on every sweep. Simulated with a scratch state dir.
Task 3: minor (deferred): docs/ARCHITECTURE.md still says 'The board shows the last run', but it shows the last sweep change, which now also counts removals made by hand through remove().
Task 3: fix round 2
Task 3: dispatched s4-d1-worktree-sweep·implement3-r7 (mechanical, haiku)
Task 3: green check ok (verify rc 0) — 6c72ca5b4414
Task 3: dispatched s4-d1-worktree-sweep·review3 (standard, sonnet)
Task 3: review ✅ clean
Task 3: complete (commits 2df60a5c9469..6c72ca5b4414, review clean)
Task 3: minor (deferred): docs/ARCHITECTURE.md:134, docs/INSTALL.md:136 and the sweep() docstring omit the new `gone` row; ARCHITECTURE.md still says the board shows the last run, not the last change.
Task 3: minor (deferred): remove() now logs `removed`, so a manual removal from the board or CLI appears under `last sweep change` although no sweep ran.
Task 3: minor (deferred): A worktree removed by hand and reused with no full sweep in between still logs no first kept/stale when the reason matches.
Task -: dispatched s4-d1-worktree-sweep·final_review (frontier, fable)
Final review: 1 critical/important finding(s)
Task 1: minor (deferred): archive_notes writes each copy to `<target>.part` without checking that name (board/worktree_safety.py:434-436): an older archived file `sdd/a.part` was destroyed when a new worktree archived `sdd/a` (probe in a temp repo).
Task 2: minor (deferred): A plain ignored file named `.superpowers` (ignore pattern without the slash) is removable and is deleted with no archive, because _note_files returns nothing for a non-directory (probe: `removed w1`, no archive dir).
Task 3: minor (deferred): The first full sweep after the merge appends about 90 `gone` rows for agent-board (112 names end in kept/stale in the real log, 90 have no worktree), and more for the other four repos; `gone` is not among the rows the spec's goal 3 lists.
Task 3: minor (deferred): No test covers last_sweep() ignoring `gone` rows: removing "gone" from the tuple at board/server.py:347 would pass every test.
Task 3: minor (deferred): The board label `last sweep change HH:MM` has no date; with a changes-only log the last row can be days old and still reads as today (board/server.py:356, board/index.html:648; read from the code).
Final review: fix wave
Task -: dispatched s4-d1-worktree-sweep·fix_wave (standard, sonnet)
Task -: dispatched s4-d1-worktree-sweep·re_review (frontier, fable)
