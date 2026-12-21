# S3 inventory: where each rule goes

Spec: `docs/superpowers/specs/2026-12-15-s3-thinking-threads-design.md` (S3 a). Sources are read as of commit e00daecb; the line numbers in the Source column refer to that commit. Nothing is deleted by S3 a: the Home column says where each rule lives after S3 c, or why it ends. The user reviews this table; a row the user rejects blocks only that row's deletion in S3 c. `tools/tests/test_s3_inventory.py` checks that every block of every source has exactly one row and that every Home is valid.

Homes: `thinker § <heading>` (`claude/thinker.md`), `helper § <heading>` (`claude/helper.md`), `lessons § <heading>` (the `agent-board:lessons` skill), `jobs/<kind> § <heading>`, `skill:<name> § <heading>`, `engine: <where>`, `obsolete because <reason>`, `open: <question>`.

## Summary

Pending (written by the last task of the plan).

## Startup measurement

Pending (written by the measurement task).
