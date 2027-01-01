"""discord_spares: the store of spare bots in discord/_spare/. Scratch TC_STATE and HOME; Discord is a fake `_http`, or a
closed local port for the one real failing call. The tokens are dummies."""
import base64
import contextlib
import fcntl
import io
import json
import os
import socket
import stat
import subprocess
import sys
import tempfile
import threading
import time
import traceback
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import discord_spares as sp  # noqa: E402
import newproject  # noqa: E402
import tc_env  # noqa: E402

GUILD = "999"
SCRIPT = str(HERE / "discord_spares.py")


def token_of(bot_id, tail="DUMMYsecret"):
    return f"{base64.urlsafe_b64encode(str(bot_id).encode()).decode().rstrip('=')}.GdUmMy.{tail}"


TOKEN = token_of(111)


class FakeDiscord:
    def __init__(self):
        self.calls, self.flags, self.guilds, self.status, self.bots = [], 1 << 19, [GUILD], {}, {}

    def __call__(self, method, path, token, *a, **kw):
        self.calls.append((method, path))
        if path in self.status:
            return self.status[path], None
        bot = base64.urlsafe_b64decode(token.split(".")[0] + "==").decode()
        if path == "/users/@me":
            return 200, {"id": bot}
        if path == "/applications/@me":
            return 200, {"id": f"9{bot}", "flags": self.flags}
        if path == "/users/@me/guilds":
            return 200, [{"id": g} for g in self.guilds]
        raise AssertionError(path)


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.d = FakeDiscord()
        for p in (mock.patch.dict(os.environ, {"TC_STATE": self.tmp.name, "HOME": self.tmp.name}),
                  mock.patch.object(newproject, "_http", self.d)):
            p.start()
            self.addCleanup(p.stop)
        host = tc_env.discord_dir("agent-board")
        host.mkdir(parents=True)
        (host / "bridge-state.json").write_text(json.dumps({"guild_id": GUILD}))
        self.root = tc_env.agent_base() / "discord" / "_spare"

    def project_token(self, name, token):
        d = tc_env.discord_dir(name)
        d.mkdir(parents=True, exist_ok=True)
        (d / ".env").write_text(f"DISCORD_BOT_TOKEN={token}\n")

    def meta(self, name):
        return json.loads((self.root / name / "spare.json").read_text())

    def refused(self, fn, *a):
        with self.assertRaises(sp.SpareError) as c:
            fn(*a)
        return str(c.exception)

    def files_holding(self, token):
        base = tc_env.agent_base()
        return sorted(str(f.relative_to(base)) for f in base.rglob("*") if f.is_file() and token.encode() in f.read_bytes())


class Add(Base):
    def test_add_files_the_token_and_the_ids(self):
        self.assertEqual(sp.add(TOKEN), "spare-1")
        self.assertEqual((self.root / "spare-1" / ".env").read_text(), f"DISCORD_BOT_TOKEN={TOKEN}\n")
        m = self.meta("spare-1")
        self.assertEqual({k: m[k] for k in ("app_id", "bot_id", "state", "project", "error")},
                         {"app_id": "9111", "bot_id": "111", "state": "ok", "project": "", "error": ""})
        self.assertIsInstance(m["added"], float)
        self.assertEqual(sp.token("spare-1"), TOKEN)

    def test_the_lowest_free_number_is_taken(self):
        for i in (1, 2, 3):
            sp.add(token_of(100 + i))
        sp.release("spare-2")
        self.assertEqual(sp.add(token_of(200)), "spare-2")
        self.assertEqual(sp.add(token_of(201), "extra"), "extra")

    def test_a_taken_name_is_not_overwritten(self):
        sp.add(token_of(1), "one")
        self.assertIn("name is taken", self.refused(sp.add, token_of(2), "one"))
        self.assertEqual(sp.token("one"), token_of(1))

    def test_a_failed_check_files_nothing(self):
        def no_intent():
            self.d.flags = 0

        cases = [("token rejected", lambda: self.d.status.update({"/users/@me": 401})),
                 ("Discord answered 500", lambda: self.d.status.update({"/applications/@me": 500})),
                 ("Discord answered 429", lambda: self.d.status.update({"/users/@me/guilds": 429})),
                 ("Message Content Intent", no_intent),
                 ("not in the server", lambda: self.d.guilds.clear()),
                 ("no server id", lambda: (tc_env.discord_dir("agent-board") / "bridge-state.json").unlink())]
        for want, broke in cases:
            self.d.flags, self.d.guilds, self.d.status = 1 << 19, [GUILD], {}
            broke()
            self.assertIn(want, self.refused(sp.add, TOKEN), want)
            self.assertEqual(sp.listing(), [], want)
            self.assertEqual(self.files_holding(TOKEN), [], want)

    def test_a_token_of_another_shape_is_refused_before_any_call(self):
        for bad in ("", "a b.c", f"{TOKEN}\nx", "tök.en.x"):
            self.assertEqual(self.refused(sp.add, bad), "that does not look like a bot token")
        self.assertEqual(self.d.calls, [])

    def test_a_spare_twice_is_refused(self):
        sp.add(TOKEN)
        self.assertEqual(self.refused(sp.add, token_of(111, "reset")), "already used by spare-1")

    def test_a_bad_spare_takes_a_new_token(self):
        for name in ("", "spare-1"):
            with self.subTest(name=name):
                if not sp.listing():
                    sp.add(TOKEN)
                sp.claim("alpha")
                sp.mark_bad("spare-1", "Discord answered 401")
                added = self.meta("spare-1")["added"]
                self.assertEqual(sp.add(token_of(111, f"reset{name}"), name), "spare-1")
                m = self.meta("spare-1")
                self.assertEqual((m["state"], m["project"], m["error"], m["added"]), ("ok", "", "", added))
                self.assertEqual(sp.token("spare-1"), token_of(111, f"reset{name}"))
                self.assertEqual(len(sp.listing()), 1)

    def test_a_bad_spare_keeps_its_token_when_a_check_fails(self):
        sp.add(TOKEN)
        sp.mark_bad("spare-1", "e")
        self.d.flags = 0
        self.assertIn("Message Content Intent", self.refused(sp.add, token_of(111, "reset"), "spare-1"))
        self.assertEqual((sp.token("spare-1"), self.meta("spare-1")["state"]), (TOKEN, "bad"))

    def test_a_claimed_spare_is_still_refused(self):
        sp.add(TOKEN)
        sp.claim("alpha")
        self.assertEqual(self.refused(sp.add, token_of(111, "reset"), "spare-1"), "already used by spare-1")
        self.assertEqual((sp.token("spare-1"), self.meta("spare-1")["state"]), (TOKEN, "claimed"))

    def test_another_bot_does_not_replace_a_bad_spare(self):
        sp.add(TOKEN)
        sp.mark_bad("spare-1", "e")
        self.assertIn("name is taken", self.refused(sp.add, token_of(222), "spare-1"))
        self.assertEqual((sp.token("spare-1"), self.meta("spare-1")["state"]), (TOKEN, "bad"))

    def test_a_bad_spares_bot_is_not_filed_under_a_second_name(self):
        sp.add(TOKEN)
        sp.mark_bad("spare-1", "e")
        self.assertEqual(self.refused(sp.add, token_of(111, "reset"), "other"), "already used by spare-1")
        self.assertEqual([s["name"] for s in sp.listing()], ["spare-1"])

    def test_a_bad_spare_of_a_projects_bot_stays_refused(self):
        sp.add(TOKEN)
        sp.mark_bad("spare-1", "e")
        self.project_token("np1", token_of(111, "its own"))
        self.assertEqual(self.refused(sp.add, token_of(111, "reset")), "already used by np1")
        self.assertEqual(sp.token("spare-1"), TOKEN)

    def test_a_projects_bot_is_refused(self):
        self.project_token("np1", token_of(111, "older"))     # the same bot, with a token that was reset since
        self.assertEqual(self.refused(sp.add, TOKEN), "already used by np1")
        self.assertEqual(sp.listing(), [])

    def test_a_projects_token_that_names_no_id_is_asked_for_it(self):
        self.project_token("np1", "zzzz.x.y")
        real = self.d.__call__

        def http(method, path, token):
            return (200, {"id": "111"}) if token.startswith("zzzz.") else real(method, path, token)

        with mock.patch.object(newproject, "_http", http):
            self.assertEqual(self.refused(sp.add, TOKEN), "already used by np1")

    def test_the_project_check_runs_under_the_stores_lock(self):
        # mutation: call _project_of before `with _locked()` -> the probe gets the lock
        held, real = [], sp._project_of

        def probe(bot_id, cache):
            with open(self.root / ".lock", "a") as f:
                try:
                    fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
                    held.append(False)
                except BlockingIOError:
                    held.append(True)
            return real(bot_id, cache)

        self.root.mkdir(parents=True)
        with mock.patch.object(sp, "_project_of", probe):
            sp.add(TOKEN)
        self.assertEqual(held, [True])

    def odd_bot(self, bot_id, seen=None):
        """A fake `_http` that names `bot_id` for a `qqqq…` token, which does not decode; `seen` gets the lock's state."""
        real = self.d.__call__

        def http(method, path, token):
            if seen is not None:
                seen.append(self.lock_held())
            return (200, {"id": bot_id}) if token.startswith("qqqq.") else real(method, path, token)

        return mock.patch.object(newproject, "_http", http)

    def lock_held(self):
        sp._private(self.root)
        with open(self.root / ".lock", "a") as f:
            try:
                fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
                return False
            except BlockingIOError:
                return True

    def saved_before_the_lock_is_taken(self, token):
        real = sp._locked

        @contextlib.contextmanager
        def late():
            self.project_token("np1", token)
            with real():
                yield

        return mock.patch.object(sp, "_locked", late)

    def test_no_discord_call_is_made_under_the_lock(self):
        # mutation: resolve the saved tokens inside `with _locked()` -> the call for np1's token finds the lock held
        self.project_token("np1", "qqqq.x.y")
        held = []
        with self.odd_bot("222", held):
            self.assertEqual(sp.add(TOKEN), "spare-1")
        self.assertEqual(held, [False] * 4)      # the bot's three checks and np1's token

    def test_a_token_saved_while_the_bot_was_checked_refuses_the_add(self):
        held = []
        with self.odd_bot("222", held), self.saved_before_the_lock_is_taken("qqqq.late.y"):
            said = self.refused(sp.add, TOKEN)
        self.assertIn("np1", said)
        self.assertIn("try again", said)
        self.assertNotIn("qqqq", said)
        self.assertEqual((held, sp.listing()), ([False] * 3, []))

    def test_a_readable_token_saved_while_the_bot_was_checked_counts(self):
        # mutation: look the project up before the lock -> the bot np1 has just taken is filed as a spare
        with self.saved_before_the_lock_is_taken(token_of(111, "its own")):
            self.assertEqual(self.refused(sp.add, TOKEN), "already used by np1")
        self.assertEqual(sp.listing(), [])

    def test_two_adds_of_one_bot_at_once_leave_one_spare(self):
        # mutation: check the spares before the lock -> both adds pass and file spare-1 and spare-2
        checked, real, real_save, got = threading.Barrier(2), self.d.__call__, sp._save, []

        def http(method, path, token):
            if path == "/users/@me/guilds":
                checked.wait(10)       # both have passed Discord before either takes the lock
            return real(method, path, token)

        def slow(name, meta):
            time.sleep(0.2)
            real_save(name, meta)

        def run(tail):
            try:
                got.append(sp.add(token_of(111, tail)))
            except sp.SpareError as e:
                got.append(str(e))

        with mock.patch.object(newproject, "_http", http), mock.patch.object(sp, "_save", slow):
            ts = [threading.Thread(target=run, args=(t,)) for t in ("one", "two")]
            for t in ts:
                t.start()
            for t in ts:
                t.join(10)
        self.assertEqual(sorted(got), ["already used by spare-1", "spare-1"])
        self.assertEqual([s["name"] for s in sp.listing()], ["spare-1"])

    def test_a_saved_token_whose_bot_cannot_be_told_refuses_the_add(self):
        self.project_token("np1", "zzzz.x.y")
        real = self.d.__call__
        for answer, want in ((429, "answered 429"), (500, "answered 500"), (OSError("down"), "unreachable (OSError)")):
            def http(method, path, token, answer=answer):
                if not token.startswith("zzzz."):
                    return real(method, path, token)
                if isinstance(answer, Exception):
                    raise answer
                return answer, None

            with mock.patch.object(newproject, "_http", http):
                said = self.refused(sp.add, TOKEN)
            self.assertIn(want, said)
            self.assertIn("try again", said)
            self.assertEqual(sp.listing(), [])

    def test_a_saved_token_that_discord_rejects_does_not_block_an_add(self):
        self.project_token("np1", "zzzz.x.y")
        real = self.d.__call__
        with mock.patch.object(newproject, "_http", lambda m, p, t: (401, None) if t.startswith("zzzz.") else real(m, p, t)):
            self.assertEqual(sp.add(TOKEN), "spare-1")

    def test_names_are_checked_before_a_path_is_built(self):
        for bad in ("../x", "A", "-a", "a" * 33, "a.b", "a/b", "_spare"):
            for fn, args in ((sp.add, (TOKEN, bad)), (sp.token, (bad,)), (sp.mark_bad, (bad, "e")), (sp.release, (bad,))):
                self.assertEqual(self.refused(fn, *args), "bad spare name", (fn.__name__, bad))
        self.assertEqual(self.d.calls, [])
        self.assertFalse(self.root.exists())
        self.assertEqual(sp.add(TOKEN, "a" * 32), "a" * 32)

    def test_modes_under_umask_022(self):
        old = os.umask(0o022)
        try:
            sp.add(TOKEN)
            sp.claim("alpha")
        finally:
            os.umask(old)
        mode = lambda p: stat.S_IMODE(p.stat().st_mode)
        self.assertEqual((mode(self.root), mode(self.root / "spare-1")), (0o700, 0o700))
        self.assertEqual([mode(self.root / "spare-1" / f) for f in (".env", "spare.json")], [0o600, 0o600])


class Store(Base):
    def two(self):
        sp.add(token_of(1))
        sp.add(token_of(2))

    def test_two_claims_get_two_spares(self):
        # mutation: drop the lock -> with the pause between read and write both get spare-1
        self.two()
        real, got = sp._save, []

        def slow(name, meta):
            time.sleep(0.2)
            real(name, meta)

        with mock.patch.object(sp, "_save", slow):
            ts = [threading.Thread(target=lambda p=p: got.append(sp.claim(p))) for p in ("alpha", "beta")]
            for t in ts:
                t.start()
            for t in ts:
                t.join(10)
        self.assertEqual(sorted(g["name"] for g in got), ["spare-1", "spare-2"])

    def test_the_oldest_ok_one_is_claimed(self):
        with mock.patch.object(sp.time, "time", side_effect=[200.0, 100.0, 50.0]):
            for i, name in enumerate(("young", "old", "dead")):
                sp.add(token_of(i + 1), name)
        sp.mark_bad("dead", "Discord answered 401")
        self.assertEqual(sp.claim("alpha"), {"name": "old", "app_id": "92", "bot_id": "2"})
        self.assertEqual((self.meta("old")["state"], self.meta("old")["project"]), ("claimed", "alpha"))

    def test_a_claimed_spare_comes_back_to_its_project(self):
        self.two()
        first = sp.claim("alpha")
        self.assertEqual(sp.claim("alpha"), first)
        self.assertEqual(sp.claim("beta")["name"], "spare-2")
        self.assertIsNone(sp.claim("gamma"))

    def test_listing_left_bad_and_release(self):
        self.two()
        sp.claim("alpha")
        self.assertEqual(sp.left(), 1)
        sp.mark_bad("spare-2", "Discord answered 401")
        self.assertEqual(sp.listing(), [{"name": "spare-1", "state": "claimed", "project": "alpha", "error": ""},
                                        {"name": "spare-2", "state": "bad", "project": "", "error": "Discord answered 401"}])
        self.assertEqual(sp.left(), 0)
        sp.release("spare-1")
        sp.release("spare-1")   # a retry after a crash
        self.assertFalse((self.root / "spare-1").exists())
        self.assertEqual([s["name"] for s in sp.listing()], ["spare-2"])

    def test_a_half_written_spare_is_not_there(self):
        d = self.root / "spare-1"
        d.mkdir(parents=True)
        (d / ".env").write_text(f"DISCORD_BOT_TOKEN={TOKEN}\n")
        (self.root / "junk").mkdir()
        (self.root / "junk" / "spare.json").write_text("{not json")
        self.assertEqual((sp.listing(), sp.left(), sp.claim("alpha")), ([], 0, None))
        self.assertEqual(sp.add(token_of(5)), "spare-1")   # its number is free

    def test_an_empty_store(self):
        self.assertEqual((sp.listing(), sp.left(), sp.claim("alpha")), ([], 0, None))


class Unclaim(Base):
    """`unclaim` (the command's `release`): a claimed spare of an abandoned setup is free again."""

    def claimed(self):
        sp.add(TOKEN)
        sp.claim("alpha")

    def bot_step(self, state):
        newproject._save({"name": "alpha", "steps": {"bot": {"state": state}}})

    def test_claim_unclaim_claim_again(self):
        self.claimed()
        self.assertIsNone(sp.claim("beta"))
        sp.unclaim("spare-1")
        self.assertEqual((self.meta("spare-1")["state"], self.meta("spare-1")["project"]), ("ok", ""))
        self.assertEqual(sp.token("spare-1"), TOKEN)
        self.assertEqual(sp.claim("beta")["name"], "spare-1")

    def test_a_spare_whose_token_the_project_saved_stays_claimed(self):
        self.claimed()
        self.project_token("alpha", TOKEN)
        before = self.meta("spare-1")
        said = self.refused(sp.unclaim, "spare-1")
        self.assertIn("in use by alpha", said)
        self.assertNotIn(TOKEN, said)
        self.assertEqual((self.meta("spare-1"), sp.token("spare-1")), (before, TOKEN))

    def test_a_project_with_another_token_does_not_hold_the_spare(self):
        self.claimed()
        self.project_token("alpha", token_of(222))
        sp.unclaim("spare-1")
        self.assertEqual(self.meta("spare-1")["state"], "ok")

    def test_a_running_bot_step_keeps_the_spare(self):
        self.claimed()
        self.bot_step("running")
        before = self.meta("spare-1")
        self.assertIn("alpha's setup", self.refused(sp.unclaim, "spare-1"))
        self.assertEqual(self.meta("spare-1"), before)
        self.bot_step("failed")
        sp.unclaim("spare-1")
        self.assertEqual(self.meta("spare-1")["state"], "ok")

    def test_a_token_saved_as_the_step_fails_keeps_the_spare(self):
        # mutation: read the token before the setup state -> the worker acts between the two and the spare is freed
        self.claimed()
        self.bot_step("running")
        before, acted = self.meta("spare-1"), []

        def then_the_worker(real):
            def run(*a):
                got = real(*a)
                if not acted:      # after the first of the two reads: `discord token` writes .env, then exits non-zero
                    acted.append(True)
                    self.project_token("alpha", TOKEN)
                    self.bot_step("failed")
                return got
            return run

        with mock.patch.object(newproject, "_env_token", then_the_worker(newproject._env_token)), \
             mock.patch.object(newproject, "load", then_the_worker(newproject.load)):
            said = self.refused(sp.unclaim, "spare-1")
        self.assertNotIn(TOKEN, said)
        self.assertEqual((acted, self.meta("spare-1")), ([True], before))

    def test_only_a_claimed_spare_is_released(self):
        sp.add(TOKEN)
        before = self.meta("spare-1")
        self.assertIn("not claimed", self.refused(sp.unclaim, "spare-1"))
        self.assertEqual(self.meta("spare-1"), before)
        sp.mark_bad("spare-1", "Discord answered 401")
        before = self.meta("spare-1")
        self.assertIn("not claimed", self.refused(sp.unclaim, "spare-1"))
        self.assertEqual(self.meta("spare-1"), before)
        self.assertIn("no such spare: nope", self.refused(sp.unclaim, "nope"))
        self.assertEqual(self.refused(sp.unclaim, TOKEN), "bad spare name")

    def test_the_checks_and_the_write_run_under_the_stores_lock(self):
        self.claimed()
        held = []

        def probe(real):
            def run(*a):
                with open(self.root / ".lock", "a") as f:
                    try:
                        fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
                        held.append(False)
                    except BlockingIOError:
                        held.append(True)
                return real(*a)
            return run

        with mock.patch.object(newproject, "_env_token", probe(newproject._env_token)), \
             mock.patch.object(sp, "_save", probe(sp._save)):
            sp.unclaim("spare-1")
        self.assertEqual(held, [True, True])


class Cli(Base):
    def run_main(self, *argv, stdin=""):
        out, err = io.StringIO(), io.StringIO()
        with mock.patch.object(sys, "stdin", io.StringIO(stdin)), contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            rc = sp.main(list(argv))
        return rc, out.getvalue(), err.getvalue()

    def test_add_and_list(self):
        self.assertEqual(self.run_main("add", stdin=TOKEN + "\n"), (0, "added spare-1\n1 left\n", ""))
        sp.add(token_of(2), "two")
        sp.claim("alpha")
        sp.mark_bad("two", "Discord answered 401")
        self.assertEqual(self.run_main("list"), (0, "spare-1  claimed  alpha\ntwo  bad  Discord answered 401\n0 left\n", ""))

    def test_release(self):
        sp.add(TOKEN)
        sp.claim("alpha")
        for argv in (("release",), ("release", "spare-1", "two"), ("release", TOKEN)):
            rc, out, err = self.run_main(*argv)
            self.assertEqual((rc, out), (1, ""), len(argv))
            self.assertNotIn(TOKEN, err)
        self.assertEqual(self.meta("spare-1")["state"], "claimed")
        self.assertEqual(self.run_main("release", "spare-1"), (0, "released spare-1\n1 left\n", ""))
        self.assertEqual(self.meta("spare-1")["state"], "ok")

    def test_no_output_or_file_but_env_holds_the_token(self):
        def boom(method, path, token):
            raise ValueError(f"Invalid header value b'Bot {token}'")

        runs = [self.run_main("add", stdin=TOKEN + "\n"),
                self.run_main("add", stdin=TOKEN + "\n"),       # already a spare
                self.run_main("add", "Bad Name", stdin=TOKEN + "\n"),
                self.run_main("list")]
        with mock.patch.object(newproject, "_http", boom):
            runs.append(self.run_main("add", stdin=token_of(2) + "\n"))
        sp.mark_bad("spare-1", f"HTTP error for Bot {TOKEN}")
        runs.append(self.run_main("list"))
        self.assertEqual([r[0] for r in runs], [0, 1, 1, 0, 1, 0])
        for rc, out, err in runs:
            for t in (TOKEN, token_of(2)):
                self.assertNotIn(t, out + err)
        self.assertEqual(self.files_holding(TOKEN), ["discord/_spare/spare-1/.env"])
        self.assertEqual(self.files_holding(token_of(2)), [])

    def test_an_error_of_the_call_carries_no_token_in_its_traceback(self):
        def boom(method, path, token):
            raise ValueError(f"bad header Bot {token}")

        with mock.patch.object(newproject, "_http", boom):
            try:
                sp.add(TOKEN)
            except sp.SpareError as e:
                shown = "".join(traceback.format_exception(type(e), e, e.__traceback__))   # CI runs 3.9
                self.assertIsNone(e.__context__)
        self.assertIn("ValueError", shown)
        self.assertNotIn(TOKEN, shown)

    def test_a_real_refused_connection_shows_no_token(self):
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        with mock.patch.object(newproject, "_http", REAL_HTTP), \
             mock.patch.object(newproject, "API", f"http://127.0.0.1:{port}"), \
             mock.patch.dict(os.environ, {"no_proxy": "*"}):
            rc, out, err = self.run_main("add", stdin=TOKEN + "\n")
        self.assertEqual((rc, out), (1, ""))
        self.assertIn("Discord unreachable (URLError)", err)
        self.assertNotIn(TOKEN, err)

    def test_an_unexpected_error_prints_its_class_only(self):
        with mock.patch.object(sp, "add", side_effect=RuntimeError(f"boom {TOKEN}")):
            rc, out, err = self.run_main("add", stdin=TOKEN + "\n")
        self.assertEqual((rc, out, err), (1, "", "discord_spares: failed (RuntimeError)\n"))

    def test_the_token_is_never_taken_from_the_command_line(self):
        for argv in (("add", TOKEN), ("add", "a", TOKEN), (TOKEN,), ("list", TOKEN), ()):
            rc, out, err = self.run_main(*argv)
            self.assertEqual(rc, 1, len(argv))
            self.assertNotIn(TOKEN, out + err)
        self.assertEqual(self.d.calls, [])

    def test_no_process_is_started_with_the_token(self):
        def no(*a, **kw):
            raise AssertionError("a process was started")

        with mock.patch.object(subprocess, "Popen", no), mock.patch.object(os, "system", no), mock.patch.object(os, "posix_spawn", no):
            self.assertEqual(self.run_main("add", stdin=TOKEN + "\n")[0], 0)
            sp.claim("alpha")
            sp.token("spare-1")
            self.assertEqual(self.run_main("list")[0], 0)

    def test_the_script_runs_isolated(self):
        # python3 -I drops the script's folder from sys.path. No server id: it stops before any network call.
        (tc_env.discord_dir("agent-board") / "bridge-state.json").unlink()
        add = subprocess.run([sys.executable, "-I", SCRIPT, "add"], input=TOKEN + "\n", capture_output=True, text=True, timeout=30)
        self.assertEqual((add.returncode, add.stdout), (1, ""))
        self.assertIn("no server id", add.stderr)
        self.assertNotIn(TOKEN, add.stderr)
        lst = subprocess.run([sys.executable, "-I", SCRIPT, "list"], capture_output=True, text=True, timeout=30)
        self.assertEqual((lst.returncode, lst.stdout, lst.stderr), (0, "0 left\n", ""))


class Api(unittest.TestCase):
    """TC_DISCORD_API (a test's fake Discord) is taken only as a whole local address. No call is made here."""

    def test_a_local_address_is_taken(self):
        for v in ("http://127.0.0.1:8123", "http://127.0.0.1:8123/", "http://127.0.0.1:8123/api/v10", "http://127.0.0.1:1/a_b.c-d"):
            self.assertEqual(sp.api_base(v), v)

    def test_any_other_value_is_ignored(self):
        for v in ("", "http://127.0.0.1:x@other.example/", "http://127.0.0.1:80@other.example/", "http://other.example:80",
                  "https://127.0.0.1:8123", "http://127.0.0.1", "http://127.0.0.1:/api", "http://localhost:8123",
                  "http://127.0.0.1.other.example:80", "http://127.0.0.1:8123\n", "http://127.0.0.1:8123/a\nb",
                  "http://127.0.0.1:8123?x=1", "http://127.0.0.1:8123/#f", " http://127.0.0.1:8123",
                  "http://127.0.0.1:\u0668\u0668"):
            with self.subTest(value=v):
                self.assertEqual(sp.api_base(v), newproject.API)


REAL_HTTP = newproject._http

if __name__ == "__main__":
    unittest.main()
