#!/bin/zsh
# bin/dev starts the project's engine when it creates the session: not on reattach, not with DEV_NO_ENGINE=1.
# Scratch tmux server, stub `node` first on PATH (copied from test_engine_start.zsh; every preflight exits 0).
source "${0:A:h}/lib.zsh"
R="${0:A:h:h:h}"
tt_setup
work="$(mktemp -d)"; work="${work:A}"; trap 'rm -rf "$work"; tt_teardown' EXIT INT TERM
mkdir -p "$work/bin" "$work/eng"
for n in devone devtwo; do
  mkdir -p "$work/$n"; git -C "$work/$n" init -q
  git -C "$work/$n" -c user.email=t@e -c user.name=T commit -q --allow-empty -m init
done
nodelog="$work/node.log"
cat > "$work/bin/node" <<STUB
#!/bin/sh
echo "ARGV \$*" >> "$nodelog"
case "\$*" in
  *--preflight*) exit 0 ;;
  *) echo "engine output line"; sleep 30 ;;
esac
STUB
chmod +x "$work/bin/node"
export PATH="$work/bin:$PATH" TC_ENGINE_DIR="$work/eng"
unset DEV_NO_ENGINE
export DEV_NO_ATTACH=1 DEV_NO_LEAD=1 TC_LAYOUT=/usr/bin/true
D="$R/bin/dev"
wins() { tt list-windows -t "=$1:" -F '#{window_name}' 2>/dev/null; }
npre() { local n; n="$(grep -c -- 'start --preflight' "$nodelog" 2>/dev/null)"; print -r -- "${n:-0}" }

"$D" "$work/devone" >/dev/null 2>&1
check "create: preflight ran" tt_wait 5 grep -q -- 'start --preflight' "$nodelog"
check "create: then start --here" tt_wait 5 grep -q -- 'start --here' "$nodelog"
check "create: preflight comes before --here" test "$(grep -n -- 'start --preflight' "$nodelog" | head -1 | cut -d: -f1)" -lt "$(grep -n -- 'start --here' "$nodelog" | head -1 | cut -d: -f1)"
check "create: window engine in devone-bg" tt_wait 5 sh -c "$TT_BIN list-windows -t '=devone-bg:' -F '#{window_name}' | grep -qx engine"

before="$(npre)"
"$D" "$work/devone" >/dev/null 2>&1
check "reattach: no new preflight line" test "$(npre)" = "$before"

before="$(npre)"
DEV_NO_ENGINE=1 "$D" "$work/devtwo" >/dev/null 2>&1
check "DEV_NO_ENGINE=1: no preflight line" test "$(npre)" = "$before"
check "DEV_NO_ENGINE=1: no engine window" test -z "$(wins devtwo-bg | grep -x engine)"
# A folder that is not its own git toplevel gets no engine: under a git $HOME it would start in $HOME and record $HOME/.git as its repo.
mkdir -p "$work/home/plain" "$work/loose"; git -C "$work/home" init -q
git -C "$work/home" -c user.email=t@e -c user.name=T commit -q --allow-empty -m init
before="$(npre)"
err="$(HOME="$work/home" "$D" "$work/home/plain" 2>&1 >/dev/null)"
check "plain folder under a git HOME: session created" tt has-session -t "=plain"
check "plain folder under a git HOME: no preflight line" test "$(npre)" = "$before"
check "plain folder under a git HOME: no engine window" test -z "$(wins plain-bg | grep -x engine)"
check "plain folder under a git HOME: no failure line" test -z "$(print -r -- "$err" | grep 'engine start failed')"
before="$(npre)"
err="$("$D" "$work/loose" 2>&1 >/dev/null)"
check "plain folder outside git: session created" tt has-session -t "=loose"
check "plain folder outside git: no preflight line" test "$(npre)" = "$before"
check "plain folder outside git: no failure line" test -z "$(print -r -- "$err" | grep 'engine start failed')"
print "  (checked $(wc -l < "$nodelog" | tr -d ' ') log lines)"
tt_done
