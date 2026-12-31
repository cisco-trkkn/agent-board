"""/new-project's bot step with a spare bot (board/discord_spares.py): the claim, the rename, the dead token, Retry after a
crash, the card without a spare, and the leak test. Fake Discord and fake tmux-ctl from test_newproject; scratch TC_STATE.
The one real call is _http's PATCH against a server on 127.0.0.1."""
import http.server
import json
import os
import sys
import threading
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import discord_spares as sp  # noqa: E402
import newproject as np  # noqa: E402
import tc_env  # noqa: E402
from test_newproject import GUILD, NOW, TOKEN, Base, FakeRest  # noqa: E402

REAL_HTTP = np._http
ONE, TWO = "SPARE1.tok.DUMMYsecretONE", "SPARE2.tok.DUMMYsecretTWO"
USER, NICK = "/users/@me", f"/guilds/{GUILD}/members/@me"


class SpareRest(FakeRest):
    """Every token answers like TOKEN but the ones in `dead`. PATCHes are recorded; answers[path] is a status or an exception."""
    def __init__(self):
        super().__init__()
        self.dead, self.patches, self.answers = set(), [], {}

    def __call__(self, method, path, token, body=None):
        if method == "PATCH":
            self.patches.append((path, body, token))
            got = 401 if token in self.dead else self.answers.get(path, 200)
            if isinstance(got, BaseException):
                raise got
            return got, None
        return super().__call__(method, path, "" if token in self.dead else TOKEN)


class SpareBase(Base):
    def setUp(self):
        super().setUp()
        self.rest = SpareRest()
        p = mock.patch.object(np, "_http", self.rest)
        p.start()
        self.addCleanup(p.stop)

    def spare(self, name, token, added):
        sp._private(sp._root() / name)
        sp._write(sp._root() / name / ".env", f"DISCORD_BOT_TOKEN={token}\n")
        sp._save(name, {"app_id": "777", "bot_id": "777", "added": added, "state": "ok", "project": "", "error": ""})

    def two(self):
        self.spare("spare-1", ONE, 1.0)
        self.spare("spare-2", TWO, 2.0)

    def saved(self):
        return [stdin for a, stdin in self.ctl.calls if a[:2] == ["discord", "token"]]

    def states(self):
        return {s["name"]: s["state"] for s in sp.listing()}

    def card(self):
        return self.last_card()["text"]

    def buttons(self):
        return [b["label"] for row in self.last_card()["rows"] for b in row]

    def retry(self, name="np1"):
        return np.on_click(self.bot, "U1", f"ab:np:retry:{name}:bot")


class Spare(SpareBase):
    def test_a_spare_needs_no_click(self):
        self.two()
        self.assertEqual(self.modal(), "started")
        self.assertEqual(self.rest.patches, [(USER, {"username": "np1"}, ONE)])
        self.assertEqual(self.saved(), [ONE + "\n"])
        self.assertIn(["discord", "token", "--project", "np1"], self.ctl.argvs())
        self.assertNotIn(ONE, json.dumps([a for a, _ in self.ctl.calls]))
        self.assertEqual(self.state()["spare"], "spare-1")
        self.assertFalse((sp._root() / "spare-1").exists())
        self.assertEqual((self.steps()["bot"], self.steps()["check"], self.steps()["joined"]), ("done", "done", "waiting"))
        self.assertIn("✅ 2. Bot: spare bot spare-1", self.card())
        self.assertNotIn("still spare-1", self.card())
        self.assertNotIn("add the bot", self.card())
        self.assertNotIn("Paste token", self.buttons() if self.last_card()["rows"] else [])
        self.rest.guilds = [GUILD]
        self.clock.t += np.POLL_S
        np.tick(self.bot, self.clock.t)
        self.assertEqual(self.steps()["joined"], "done")
        self.assertEqual(self.steps()["channel"], "running")

    def test_refused_rename_sets_a_nickname_cut_to_32(self):
        name = "a-project-name-that-is-longer-than-thirty-two"
        for i, answer in enumerate((400, 429, OSError("down"), ValueError(f"header Bot {ONE}"))):
            with self.subTest(answer=repr(answer)[:12]):
                project = f"{name}-{i}"
                self.spare("spare-1", ONE, 1.0)
                self.rest.patches, self.rest.answers = [], {USER: answer}
                self.modal(name=project)
                self.assertEqual(self.rest.patches, [(USER, {"username": project[:32]}, ONE), (NICK, {"nick": project[:32]}, ONE)])
                self.assertIn("the bot's own name is still spare-1", self.card())
                self.assertNotIn("nickname", self.card())
                self.assertEqual(self.steps(project)["check"], "done")

    def test_a_refused_nickname_is_said_and_the_setup_goes_on(self):
        self.spare("spare-1", ONE, 1.0)
        self.rest.answers = {USER: 400, NICK: 403}
        self.modal()
        self.assertIn("the bot's own name is still spare-1, and the nickname could not be set either", self.card())
        self.assertEqual((self.steps()["bot"], self.steps()["check"]), ("done", "done"))

    def test_a_dead_spare_is_named_and_the_next_taken(self):
        self.two()
        self.rest.dead = {ONE}
        self.modal()
        self.assertEqual(self.states(), {"spare-1": "bad"})
        self.assertEqual(self.saved(), [TWO + "\n"])
        self.assertEqual(self.state()["spare"], "spare-2")
        self.assertIn("spare-1's token was rejected: it is marked bad", self.card())

    def test_a_token_rejected_at_the_nickname_marks_the_spare_bad(self):
        self.two()
        real = self.rest.__call__

        def http(method, path, token, body=None):
            if token == ONE:
                return (400 if path == USER else 401), None
            return real(method, path, token, body)

        with mock.patch.object(np, "_http", http):
            self.modal()
        self.assertEqual((self.states(), self.saved()), ({"spare-1": "bad"}, [TWO + "\n"]))

    def test_all_spares_dead_asks_the_phone_and_names_them(self):
        self.two()
        self.rest.dead = {ONE, TWO}
        self.modal()
        self.assertEqual(self.steps()["bot"], "waiting")
        self.assertEqual(self.states(), {"spare-1": "bad", "spare-2": "bad"})
        for text in ("No spare bot left.", "spare-1's token was rejected", "spare-2's token was rejected"):
            self.assertIn(text, self.card())
        self.assertEqual(self.buttons(), ["Paste token"])
        self.assertEqual(self.saved(), [])
        self.assertEqual(self.paste()[0], "token received")
        self.assertEqual(self.steps()["check"], "done")

    def test_a_bot_pasted_after_a_spare_failed_the_check_is_not_called_a_spare(self):
        self.spare("spare-1", ONE, 1.0)
        self.rest.flags = 0
        self.modal()
        self.assertEqual(self.steps()["check"], "failed")
        self.rest.flags = 1 << 18
        self.rest.dead = {ONE}   # the saved token stops working
        np.on_click(self.bot, "U1", "ab:np:retry:np1:check")
        self.assertEqual(self.steps()["bot"], "waiting")
        self.assertNotIn("No spare bot left.", self.card())
        self.assertEqual(self.paste()[0], "token received")
        self.assertIsNone(self.state()["spare"])
        self.assertIn("open the Invite link above and add the bot", self.card())

    def test_retry_after_a_crash_takes_the_claimed_spare(self):
        # mutation: claim without looking for the project's own spare -> the retry saves spare-2's token
        self.two()
        self.ctl.fail["discord token"] = (1, "discord: disk full")
        self.modal()
        self.assertEqual(self.steps()["bot"], "failed")
        self.assertIn("Retry bot", self.buttons())
        self.assertIn("discord: disk full", self.card())
        self.assertEqual(self.states(), {"spare-1": "claimed", "spare-2": "ok"})
        del self.ctl.fail["discord token"]
        self.assertEqual(self.retry(), "retrying")
        self.assertEqual(self.saved()[-1], ONE + "\n")
        self.assertEqual(self.states(), {"spare-2": "ok"})
        self.assertEqual(self.steps()["check"], "done")

    def test_a_resume_between_the_claim_and_the_start_goes_on_with_the_same_spare(self):
        self.two()
        real = np._start

        def dies_at_bot(d, name, s, *a, **kw):
            if s != "bot":
                real(d, name, s, *a, **kw)

        with mock.patch.object(np, "_start", dies_at_bot):
            self.modal()
        self.assertEqual((self.steps()["bot"], self.states(), self.saved()),
                         ("pending", {"spare-1": "claimed", "spare-2": "ok"}, []))
        self.assertEqual(np.on_slash(self.bot, {"name": "np1", "channel_id": "CC", "iid": "I3"}), "resumed")
        self.assertEqual(self.saved(), [ONE + "\n"])
        self.assertEqual(self.states(), {"spare-2": "ok"})
        self.assertEqual((self.steps()["bot"], self.steps()["check"], self.steps()["joined"]), ("done", "done", "waiting"))

    def test_a_resume_between_the_claim_and_the_start_takes_no_second_spare(self):
        self.two()
        real, ran = np._start, []

        def resumed_first(d, name, s, *a, **kw):
            if s == "bot" and not ran:
                ran.append(1)
                np.on_slash(self.bot, {"name": "np1", "channel_id": "CC", "iid": "I3"})
            return real(d, name, s, *a, **kw)

        with mock.patch.object(np, "_start", resumed_first):
            self.modal()
        self.assertEqual((ran, self.saved(), self.states()), ([1], [ONE + "\n"], {"spare-2": "ok"}))
        self.assertEqual((self.steps()["bot"], self.steps()["check"]), ("done", "done"))

    def test_a_board_restart_goes_on_with_the_same_spare(self):
        self.two()
        dies = lambda fn: None if np.load("np1")["steps"]["bot"]["state"] == "running" else fn()
        with mock.patch.object(np, "_spawn", dies):   # the bot step's worker dies with the board
            self.modal()
        self.assertEqual((self.steps()["bot"], self.state()["spare"]), ("running", "spare-1"))
        self.assertIn("taking the spare bot spare-1", self.card())
        self.clock.t += np.STALE_RUN_S + 1
        np.tick(self.bot, self.clock.t)
        self.assertEqual(self.steps()["bot"], "failed")
        self.retry()
        self.assertEqual(self.saved(), [ONE + "\n"])
        self.assertEqual(self.states(), {"spare-2": "ok"})

    def test_a_crash_after_the_token_was_saved_takes_no_second_spare(self):
        real = sp.release

        def release_then_die(name):
            real(name)
            raise RuntimeError("killed")

        for label, broken in (("before the delete", mock.Mock(side_effect=RuntimeError("killed"))), ("after the delete", release_then_die)):
            with self.subTest(label):
                project = "np1" if label == "before the delete" else "np2"
                self.two()
                calls = len(self.saved())
                with mock.patch.object(sp, "release", broken):
                    self.modal(name=project)
                self.assertEqual(self.steps(project)["bot"], "failed")
                self.retry(project)
                self.assertEqual(self.saved()[calls:], [ONE + "\n"])
                self.assertEqual(self.states(), {"spare-2": "ok"})
                self.assertEqual(self.steps(project)["check"], "done")

    def test_a_reused_spare_name_is_not_deleted_by_an_old_setup(self):
        self.spare("spare-1", ONE, 1.0)
        self.ctl.fail["discord token"] = (1, "x")
        self.modal()
        del self.ctl.fail["discord token"]
        d = tc_env.discord_dir("np1")
        d.mkdir(parents=True)
        (d / ".env").write_text(f"DISCORD_BOT_TOKEN={TOKEN}\n")   # another token than the folder's
        self.retry()
        self.assertEqual(self.states(), {"spare-1": "claimed"})
        self.assertEqual(self.steps()["check"], "done")

    def test_an_unreadable_store_fails_the_step_with_a_retry(self):
        with mock.patch.object(sp, "claim", side_effect=PermissionError("no")):
            self.modal()
        self.assertEqual(self.steps()["bot"], "failed")
        self.assertIn("could not read the spare bots (PermissionError)", self.card())
        self.spare("spare-1", ONE, 1.0)
        self.retry()
        self.assertEqual(self.saved(), [ONE + "\n"])


class Card(SpareBase):
    STEPS_TEXT = (f"⏳ 2. Bot: No spare bot left.\n   In the Developer Portal ({np.PORTAL}):\n   1. New Application\n   2. Bot\n"
                  "   3. Turn on Message Content Intent\n   4. Reset Token, then Paste token\n▫️ 3. Check")

    def test_no_spare_shows_the_phone_steps(self):
        self.modal()
        self.assertEqual(self.steps()["bot"], "waiting")
        self.assertIn(self.STEPS_TEXT, self.card())
        self.assertEqual(self.buttons(), ["Paste token"])
        self.assertEqual(self.rest.patches, [])
        self.assertTrue(self.card().endswith("\nSpare bots: 0 left, top up at the Mac"))
        self.assertEqual(self.card().count("Mac"), 1)   # the footer only: no step needs it

    def test_the_footer_shows_only_below_two_spares(self):
        for n in (3, 2, 1):
            self.spare(f"spare-{n}", f"S{n}.tok.x", float(n))
        for name, left in (("np1", 2), ("np2", 1), ("np3", 0)):
            self.modal(name=name)
            text = self.card()
            if left >= 2:
                self.assertNotIn("Spare bots:", text)
            else:
                self.assertTrue(text.endswith(f"\nSpare bots: {left} left, top up at the Mac"), text)

    def test_the_footer_survives_a_long_card(self):
        self.modal()
        st = self.state()
        st["target"] = "x" * 3000
        text = np.render(st)[0]
        self.assertLessEqual(len(text), 2000)
        self.assertTrue(text.endswith("Spare bots: 0 left, top up at the Mac"))


class Leak(SpareBase):
    def test_only_env_files_hold_a_spares_token(self):
        """One setup per failing call, each error quoting the token; then every file, the log and the cards are searched."""
        boom = ValueError(f"Invalid header value b'Bot {ONE}'")
        echo = (1, f"discord: could not write {ONE}")
        cases = {
            "rename": lambda: mock.patch.dict(self.rest.answers, {USER: boom}),
            "nickname": lambda: mock.patch.dict(self.rest.answers, {USER: 400, NICK: boom}),
            "save-output": lambda: mock.patch.dict(self.ctl.fail, {"discord token": echo}),
            "save-raises": lambda: mock.patch.object(np, "_do_token", side_effect=boom),
            "claim": lambda: mock.patch.object(sp, "claim", side_effect=boom),
            "token": lambda: mock.patch.object(sp, "token", side_effect=boom),
            "mark-bad": lambda: mock.patch.object(sp, "mark_bad", side_effect=boom),
            "release": lambda: mock.patch.object(sp, "release", side_effect=boom),
        }
        for name, broken in cases.items():
            with self.subTest(name):
                self.spare("spare-1", ONE, 1.0)
                self.rest.dead = {ONE} if name == "mark-bad" else set()
                with broken():
                    self.modal(name=name)
                    self.retry(name)
                state = Path(os.environ["TC_STATE"])
                holding = [str(p.relative_to(state)) for p in state.rglob("*")
                           if p.is_file() and p.name != ".env" and ONE.encode() in p.read_bytes()]
                self.assertEqual(holding, [])
                self.assertNotIn(ONE, self.err.getvalue())
                self.assertNotIn(ONE, json.dumps(self.outbox()))
                self.assertNotIn(ONE, json.dumps([a for a, _ in self.ctl.calls]))
                with sp._locked():   # the next case starts with an empty store
                    pass
                sp.release("spare-1")


class RealHttp(unittest.TestCase):
    def test_patch_sends_the_json_body_with_the_bot_token(self):
        got = []

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_PATCH(self):
                got.append((self.path, self.headers["Authorization"], self.headers["Content-Type"],
                            json.loads(self.rfile.read(int(self.headers["Content-Length"])))))
                self.send_response(200)
                self.end_headers()
                self.wfile.write(b'{"id": "1"}')

            def log_message(self, *a):
                pass

        srv = http.server.HTTPServer(("127.0.0.1", 0), Handler)
        self.addCleanup(srv.server_close)
        t = threading.Thread(target=srv.handle_request, daemon=True)
        t.start()
        with mock.patch.object(np, "API", f"http://127.0.0.1:{srv.server_port}"), mock.patch.dict(os.environ, {"no_proxy": "*"}):
            self.assertEqual(REAL_HTTP("PATCH", "/users/@me", "DUMMY", body={"username": "np1"}), (200, {"id": "1"}))
        t.join(5)
        self.assertEqual(got, [("/users/@me", "Bot DUMMY", "application/json", {"username": "np1"})])


if __name__ == "__main__":
    unittest.main()
