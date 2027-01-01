source "${0:A:h}/lib.zsh"
# tmux-ctl discord spare add|list: the store of spare bots (board/discord_spares.py), against a fake Discord on 127.0.0.1.
# HOME and TC_STATE are temp; the proxy variables point at a closed port, so a call that misses the fake cannot leave the
# machine. The tokens are dummies.
C="${TC_CTL:-$TT_REPO/bin/tmux-ctl}"
export TC_TMUX="$TT_BIN"
tt_setup shell
S="${$(mktemp -d "${TMPDIR:-/tmp}/ttds.XXXXXX"):A}"
mkdir -p "$S/bin" "$S/home"
export HOME="$S/home"
export http_proxy=http://127.0.0.1:9 https_proxy=http://127.0.0.1:9 HTTP_PROXY=http://127.0.0.1:9 HTTPS_PROXY=http://127.0.0.1:9
unset no_proxy NO_PROXY
D="$TC_STATE/discord"; R="$D/_spare"

# the fake: the bot id is the token's first part; 401 is rejected, 500 and 600 answer with the token in the error
cat > "$S/fake.py" <<'PY'
import base64, http.server, json, socketserver, sys
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass
    def do_GET(self):
        auth = self.headers.get("Authorization", "")
        head = auth.split(" ")[-1].split(".")[0]
        bot = base64.urlsafe_b64decode(head + "=" * (-len(head) % 4)).decode()
        with open(sys.argv[2], "a") as f:
            f.write(self.path + "\n")
        if bot == "600":   # not an HTTP status line: urllib's error quotes it
            self.wfile.write(("garbage " + auth + "\r\n\r\n").encode())
            return
        body = {"/api/v10/users/@me": {"id": bot}, "/api/v10/applications/@me": {"id": "9" + bot, "flags": 1 << 19},
                "/api/v10/users/@me/guilds": [{"id": "999"}]}.get(self.path, {})
        code = int(bot) if bot in ("401", "500") else 200
        data = json.dumps(body if code == 200 else {"message": auth}).encode()
        self.send_response(code)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)
class S(http.server.ThreadingHTTPServer):
    def server_bind(self):   # no socket.getfqdn(): it takes 30 s+ on the macOS CI runner, past the wait for the port below
        socketserver.TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address[:2]
s = S(("127.0.0.1", 0), H)
with open(sys.argv[1], "w") as f:
    f.write(str(s.server_address[1]))
s.serve_forever()
PY
python3 -I "$S/fake.py" "$S/port" "$S/calls" 2>"$S/fake.err" &
FAKE=$!
cleanup() { kill $FAKE 2>/dev/null; rm -rf "$S" }
trap 'cleanup; tt_teardown' EXIT INT TERM
for i in {1..50}; do [[ -s $S/port ]] && break; sleep 0.1; done
check "setup: the fake Discord listens" test -s $S/port
export TC_DISCORD_API="http://127.0.0.1:$(<$S/port)/api/v10"

# a python3 first on PATH that records its argv: the token must never be on it
REALPY="${commands[python3]}"
cat > "$S/bin/python3" <<STUB
#!/bin/sh
printf '%s\n' "\$*" >> "$S/argv"
exec "$REALPY" "\$@"
STUB
chmod +x "$S/bin/python3"
export PATH="$S/bin:$PATH"

tok_of() { print -r -- "$(print -rn -- $1 | base64 | tr -d '=').GdUmMy.DUMMYsecretDUMMYsecretDUMMYsecretDUMMYsecret" }
SECRET=DUMMYsecret
TOK="$(tok_of 111)"
N=0
run() { local in="$1"; shift; (( N++ )); print -r -- "$in" | "$@" > "$S/out.$N" 2> "$S/err.$N"; rc=$?; out="$(<$S/out.$N)"; err="$(<$S/err.$N)" }

# --- add: no tmux (the harness unset TMUX), no project
run "$TOK" $C discord spare add
check "add: no server id yet: the store's error, rc 1, nothing filed" test $rc -eq 1 -a -z "$out" -a -n "$(grep 'no server id' $S/err.$N)" -a ! -e $R/spare-1
mkdir -p $D/agent-board; print -r -- '{"guild_id":"999"}' > $D/agent-board/bridge-state.json
run "$TOK" $C discord spare add
check "add: rc 0 and the folder it saved to" test $rc -eq 0 -a "$out" = "spare: spare-1 saved in $R/spare-1" -a -z "$err"
check "add: .env holds the token, mode 600" test "$(<$R/spare-1/.env)" = "DISCORD_BOT_TOKEN=$TOK" -a "$(mode $R/spare-1/.env)" = 600
check "add: the calls went to the fake" test "$(grep -c . $S/calls)" = 3
run "$(tok_of 222)" $C discord spare add two
check "add <name>: filed under the name" test $rc -eq 0 -a "$out" = "spare: two saved in $R/two" -a -f $R/two/.env

# --- error paths: the store's message, no token
run "$TOK" $C discord spare add
check "add again: already a spare, rc 1" test $rc -eq 1 -a -n "$(grep 'already used by spare-1' $S/err.$N)"
run "$(tok_of 401)" $C discord spare add
check "add, token rejected: rc 1" test $rc -eq 1 -a -n "$(grep 'token rejected' $S/err.$N)"
run "$(tok_of 500)" $C discord spare add
check "add, Discord answers 500 quoting the token: rc 1" test $rc -eq 1 -a -n "$(grep 'Discord answered 500' $S/err.$N)"
run "$(tok_of 600)" $C discord spare add
check "add, a broken answer quoting the token: rc 1, the class only" test $rc -eq 1 -a -n "$(grep 'the Discord call failed (BadStatusLine)' $S/err.$N)"
run "has space $TOK" $C discord spare add
check "add, not a token: rc 1, nothing new" test $rc -eq 1 -a -n "$(grep 'does not look like a bot token' $S/err.$N)"
run "" $C discord spare add
check "add, empty stdin: rc 1" test $rc -eq 1

# --- refusals of the command line
mv $S/argv $S/argv.add   # kept for the final scan: these are the calls of the piped adds
for form in "add $TOK" "add two $TOK" "add --project=$TOK" "$TOK" "list $TOK"; do
  run "$TOK" $C discord spare ${=form}
  check "token as an argument (${form%% *} ...): rc 2" test $rc -eq 2 -a -z "$out"
done
for form in "" "remove" "add a b" "list x" "add --project alpha" "add Bad.Name" "add ../x"; do
  run "$TOK" $C discord spare ${=form}
  check "usage (spare ${form}): rc 2, nothing printed on stdout" test $rc -eq 2 -a -z "$out"
done
check "refusals: the store was not started" test ! -s $S/argv

# --- list
run "" $C discord spare list
check "list: the store's lines and the count" test $rc -eq 0 -a "$out" = $'spare-1  ok\ntwo  ok\n2 left'
python3 -c 'import sys; sys.path.insert(0, sys.argv[1]); import discord_spares as s; s.mark_bad("two", "Discord answered 401 for Bot " + s.token("two"))' "$TT_REPO/board"
run "" $C discord spare list
check "list: a bad spare with its error, scrubbed" test $rc -eq 0 -a "$out" = $'spare-1  ok\ntwo  bad  Discord answered 401 for Bot ***\n1 left'
print -r -- 'not json' > $R/two/spare.json
run "" $C discord spare list
check "list: an unreadable spare is left out" test $rc -eq 0 -a "$out" = $'spare-1  ok\n1 left'

# --- release: a claimed spare of an abandoned setup is free again
claim() { python3 -c 'import sys; sys.path.insert(0, sys.argv[1]); import discord_spares as s; s.claim(sys.argv[2])' "$TT_REPO/board" "$1" }
claim alpha
run "" $C discord spare list
check "release: setup: spare-1 is claimed" test "$out" = $'spare-1  claimed  alpha\n0 left'
mkdir -p $D/alpha; cp $R/spare-1/.env $D/alpha/.env
run "" $C discord spare release spare-1
check "release: the project saved this token: rc 1, said in use" test $rc -eq 1 -a -z "$out" -a -n "$(grep 'in use by alpha' $S/err.$N)"
run "" $C discord spare list
check "release, refused: still claimed" test "$out" = $'spare-1  claimed  alpha\n0 left'
rm $D/alpha/.env
run "" $C discord spare release spare-1
check "release: rc 0 and the count" test $rc -eq 0 -a "$out" = $'released spare-1\n1 left' -a -z "$err"
run "" $C discord spare release spare-1
check "release, not claimed: rc 1" test $rc -eq 1 -a -n "$(grep 'not claimed' $S/err.$N)"
run "" $C discord spare release nope
check "release, unknown name: rc 1" test $rc -eq 1 -a -n "$(grep 'no such spare' $S/err.$N)"
for form in "release" "release spare-1 two" "release --project" "release $TOK"; do
  run "" $C discord spare ${=form}
  check "release usage or token (${form%% $TOK}): rc 2" test $rc -eq 2 -a -z "$out"
done

# --- at a terminal: the prompt names the folder before the paste, and the paste is not shown
cat > "$S/term.zsh" <<EOF2
export HOME="$HOME" TC_STATE="$TC_STATE" TC_DISCORD_API="$TC_DISCORD_API" PATH="$PATH"
export http_proxy="$http_proxy" https_proxy="$https_proxy" HTTP_PROXY="$HTTP_PROXY" HTTPS_PROXY="$HTTPS_PROXY"
unset TMUX no_proxy NO_PROXY
"$C" discord spare add three
print "rc=\$?"
sleep 60
EOF2
screen() { tt capture-pane -p -J -S - -t '=tt:=term' }
until_shown() { local i; for i in {1..100}; do screen 2>/dev/null | grep -q -- "$1" && return 0; sleep 0.1; done; return 1 }
tt new-window -d -t '=tt:' -n term "zsh -f $S/term.zsh"
check "terminal: the prompt names the folder" until_shown "Bot token (saved in $R/three): "
check "terminal: nothing saved before the paste" test ! -e $R/three
tt send-keys -t '=tt:=term' -l "$(tok_of 333)"
tt send-keys -t '=tt:=term' Enter
check "terminal: saved" until_shown "spare: three saved in $R/three"
check "terminal: rc 0" until_shown "rc=0"
screen > $S/screen
check "terminal: the token is not on the screen" test "$(grep -c -- $SECRET $S/screen)" = 0

# --- help
h="$($C help)"
check "help: lists spare add, list and release" test -n "$(print -r -- "$h" | grep 'tmux-ctl discord spare add \[<name>\]|list|release <name>')"
run "" $C discord spare
check "usage: names release" test -n "$(grep 'spare release <name>' $S/err.$N)"

# --- the token never appears in any output or command line, and only .env files hold it
files=( $S/out.* $S/err.* $S/fake.err )
check "scanned output files > 0 (${#files})" test ${#files} -gt 20
check "secret hits in all output = 0" test "$(cat $files | grep -c -- $SECRET)" = 0
check "argv records of the adds were kept" test -s $S/argv.add
check "secret hits in python's argv = 0" test "$(cat $S/argv.add $S/argv | grep -c -- $SECRET)" = 0
check "only .env files hold a token" test -z "$(grep -rl -- $SECRET $TC_STATE | grep -v '/\.env$')"
tt_done
