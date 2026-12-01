# trust dialog fixtures: real Claude Code folder-trust screens

Captured 2026-11-30 from `claude --version` = **2.1.332 (Claude Code)** for the engine worker folder trust spec
(`docs/superpowers/specs/2026-11-25-engine-worker-trust-design.md`, D5 and D6). `trust_dialog_fixtures.test.js`
asserts that the engine's detection line (`DIALOG_LINE` in `engine/lib/engine/trust.js`) is on both captures and on
the older `tools/tests/fixtures/dialogs/trust.txt` (2.1.328).

## Files

| file | folder | screen |
|---|---|---|
| `trust-dialog.txt` | fresh `git init`, nothing else | folder-trust dialog: `❯ No, exit` is the default row, then `Yes, I trust this folder`; footer `Enter to confirm · Esc to cancel` |
| `trust-dialog-hooks.txt` | fresh `git init` plus `.claude/settings.json` declaring one `Stop` hook | the same dialog with the hooks warning between `Claude Code'll be able to read, edit, and execute files here.` and `Security guide` |

The hooks folder's `.claude/settings.json`:

    {"hooks": {"Stop": [{"hooks": [{"type": "command", "command": "true"}]}]}}

## Hooks warning (2.1.332)

The hooks capture adds these two lines (each starts with one space in the file; a blank line is between them):

    ⚠ This folder configures hooks that can run commands without asking, declared in .claude/settings.json
    Trusting this folder loads .claude/settings.json (runs commands).

Apart from them and the three trailing blank rows they push off the 50-row screen, the two captures are identical.

## Commands used

As `tools/tests/fixtures/dialogs/README.md` "Commands used", with these differences: the tmux client ran under `env -i`
(the caller was a teammate; this also unsets `TMUX`, `TMUX_PANE` and `TMUX_DASH_TMUX_ARGS`), one server held both
panes, and nothing was typed into either.

    CLEAN=(env -i HOME=… USER=… SHELL=/bin/zsh TERM=xterm-256color LANG=… TMPDIR=… PATH=…)
    T=($CLEAN ~/.local/bin/tmux -L trustcap-$$ -f /dev/null)
    S=$(mktemp -d "${TMPDIR%/}/trustcap.XXXXXX"); git -C $S init -q      # one per capture; hooks one gets .claude/settings.json
    $T new-session -d -s <plain|hooks> -x 200 -y 50 -c $S
    $T respawn-pane -k -t "=<name>:" -c $S "claude --permission-mode default"
    # poll `$T capture-pane -p -J -t "=<name>:"` until 'Enter to confirm' (cap 60 s; about 2 s here), then sleep 3
    $T capture-pane -p -J -t "=<name>:" | sed -e "s|$(cd $S && pwd -P)|/tmp/scratch|g" -e "s|$S|/tmp/scratch|g" -e "s|${S:t}|scratch|g"
    $T kill-server                                                       # with both dialogs still up
    rm -rf $S

## No trust entry written

Read-only check of `~/.claude.json`, run before the two panes started and again after their processes had exited: is each
scratch root (as `pwd -P` gives it and as `$TMPDIR` spells it) a key of `projects`, and does its basename occur anywhere
in the file?

    python3 -I -c '…raw = open(~/.claude.json).read(); projects = json.loads(raw).get("projects", {});
                   for each root: root in projects, os.path.basename(root) in raw'

Before:

    plain root (realpath): in projects: False; basename anywhere in file: False
    plain root (TMPDIR spelling): in projects: False; basename anywhere in file: False
    hooks root (realpath): in projects: False; basename anywhere in file: False
    hooks root (TMPDIR spelling): in projects: False; basename anywhere in file: False

After:

    plain root (realpath): in projects: False; basename anywhere in file: False
    plain root (TMPDIR spelling): in projects: False; basename anywhere in file: False
    hooks root (realpath): in projects: False; basename anywhere in file: False
    hooks root (TMPDIR spelling): in projects: False; basename anywhere in file: False

## Redaction

The scratch folder (its `/private/var/…` and `$TMPDIR` spellings, and its basename) became `/tmp/scratch` / `scratch`.
`grep -c '/Users/\|/var/folders'` gives 0 for both files.

## Cleanup evidence

After `kill-server`, both `claude` processes (found by PID from `#{pane_pid}`) were gone, both scratch folders and the
socket file under `/private/tmp/tmux-<uid>/` were removed, and `~/.claude/projects/` held no directory for either root.
