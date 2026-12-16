# Progress

Task 1: dispatched nightly-jobs-right-root·implement1 (mechanical, haiku)
Task 1: green check ok (verify rc 0) — 3fb0a06766eb
Task 2: dispatched nightly-jobs-right-root·implement2 (mechanical, haiku)
Task 2: green check ok (verify rc 0) — 5d5449c223dd
Task 3: dispatched nightly-jobs-right-root·implement3 (mechanical, haiku)
Task 3: green check ok (verify rc 0) — 428bf0082ce8
Task 4: dispatched nightly-jobs-right-root·implement4 (mechanical, haiku)
Task 4: green check ok (verify rc 0) — 5e1a435536eb
Task -: dispatched nightly-jobs-right-root·review (standard, sonnet)
Task 1: review ✅ clean
Task 1: complete (commits a8356f7076b2..5e1a435536eb, review clean)
Task 2: review ✅ clean
Task 2: complete (commits 3fb0a06766eb..5e1a435536eb, review clean)
Task 3: review ✅ clean
Task 3: complete (commits 5d5449c223dd..5e1a435536eb, review clean)
Task 4: review ❌ 1 finding(s): docs/superpowers/notes/2026-12-11-wrong-root-repair-list.md:55-57 drops the user-approval gate: steps 1 and 2 change usbank-infra state, and only step 3 says to show the user the list, without requiring a yes. The spec (goal 4, anti-goal) and the plan require 'only after the user says yes; without a yes change nothing'. Make step 1 agent-board only, then a usbank-infra step that sends the rows and runs fix-root and restore only after the user's yes.
Task 3: minor (deferred): board/root_repair.py:116,130 key wrong-root runs by date, so stale entries from a right-root run on the same day are listed under the wrong run id, and two wrong-root runs on one day collapse into one.
Task 3: minor (deferred): board/root_repair.py:114-115 matches the missing list against `git ls-tree -r --name-only`, which lists files only, so a run whose missing paths are all directories is never counted as wrong-root.
Task 4: fix round 1
Task 4: dispatched nightly-jobs-right-root·implement4-r1 (mechanical, haiku)
Task 4: green check ok (verify rc 0) — 8449c57316be
Task 4: dispatched nightly-jobs-right-root·review4 (mechanical, haiku)
Task 4: review ✅ clean
Task 4: complete (commits 428bf0082ce8..8449c57316be, review clean)
Task -: dispatched nightly-jobs-right-root·final_review (frontier, fable)
Task -: dispatched nightly-jobs-right-root·final_review (frontier, fable)
Final review: 0 critical/important finding(s)
Task 4: minor (deferred): docs/superpowers/notes/2026-12-11-wrong-root-repair-list.md is two rows behind live state: `root_repair.py roots` now prints 11 lines with 4 OTHER (discover/agent-board.json stores /Users/francisco.ruiz/interiors since the 07:05 nightly; discover/rain.json is new), while the notes show 10 rows, line 12 as own, and step 2 says the discover entry is already own. The notes' lead-run steps also lack the plan's step 2 (re-run roots and list on merged main before showing the user), gate agent-board on a yes, and drop `restore agent-board`. The usbank-infra rows still match and `fix-root agent-board` rewrites both files, so the lead should follow the plan's steps.
Task 3: minor (deferred): board/root_repair.py:35-39 owns() accepts a plain folder that is not a git repo when its name equals the project (relay.main_checkout returns it unchanged): `fix-root p --root <plain folder named p>` exits 0 and stores it, `roots` marks such a root own, and suggest() can return a plain ~/<project>. dream.resolve_root accepts any stored directory, so a nightly run would read a folder with no repo.
Task 1: minor (deferred): board/dream.py:61 keeps the old docstring ("not a background one") and the _web- skip at line 73 has no comment; plan Step 3 replaced the docstring and added the comment.
Task 2: minor (deferred): board/discover.py:136-150: `claude -p --output-format json` prints its envelope once at the end, so on a first-request stall model-output.txt is normally empty and only model-stderr.txt can hold anything; spec goal 3's partial output is diagnostics only and the night stays a `model timeout` failure (plan assumption 5).
