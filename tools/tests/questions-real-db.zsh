#!/usr/bin/env zsh
# S4 b end-to-end on a COPY of the live agent-board engine database: `engine question tick` and `engine rebuild --check`.
# Not a test_*.zsh file, so run-all.zsh and all.zsh never pick it up. Run by hand: zsh tools/tests/questions-real-db.zsh
emulate -L zsh
setopt pipefail
root=${0:A:h:h:h}
live=$HOME/.local/state/agent-board/engine
if [[ ! -f $live/agent-board.sqlite ]]; then
  echo "SKIP: no live engine database at $live/agent-board.sqlite"
  exit 0
fi
scratch=$(mktemp -d) || { echo "FAIL: mktemp"; exit 1; }
trap 'rm -rf "$scratch"' EXIT
mkdir -p "$scratch/engine" "$scratch/state/discord/agent-board"
cp "$live/agent-board.sqlite" "$scratch/engine/" || { echo "FAIL: copy of the database"; exit 1; }
[[ -f $live/agent-board.sqlite-wal ]] && cp "$live/agent-board.sqlite-wal" "$scratch/engine/"
echo '{"channel": "123456789"}' > "$scratch/state/discord/agent-board/bridge.json"
export TC_ENGINE_DIR=$scratch/engine TC_STATE=$scratch/state
unset TMUX TMUX_PANE TMUX_DASH_TMUX_ARGS TC_DESK
export NODE_NO_WARNINGS=1
eng=(node "$root/engine/bin/engine.js")

before=$("${eng[@]}" rebuild --check --project agent-board 2>&1 | tail -n 1)
tick=$("${eng[@]}" question tick --project agent-board 2>&1 | tail -n 1)
[[ $tick == ticked ]] || { echo "FAIL: tick printed '$tick', not 'ticked'"; exit 1; }
after=$("${eng[@]}" rebuild --check --project agent-board 2>&1 | tail -n 1)
[[ $before == $after ]] || { echo "FAIL: rebuild --check changed after the tick: '$before' -> '$after'"; exit 1; }

open=$(node -e '
const { DatabaseSync } = require("node:sqlite");
const d = new DatabaseSync(process.env.TC_ENGINE_DIR + "/agent-board.sqlite", { readOnly: true });
console.log(d.prepare("SELECT COUNT(*) AS n FROM waits WHERE answered_at IS NULL").get().n);
') || { echo "FAIL: reading open waits"; exit 1; }
linked=$("${eng[@]}" question list --project agent-board 2>&1 | node -e '
let s = ""; process.stdin.on("data", (c) => s += c).on("end", () => {
  const w = new Set(); let n = 0;
  for (const l of s.split("\n")) { if (!l.trim().startsWith("{")) continue; const r = JSON.parse(l); if (r.wait != null) { n++; w.add(r.wait); } }
  console.log(n === w.size ? n : "dup:" + n + "/" + w.size);
});') || { echo "FAIL: question list"; exit 1; }
[[ $linked == $open ]] || { echo "FAIL: $open open waits but $linked linked rows"; exit 1; }

outbox=$scratch/state/discord/agent-board/outbox
files=$(ls "$outbox" 2>/dev/null | wc -l | tr -d ' ')
grep -qs needs_you "$outbox"/* || { echo "FAIL: no needs_you op in the scratch outbox ($files files)"; exit 1; }
echo "PASS: $open open waits linked, $files outbox files"
