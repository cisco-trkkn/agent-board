# Progress

Task 1: self-applied from the plan's patch (1ea7bff5bae9)
Task 1: green check ok (verify rc 0) — 1ea7bff5bae9
Task 2: self-applied from the plan's patch (bf19a0868961)
Task 2: green check ok (verify rc 0) — bf19a0868961
Task 2: review skipped (1 file(s), declared tests and docs only)
Task 2: complete (commits 1ea7bff5bae9..bf19a0868961, review skipped)
Task 3: self-applied from the plan's patch (d58b18a50e31)
Task 3: green check ok (verify rc 0) — d58b18a50e31
Task 4: self-applied from the plan's patch (c0df81224281)
Task 4: green check ok (verify rc 0) — c0df81224281
Task 5: self-applied from the plan's patch (2eb231c0baca)
Task 5: green check ok (verify rc 0) — 2eb231c0baca
Task -: dispatched worktree-path-and-settling·review (standard, sonnet)
Task 1: review ✅ clean
Task 1: complete (commits 5f014d6a7ad0..2eb231c0baca, review clean)
Task 3: review ✅ clean
Task 3: complete (commits bf19a0868961..2eb231c0baca, review clean)
Task 4: review ✅ clean
Task 4: complete (commits d58b18a50e31..2eb231c0baca, review clean)
Task 5: review ✅ clean
Task 5: complete (commits c0df81224281..2eb231c0baca, review clean)
Task 5: minor (deferred): board/code_comments.py:10-30: '#' comments in .php, ';' comments in .ini/.cfg and inner lines of Lua --[[ ]] (likewise Ruby =begin) blocks count as code, so a quote wholly in such a comment can settle a pair. Mask these forms or drop the type on purpose.
Task 5: minor (deferred): board/code_comments.py:41-47: shell dotfiles without a shebang (.zshrc, .zprofile, .bashrc) get no style, so their comments can settle a pair. Treat them as shell.
Task 3: minor (deferred): board/dream_evidence.py:260-264: after a rename the file does not exist under its new name at the entry's day, so a reworded line passes the nothing-new rule. Compare with the file under its old name.
Task -: dispatched worktree-path-and-settling·final_review (frontier, fable)
Final review: 0 critical/important finding(s)
Task 3: minor (deferred): board/dream_evidence.py:269 (with :302-303): rule 1 compares the words of the whole file line, not of the quote. When the quote stood word for word in the old file and another word of the same line changed after the entry's day, the pair settles on an old statement (old line 'The board listens on port 7701. It uses two threads.', new '... three threads.', quote 'The board listens on port 7701'). A fix must refuse when the old file already holds the quote itself (white space folded) or every word of the quote in one passage, and still settle a quote that holds the changed number or name.
Task 3: minor (deferred): board/dream_evidence.py:231: the old passage is capped at 1.5 times the words of the new line, so a line that dropped more than a third of its old sentence is not found in the old file and settles, although the old sentence holds every word of it. A fix must find the old sentence whatever its length (for example a window of neighbouring old lines) and keep test_words_far_apart_in_the_old_file_are_no_passage green.
Task 3: minor (deferred): board/dream_evidence.py:254: rule 1 dates the old wording by the committer date along the first parents, while the check at :307-313 dates a line by the older of author and committer date anywhere in the history. A sentence authored on or before the entry's day that reached main later (a rebased commit, or a side branch merged later, which test_a_side_branch_merged_later_does_not_count pins) is refused when quoted as it is and settles once reworded. A fix must make a reworded line no newer than its unreworded self, for example by also comparing with the newest version of the file whose commit's older day (_older_day) is on or before the entry's day.
