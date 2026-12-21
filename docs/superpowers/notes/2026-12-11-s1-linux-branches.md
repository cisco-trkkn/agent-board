# S1: Linux-only branches removed

Parent spec Decision 11 (no Linux support), over the files the S1 branch changed (`git diff --name-only --diff-filter=d main...HEAD`), `docs/superpowers/` excluded (plans, specs and ledgers hold no code). Line numbers are those before this change. CI runs only on `macos-latest`.

| file:line (before) | condition | what it did |
| --- | --- | --- |
| bin/tmux-ctl:487 | cwd ends in ` (deleted)` | stripped the mark Linux `lsof` puts on a removed cwd |
| board/restore.py:57 | cwd ends in ` (deleted)` | stripped the same mark |
| tools/lib/discord.zsh:191 | `/proc/<pid>/environ` readable | read the process environment from `/proc` instead of `ps -Eww` |
| tools/tests/lib.zsh:68 | GNU `stat -c` succeeds | read permission bits with GNU `stat` before BSD `stat` |
| tools/tests/test_remote_ask_guard.zsh:163 | BSD `date -v` fails | computed "13 hours ago" with GNU `date -d` |
| tools/tests/test_remote_ask_guard.zsh:188 | BSD `date -v` fails | computed "13 hours ago" with GNU `date -d` |
| tools/tests/test_remote_ask_guard.zsh:192 | BSD `date -v` fails | computed "1 hour ago" with GNU `date -d` |
| tools/tests/test_remote_ask_guard.zsh:194 | BSD `date -v` fails | computed "13 hours ago" with GNU `date -d` |
| engine/lib/engine/launchd.js:104 | `process.platform !== "darwin"` | `install` and keep-alive install refused with `macOS only` |
| engine/lib/engine/launchd.js:140 | `process.platform !== "darwin"` | `status` refused with `macOS only` |
| engine/lib/engine/launchd.js:168 | `process.platform !== "darwin"` | `uninstall` refused with `macOS only` |
| engine/lib/engine/launchd.js:180 | `process.platform !== "darwin"` | keep-alive `status` refused with `macOS only` |
| engine/lib/engine/launchd.js:221 | `process.platform !== "darwin"` | `migrate` refused with `macOS only` |
| engine/test/engine_keepalive.test.js:39, 57, 68, 75 | `process.platform !== "darwin"` | skipped four keep-alive tests |
| board/tests/test_restore_engine.py:214 | `sys.platform != "darwin"` | skipped the scratch tmux tests (the tmux and git check stays) |
| tools/tests/test_restore_e2e.zsh:8 | `$OSTYPE` not `darwin*` | skipped the whole suite and printed `ALL PASS` |
| tools/tests/test_restore_e2e.zsh:78 | `$OSTYPE` not `darwin*` | skipped the LaunchAgent environment block (the default-route check stays) |

checked: 155 files

No branch was found in a protected file, so no row ends `left: protected`.

## Search terms

Matching lines over the 155 files, fixed-string and case-sensitive.

| term | before | after |
| --- | --- | --- |
| `uname` | 0 | 0 |
| `Linux` | 12 | 7 |
| `linux` | 1 | 1 |
| `/proc/` | 2 | 0 |
| `xdg` | 0 | 0 |
| `systemd` | 0 | 0 |
| `sys.platform` | 1 | 0 |
| `process.platform` | 2 | 0 |
| `(deleted)` | 1 | 0 |

The terms miss some branches, so `darwin`, `OSTYPE`, `GNU`, `BSD`, `date -d`, `stat -c` and `isMac` were searched too.

What still matches is not a branch:

- `board/paneclass.py:39`, `board/server.py:53` and `board/server.py:148`: comments saying why the separator is printable. The code is the same on every platform.
- `docs/INSTALL.md:7`, `:416` and `:421` (the `## Linux notes` section, which holds the one `linux` line at `:7`): user documentation, left as it is.
- `docs/INSTALL.md:146`: says `restore install` prints `macOS only` on Linux. That guard is in `board/restore_schedule.py`, which the S1 branch did not change, so the sentence still holds. The same guard is in `dream_schedule.py`, `analytics_schedule.py`, `discover_schedule.py` and `scout_schedule.py`, also unchanged.
