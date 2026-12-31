"""newproject: the /new-project step machine against a fake Discord REST and a fake tmux-ctl (argv recorded).
Scratch TC_STATE and HOME; workers run inline (_spawn); the clock is a FakeClock. Spec: docs/superpowers/specs/
2026-11-23-new-project-remote-design.md §1-§3."""
import http.client
import io
import json
import os
import socket
import ssl
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import newproject as np  # noqa: E402
import tc_env  # noqa: E402

NOW = 1_800_000_000.0
TOKEN = "NEWBOT.tok3n.SECRETSECRETSECRETSECRETSECRET"
GUILD = "999"


class FakeClock:
    def __init__(self, t=NOW):
        self.t = t

    def __call__(self):
        return self.t


class FakeRest:
    """Answers by path; the token must be TOKEN or the answer is 401. calls: [(method, path)]."""
    def __init__(self):
        self.calls = []
        self.flags = 1 << 18
        self.guilds = []
        self.me = (200, {"id": "777", "username": "np1-bot"})
        self.listing = 200      # status of the new bot's channel list
        self.channels = []      # that list
        self.visible = set()    # ids GET /channels/{id} answers 200 for; the rest get self.hidden
        self.hidden = 403

    def __call__(self, method, path, token):
        self.calls.append((method, path))
        if token != TOKEN:
            return 401, None
        if path == "/users/@me":
            return self.me
        if path == "/applications/@me":
            return 200, {"id": "777", "flags": self.flags}
        if path == "/users/@me/guilds":
            return 200, [{"id": g} for g in self.guilds]
        if path == f"/guilds/{GUILD}/channels":
            return self.listing, list(self.channels) if self.listing == 200 else None
        if path.startswith("/channels/"):
            return (200, {"id": path.split("/")[2]}) if path.split("/")[2] in self.visible else (self.hidden, None)
        return 404, None


class FakeCtl:
    """Records (argv after tmux-ctl, stdin); `discord token` saves stdin to the project's .env like the real one.
    fail: {first two argv words joined: (rc, output)}."""
    def __init__(self):
        self.calls = []
        self.fail = {}

    def __call__(self, argv, stdin=None, timeout=180):
        args = [str(a) for a in argv[1:]] if str(argv[0]).endswith("tmux-ctl") else [str(a) for a in argv]
        self.calls.append((args, stdin))
        if args[:1] == ["git"]:   # the folder refusal's own git call
            import subprocess
            r = subprocess.run(args, capture_output=True, text=True)
            return r.returncode, (r.stdout + r.stderr).strip()
        key = " ".join(args[:2])
        if key in self.fail:
            return self.fail[key]
        if args[:2] == ["project", "new"]:
            if args[3] == "--dir":
                return 0, args[4]
            d = Path.home() / args[2]
            d.mkdir(parents=True, exist_ok=True)
            return 0, str(d)
        if args[:2] == ["discord", "token"]:
            dd = tc_env.discord_dir(args[3])
            dd.mkdir(parents=True, exist_ok=True)
            (dd / ".env").write_text(f"DISCORD_BOT_TOKEN={stdin.strip()}\n")
            return 0, f"discord: token saved for {args[3]}"
        return 0, "ok"

    def argvs(self, prefix=()):
        return [a for a, _ in self.calls if tuple(a[:len(prefix)]) == tuple(prefix) and a[:1] != ["git"]]


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        home = Path(self.tmp.name) / "home"
        home.mkdir()
        p = mock.patch.dict(os.environ, {"TC_STATE": str(Path(self.tmp.name) / "state"), "HOME": str(home)})
        p.start()
        self.addCleanup(p.stop)
        self.home = home
        self.bot = tc_env.discord_dir("agent-board")
        self.bot.mkdir(parents=True)
        (self.bot / "bridge.json").write_text(json.dumps({"channel": "CC"}))
        (self.bot / "access.json").write_text(json.dumps({"allowFrom": ["U1"]}))
        (self.bot / "bridge-state.json").write_text(json.dumps({"guild_id": GUILD}))
        self.rest, self.ctl, self.clock = FakeRest(), FakeCtl(), FakeClock()
        self.sessions = set()
        self.err = io.StringIO()
        for patcher in (mock.patch.object(np, "_http", self.rest), mock.patch.object(np, "_run", self.ctl),
                        mock.patch.object(np, "_spawn", lambda fn: fn()), mock.patch.object(np, "_clock", self.clock),
                        mock.patch.object(np, "_session_exists", lambda n: n in self.sessions),
                        mock.patch("sys.stderr", self.err)):
            patcher.start()
            self.addCleanup(patcher.stop)

    # ---- helpers ----
    def outbox(self):
        box = self.bot / "outbox"
        return [json.loads(f.read_text()) for f in sorted(box.glob("*.json"))] if box.exists() else []

    def ireplies(self):
        return [o["content"] for o in self.outbox() if o["op"] == "ireply"]

    def cards(self):
        return [o for o in self.outbox() if o["op"] in ("post", "edit") and str(o.get("key", "")).startswith("np:")]

    def last_card(self):
        return self.cards()[-1]

    def state(self, name="np1"):
        return np.load(name)

    def steps(self, name="np1"):
        return {s: v["state"] for s, v in self.state(name)["steps"].items()}

    def modal(self, name="np1", source="new", target="", channel="CC", user="U1"):
        return np.on_modal(self.bot, {"type": "modal", "form": "new-project", "fields": {"name": name, "source": source, "target": target},
                                      "user": user, "channel_id": channel, "iid": "I1"})

    def paste(self, name="np1", tok=TOKEN):
        tc_env.ensure_shared_dir()
        d = np.token_dir()
        d.mkdir(exist_ok=True)
        f = d / "1700000000001-0a1b2c3d.tok"
        f.write_text(tok)
        return np.on_token(self.bot, {"type": "np_token", "name": name, "file": f.name, "user": "U1", "iid": "I2"}), f

    def result(self, op, **kw):
        return np.on_result(self.bot, {"type": "np_result", "action": op["op"], "name": op["name"], "req": op["req"], **kw})

    def last_op(self, kind):
        return [o for o in self.outbox() if o["op"] == kind][-1]

    def to_joined(self):
        self.modal()
        self.paste()
        self.assertEqual(self.steps()["joined"], "waiting")

    def to_channel(self):
        self.to_joined()
        self.rest.guilds = [GUILD]
        self.clock.t += np.POLL_S
        np.tick(self.bot, self.clock.t)
        self.assertEqual(self.steps()["channel"], "running")


class FullRun(Base):
    def test_new_source_runs_every_step_in_order_to_the_hello(self):
        self.assertEqual(self.modal(), "started")
        self.assertEqual(self.ctl.argvs(("project", "new")), [["project", "new", "np1", "--init"]])
        self.assertEqual(self.steps()["disk"], "done")
        self.assertEqual(self.state()["dir"], str(self.home / "np1"))
        self.assertEqual(self.steps()["bot"], "waiting")
        card = self.last_card()
        self.assertIn("1. New Application\n   2. Bot\n   3. Turn on Message Content Intent\n   4. Reset Token", card["text"])
        self.assertIn(np.PORTAL, card["text"])
        self.assertEqual(card["rows"], [[{"label": "Paste token", "style": 1, "custom_id": "ab:np:token:np1"}]])
        self.assertEqual(self.paste()[0], "token received")
        self.assertEqual([c for c in self.ctl.calls if c[0][:2] == ["discord", "token"]], [(["discord", "token", "--project", "np1"], TOKEN + "\n")])
        self.assertEqual(self.steps()["check"], "done")
        self.assertEqual((self.state()["bot_id"], self.state()["app_id"]), ("777", "777"))
        self.assertIn(f"https://discord.com/oauth2/authorize?client_id=777&scope=bot&permissions=2252109051432000&guild_id={GUILD}&disable_guild_select=true",
                      self.last_card()["text"])
        self.assertEqual(self.steps()["joined"], "waiting")
        np.tick(self.bot, self.clock.t + 1)                 # not in the guild yet
        self.assertEqual(self.steps()["joined"], "waiting")
        self.rest.guilds = [GUILD]
        np.tick(self.bot, self.clock.t + 5)                 # under 10 s since the last poll: no poll
        self.assertEqual(self.rest.calls.count(("GET", "/users/@me/guilds")), 1)
        self.clock.t += np.POLL_S + 1
        np.tick(self.bot, self.clock.t)
        self.assertEqual(self.steps()["joined"], "done")
        cc = self.last_op("create_channel")
        self.assertEqual({k: v for k, v in cc.items() if k != "req"},
                         {"op": "create_channel", "guild": GUILD, "name": "np1", "user": "U1", "bot": "777", "allow": "2252109051432000"})
        self.assertEqual(self.result(cc, ok=True, channel_id="555"), "done")
        self.assertEqual([o for o in self.outbox() if o["op"] == "channel_overwrite"], [])
        self.assertEqual(self.ctl.argvs(("discord",))[1:], [
            ["discord", "allow", "U1", "--project", "np1"], ["discord", "policy", "allowlist", "--project", "np1"],
            ["discord", "channel", "555", "--project", "np1"], ["discord", "bridge", "start", "--project", "np1"]])
        self.assertEqual(self.ctl.argvs(("project", "start")), [["project", "start", "np1"]])
        self.assertTrue(self.state()["done"])
        self.assertTrue(all(v == "done" for v in self.steps().values()))
        self.assertIn(f"Done: https://discord.com/channels/{GUILD}/555", self.last_card()["text"])
        self.assertEqual(self.last_card()["rows"], [])

    def test_clone_and_folder_pass_their_source_to_project_new(self):
        self.modal(name="np2", source="clone", target="git@x:y/np2.git")
        self.assertEqual(self.ctl.argvs(("project", "new")), [["project", "new", "np2", "--clone", "git@x:y/np2.git"]])
        repo = self.home / "src" / "np3"
        repo.mkdir(parents=True)
        os.system(f"git init -q -b main {repo}")
        self.modal(name="np3", source="folder", target=str(repo))
        self.assertEqual(self.ctl.argvs(("project", "new"))[-1], ["project", "new", "np3", "--dir", str(repo)])

    def test_folder_start_passes_the_folder(self):
        # mutation: drop the --dir extra in _do_start -> project start gets no --dir and the session opens ~/np3
        repo = self.home / "src" / "np3"
        repo.mkdir(parents=True)
        os.system(f"git init -q -b main {repo}")
        self.modal(name="np3", source="folder", target=str(repo))
        st = self.state("np3")
        self.assertEqual(st["dir"], str(repo))
        for s in ("disk", "bot", "check", "joined", "channel", "access"):
            st["steps"][s]["state"] = "done"
        st["steps"]["start"]["state"] = "pending"
        st["channel_id"] = "555"
        np._save(st)
        np._advance(self.bot, "np3")
        self.assertEqual(self.ctl.argvs(("project", "start")), [["project", "start", "np3", "--dir", str(repo)]])


class Refusals(Base):
    def refused(self, *a, **kw):
        r = self.modal(*a, **kw)
        self.assertTrue(r.startswith("refused"), r)
        self.assertIsNone(np.load(kw.get("name", "np1")))
        self.assertEqual(self.cards(), [])
        self.assertEqual(self.ctl.argvs(("project",)), [])
        return self.ireplies()[-1]

    def test_bad_name(self):
        self.assertIn("Bad name", self.refused(name="a.b"))

    def test_existing_project_state_dir(self):
        tc_env.discord_dir("np1").mkdir(parents=True)
        self.assertIn("A project state dir for np1 already exists", self.refused())

    def test_existing_tmux_session(self):
        self.sessions.add("np1")
        self.assertEqual(self.refused(), "A tmux session np1 already exists.")

    def test_existing_home_folder_for_new_and_clone(self):
        (self.home / "np1").mkdir()
        self.assertEqual(self.refused(), "~/np1 already exists.")
        self.assertEqual(self.refused(source="clone", target="u"), "~/np1 already exists.")

    def test_folder_not_a_work_tree_or_misnamed(self):
        plain = self.home / "np1"
        plain.mkdir()
        self.assertIn("is not a git work tree", self.refused(source="folder", target=str(plain)))
        other = self.home / "other"
        other.mkdir()
        os.system(f"git init -q -b main {other}")
        self.assertIn("The folder is named other, not np1", self.refused(source="folder", target=str(other)))

    def test_outside_the_home_channel(self):
        self.assertEqual(self.refused(channel="AP"), "Use /new-project in #agent-board.")

    def test_the_agent_board_bot_not_connected(self):
        (self.bot / "bridge-state.json").unlink()
        self.assertEqual(self.refused(), "The agent-board bot has not connected yet; try again in a minute.")

    def test_token_files_are_in_the_shared_folder(self):
        self.assertEqual(np.token_dir(), tc_env.shared_dir() / "np-token")


class Failures(Base):
    def test_clone_failure_shows_gits_line_and_retry_reruns_only_disk(self):
        self.ctl.fail["project new"] = (1, "project: clone failed: fatal: repository 'u' not found")
        self.modal(source="clone", target="u")
        self.assertEqual(self.steps()["disk"], "failed")
        self.assertEqual(self.state()["steps"]["disk"]["error"], "project: clone failed: fatal: repository 'u' not found")
        self.assertIn({"label": "Retry project on disk", "style": 2, "custom_id": "ab:np:retry:np1:disk"}, self.last_card()["rows"][0])
        self.assertEqual(self.steps()["bot"], "pending")
        del self.ctl.fail["project new"]
        self.assertEqual(np.on_click(self.bot, "U1", "ab:np:retry:np1:disk"), "retrying")
        self.assertEqual(len(self.ctl.argvs(("project", "new"))), 2)
        self.assertEqual((self.steps()["disk"], self.steps()["bot"]), ("done", "waiting"))

    def test_a_done_step_reruns_nothing(self):
        self.modal()
        n = len(self.ctl.calls)
        self.assertEqual(np.on_click(self.bot, "U1", "ab:np:retry:np1:disk"), "not failed")
        self.assertEqual(len(self.ctl.calls), n)

    def test_token_rejected_asks_for_the_token_again(self):
        self.modal()
        self.paste(tok="WRONG.token.value")
        self.assertEqual(self.steps()["check"], "failed")
        self.assertEqual(self.state()["steps"]["check"]["error"], "token rejected")
        self.assertEqual(self.steps()["bot"], "waiting")
        self.assertIn({"label": "Paste token", "style": 1, "custom_id": "ab:np:token:np1"}, self.last_card()["rows"][0])
        self.paste()
        self.assertEqual((self.steps()["check"], self.steps()["joined"]), ("done", "waiting"))

    def test_intent_off_stops_before_the_invite_and_retry_checks_again(self):
        # mutation: drop the INTENT_FLAGS test -> check is done and joined waits
        self.rest.flags = 0
        self.modal()
        self.paste()
        self.assertEqual(self.state()["steps"]["check"]["error"], "turn on Message Content Intent, then Retry")
        self.assertEqual(self.steps()["joined"], "pending")
        self.assertNotIn("oauth2/authorize", self.last_card()["text"])
        self.rest.flags = 1 << 19   # the LIMITED flag counts too
        np.on_click(self.bot, "U1", "ab:np:retry:np1:check")
        self.assertEqual(self.steps()["joined"], "waiting")

    def test_invite_not_accepted_after_30_minutes_and_retry_polls_again(self):
        self.to_joined()
        self.clock.t += np.JOIN_TIMEOUT_S
        np.tick(self.bot, self.clock.t)
        self.assertEqual(self.state()["steps"]["joined"]["error"], "invite not accepted")
        np.on_click(self.bot, "U1", "ab:np:retry:np1:joined")
        self.assertEqual(self.steps()["joined"], "waiting")
        self.assertEqual(self.state()["join"]["since"], self.clock.t)

    def test_missing_manage_channels_then_retry_sends_a_new_create(self):
        self.to_channel()
        first = self.last_op("create_channel")
        self.assertEqual(self.result(first, ok=False, error="missing permissions"), "failed")
        self.assertEqual(self.state()["steps"]["channel"]["error"], "the agent-board bot needs Manage Channels")
        np.on_click(self.bot, "U1", "ab:np:retry:np1:channel")
        second = self.last_op("create_channel")
        self.assertNotEqual(first["req"], second["req"])
        # mutation: drop the req match in on_result -> the late answer to the first op creates the channel
        self.assertEqual(self.result(first, ok=True, channel_id="1"), "stale")
        self.assertIsNone(self.state()["channel_id"])
        self.result(second, ok=True, channel_id="555")
        self.assertEqual(self.state()["channel_id"], "555")
        self.assertIn("agent-board bot needs Manage Channels", "\n".join(c["text"] for c in self.cards()))

    def test_a_repeated_answer_after_done_changes_nothing(self):
        self.to_channel()
        cc = self.last_op("create_channel")
        self.result(cc, ok=True, channel_id="555")
        n = len(self.ctl.calls)
        self.assertEqual(self.result(cc, ok=True, channel_id="555"), "stale")
        self.assertEqual(len(self.ctl.calls), n)

    def test_bridge_that_does_not_start_keeps_the_earlier_steps(self):
        # mutation: make on_click reset every step to pending -> the access step reruns and n_access grows
        self.ctl.fail["discord bridge"] = (1, "bridge: node_modules missing (tmux-ctl discord bridge install)")
        self.to_channel()
        self.result(self.last_op("create_channel"), ok=True, channel_id="555")
        self.assertEqual(self.state()["steps"]["start"]["error"], "bridge: bridge: node_modules missing (tmux-ctl discord bridge install)")
        self.assertTrue(all(self.steps()[s] == "done" for s in np.STEPS[:-1]))
        self.assertEqual(self.ctl.argvs(("project", "start")), [])
        del self.ctl.fail["discord bridge"]
        n_access = len(self.ctl.argvs(("discord", "allow")))
        np.on_click(self.bot, "U1", "ab:np:retry:np1:start")
        self.assertEqual(len(self.ctl.argvs(("discord", "allow"))), n_access)
        self.assertEqual(self.ctl.argvs(("project", "start")), [["project", "start", "np1"]])
        self.assertTrue(self.state()["done"])


class ExistingChannel(Base):
    def ops(self, kind):
        return [o for o in self.outbox() if o["op"] == kind]

    def exists(self, kind=0):
        """The bridge found #np1: the step failed and nothing was taken."""
        self.to_channel()
        self.assertEqual(self.result(self.last_op("create_channel"), ok=False, error="channel exists", channel_id="555", channel_type=kind), "failed")

    def buttons(self):
        return [(b["label"], b["custom_id"]) for r in self.last_card()["rows"] for b in r]

    def error(self):
        return self.state()["steps"]["channel"]["error"]

    def use(self):
        return np.on_click(self.bot, "U1", "ab:np:use:np1")

    def assertDone(self):
        self.assertEqual((self.steps()["channel"], self.state()["channel_id"]), ("done", "555"))
        self.assertTrue(self.state()["done"])

    def test_existing_channel_waits_for_the_button(self):
        # mutation: take the existing id at once -> the step is done without a click
        self.exists()
        self.assertEqual((self.steps()["channel"], self.error(), self.state()["channel_id"]), ("failed", "channel exists", None))
        self.assertEqual(self.buttons(), [("Retry channel", "ab:np:retry:np1:channel"), ("Use #np1", "ab:np:use:np1")])
        self.assertEqual(self.ops("channel_overwrite"), [])
        self.assertEqual(self.ctl.argvs(("discord", "channel")), [])

    def test_retry_alone_checks_again_and_never_takes_the_channel(self):
        self.exists()
        self.rest.visible = {"555"}
        self.assertEqual(np.on_click(self.bot, "U1", "ab:np:retry:np1:channel"), "retrying")
        self.assertEqual((len(self.ops("create_channel")), self.steps()["channel"]), (2, "running"))
        self.result(self.last_op("create_channel"), ok=False, error="channel exists", channel_id="555", channel_type=0)
        self.assertEqual((self.steps()["channel"], self.state()["channel_id"]), ("failed", None))

    def test_a_channel_in_the_new_bots_list_sends_no_create(self):
        self.rest.channels = [{"id": "9", "type": 4, "name": "np1"}, {"id": "1", "type": 2, "name": "np1"}, {"id": "555", "type": 0, "name": "NP1"}]
        self.to_joined()
        self.rest.guilds = [GUILD]
        self.clock.t += np.POLL_S
        np.tick(self.bot, self.clock.t)
        self.assertEqual((self.steps()["channel"], self.error()), ("failed", "channel exists"))
        self.assertEqual(self.ops("create_channel"), [])
        self.assertIn(("Use #np1", "ab:np:use:np1"), self.buttons())
        self.assertEqual(self.state()["found"], "555")   # the text channel, not the voice one before it

    def test_the_card_that_offers_use_says_the_permissions_stay(self):
        line = "Use #np1 keeps the channel's present permissions: a public one stays public."
        self.exists()
        self.assertIn(line, self.last_card()["text"].split("\n"))
        self.use()
        self.assertNotIn(line, self.last_card()["text"])

    def test_a_category_of_that_name_does_not_count(self):
        self.rest.channels = [{"id": "9", "type": 4, "name": "np1"}]
        self.to_channel()
        self.assertEqual(len(self.ops("create_channel")), 1)

    def test_use_refuses_a_channel_that_cannot_hold_messages(self):
        for kind in (2, 13, 15, 16):
            with self.subTest(kind=kind):
                self.setUp()
                self.exists(kind)
                calls = len(self.rest.calls)
                self.assertEqual(self.use(), "refused: not a text channel")
                want = "#np1 is not a text channel, so it cannot hold the project's messages: rename or delete it in Discord, then press Retry"
                self.assertEqual(self.error(), want)
                self.assertIn(want, self.last_card()["text"])
                self.assertEqual((len(self.rest.calls), self.ops("channel_overwrite"), self.state()["channel_id"]), (calls, [], None))
                self.assertNotIn("use", self.state())
                self.assertEqual([b[0] for b in self.buttons()], ["Retry channel"])
                np.on_click(self.bot, "U1", "ab:np:retry:np1:channel")
                self.assertEqual(len(self.ops("create_channel")), 2)

    def test_an_announcement_channel_can_be_used(self):
        self.rest.channels = [{"id": "555", "type": 5, "name": "np1"}]
        self.rest.visible = {"555"}
        self.to_joined()
        self.rest.guilds = [GUILD]
        self.clock.t += np.POLL_S
        np.tick(self.bot, self.clock.t)
        self.assertEqual(self.use(), "using")
        self.assertDone()

    def test_an_unreadable_channel_list_fails_the_step_without_a_create(self):
        self.rest.listing = 403
        self.to_joined()
        self.rest.guilds = [GUILD]
        self.clock.t += np.POLL_S
        np.tick(self.bot, self.clock.t)
        self.assertEqual((self.steps()["channel"], self.error()), ("failed", "could not list channels with the new bot (Discord answered 403)"))
        self.assertEqual(self.ops("create_channel"), [])

    def test_use_when_the_new_bot_sees_the_channel_touches_no_permission(self):
        self.exists()
        self.rest.visible = {"555"}
        self.assertEqual(self.use(), "using")
        self.assertDone()
        self.assertEqual(self.ops("channel_overwrite"), [])
        self.assertIn(("GET", "/channels/555"), self.rest.calls)

    def test_use_when_the_bot_does_not_see_it_tries_one_overwrite(self):
        self.exists()
        self.use()
        ow = self.ops("channel_overwrite")
        self.assertEqual([(o["channel"], o["user"], o["allow"]) for o in ow], [("555", "777", "2252109051432000")])
        self.assertEqual(self.result(ow[0], ok=True), "done")
        self.assertDone()

    def test_a_refused_overwrite_asks_for_access_and_retry_repeats_the_check(self):
        self.exists()
        self.use()
        self.assertEqual(self.result(self.last_op("channel_overwrite"), ok=False, error="missing permissions"), "failed")
        want = "give np1-bot access to #np1 in Discord, then press Retry"
        self.assertEqual(self.error(), want)
        self.assertIn(want, self.last_card()["text"])
        self.assertIn(("Retry channel", "ab:np:retry:np1:channel"), self.buttons())
        np.on_click(self.bot, "U1", "ab:np:retry:np1:channel")
        self.assertEqual(len(self.ops("channel_overwrite")), 2)
        self.result(self.last_op("channel_overwrite"), ok=False, error="missing permissions")
        self.rest.visible = {"555"}
        np.on_click(self.bot, "U1", "ab:np:retry:np1:channel")
        self.assertDone()
        self.assertEqual((len(self.ops("create_channel")), len(self.ops("channel_overwrite"))), (1, 2))

    def test_use_on_a_deleted_channel_drops_it_and_retry_creates(self):
        self.exists()
        self.rest.hidden = 404
        self.use()
        self.assertEqual(self.error(), "#np1 is gone; Retry")
        self.assertEqual(self.ops("channel_overwrite"), [])
        self.assertEqual([b[0] for b in self.buttons()], ["Retry channel"])
        np.on_click(self.bot, "U1", "ab:np:retry:np1:channel")
        self.assertEqual(len(self.ops("create_channel")), 2)

    def test_use_when_the_step_is_not_failed_does_nothing(self):
        self.to_channel()
        self.assertEqual(self.use(), "not failed")
        self.result(self.last_op("create_channel"), ok=False, error="missing permissions")
        n, calls = len(self.outbox()), len(self.rest.calls)
        self.assertEqual(self.use(), "ignored")           # failed, but no channel was found
        self.assertEqual((len(self.outbox()), len(self.rest.calls)), (n, calls))
        self.assertEqual(np.on_click(self.bot, "U1", "ab:np:use:ghost"), "unknown")

    def test_a_second_use_click_and_a_late_answer_change_nothing(self):
        self.to_channel()
        first = self.last_op("create_channel")
        self.result(first, ok=False, error="channel exists", channel_id="555", channel_type=0)
        self.use()
        self.assertEqual(self.use(), "not failed")
        self.assertEqual(self.result(first, ok=True, channel_id="1"), "stale")
        self.assertEqual((len(self.ops("channel_overwrite")), self.state()["channel_id"]), (1, None))


class Resume(Base):
    def test_slash_resumes_an_unfinished_setup_on_a_new_card(self):
        self.modal()
        self.assertEqual(np.on_slash(self.bot, {"name": "np1", "channel_id": "CC", "iid": "I3"}), "resumed")
        old, new = self.cards()[-2:]
        self.assertEqual((old["op"], old["key"], old["rows"]), ("edit", "np:np1:1", []))
        self.assertIn("(moved to a new card below)", old["text"])
        self.assertEqual((new["op"], new["key"]), ("post", "np:np1:2"))
        self.assertEqual(new["rows"], [[{"label": "Paste token", "style": 1, "custom_id": "ab:np:token:np1"}]])
        self.paste()
        self.assertEqual(self.last_card()["key"], "np:np1:2")

    def test_the_form_with_an_unfinished_name_resumes_instead_of_refusing(self):
        self.modal()
        self.assertEqual(self.modal(), "resumed")
        self.assertEqual(len(self.ctl.argvs(("project", "new"))), 1)

    def test_unknown_and_finished_setups(self):
        self.assertEqual(np.on_slash(self.bot, {"name": "zz", "channel_id": "CC", "iid": "I3"}), "no setup")
        self.modal()
        st = self.state()
        st["done"] = True
        np._save(st)
        self.assertEqual(np.on_slash(self.bot, {"name": "np1", "channel_id": "CC", "iid": "I3"}), "already set up")


    def test_a_setup_interrupted_between_two_steps_goes_on(self):
        real = np._advance

        def dies_after_disk(d, name):
            if np.load(name)["steps"]["disk"]["state"] != "done":
                real(d, name)

        with mock.patch.object(np, "_advance", dies_after_disk):
            self.modal()
        self.assertEqual((self.steps()["disk"], self.steps()["bot"]), ("done", "pending"))
        self.assertEqual(np.on_slash(self.bot, {"name": "np1", "channel_id": "CC", "iid": "I3"}), "resumed")
        self.assertEqual(self.steps()["bot"], "waiting")
        self.paste()
        self.rest.guilds = [GUILD]
        self.clock.t += np.POLL_S
        np.tick(self.bot, self.clock.t)
        self.assertEqual(self.result(self.last_op("create_channel"), ok=True, channel_id="555"), "done")
        self.assertTrue(self.state()["done"])
        self.assertEqual(len(self.ctl.argvs(("project", "new"))), 1)

    def test_a_resume_while_a_step_runs_starts_nothing(self):
        started = []
        with mock.patch.object(np, "_spawn", started.append):
            self.modal()
            run = self.state()["steps"]["disk"]["run"]
            self.assertEqual(self.modal(), "resumed")
            self.assertEqual(np.on_slash(self.bot, {"name": "np1", "channel_id": "CC", "iid": "I3"}), "resumed")
        self.assertEqual(len(started), 1)
        self.assertEqual((self.steps()["disk"], self.state()["steps"]["disk"]["run"]), ("running", run))

    def test_a_resume_does_not_rerun_a_failed_step(self):
        self.ctl.fail["project new"] = (1, "project: clone failed: x")
        self.modal(source="clone", target="bad")
        self.assertEqual(np.on_slash(self.bot, {"name": "np1", "channel_id": "CC", "iid": "I3"}), "resumed")
        self.assertEqual((self.steps()["disk"], len(self.ctl.argvs(("project", "new")))), ("failed", 1))


class Races(Base):
    """A second caller (a resume in the board's thread, a finished worker) arrives after a step was seen as startable and
    before it is taken."""
    def during(self, attr, other, when=lambda *a: True):
        """Patch np.<attr> so that `other` runs once, just before the first matching call goes through."""
        real, ran = getattr(np, attr), []

        def hooked(*a, **kw):
            if not ran and when(*a):
                ran.append(1)
                other()
            return real(*a, **kw)

        p = mock.patch.object(np, attr, hooked)
        p.start()
        self.addCleanup(p.stop)
        return ran

    def resume(self):
        np.on_slash(self.bot, {"name": "np1", "channel_id": "CC", "iid": "I3"})

    def test_a_resume_between_a_workers_next_step_check_and_its_start_starts_it_once(self):
        ran = self.during("_start", self.resume, lambda d, name, s, *a: s == "check")
        self.modal()
        self.paste()
        self.assertEqual((ran, self.rest.calls.count(("GET", "/applications/@me"))), ([1], 1))
        self.assertEqual(self.steps()["check"], "done")

    def test_a_resume_at_the_channel_step_writes_one_create_event(self):
        ran = self.during("_channel_op", self.resume)
        self.to_channel()
        self.assertEqual(ran, [1])
        creates = [o for o in self.outbox() if o["op"] == "create_channel"]
        self.assertEqual(len(creates), 1)
        self.assertEqual(self.result(creates[0], ok=True, channel_id="555"), "done")

    def test_two_retries_of_a_failed_step_start_it_once(self):
        self.ctl.fail["project new"] = (1, "project: disk full")
        self.modal()
        del self.ctl.fail["project new"]
        started, answers = [], []
        click = lambda: answers.append(np.on_click(self.bot, "U1", "ab:np:retry:np1:disk"))
        with mock.patch.object(np, "_spawn", started.append):
            ran = self.during("_locked", click)   # the first lock the first click takes
            click()
        self.assertEqual((ran, sorted(answers), len(started)), ([1], ["not failed", "retrying"], 1))

    def test_a_late_bot_step_does_not_end_a_running_one(self):
        started, spares = [], np._spares()

        def claim(project):
            if not started:
                with mock.patch.object(np, "_spares", lambda: mock.Mock(claim=lambda p: {"name": "spare-1"}, left=spares.left)):
                    self.resume()
                raise OSError("unreadable")
            return None

        with mock.patch.object(np, "_spawn", lambda fn: started.append(fn) if np.load("np1")["steps"]["bot"]["state"] == "running" else fn()), \
                mock.patch.object(np, "_spares", lambda: mock.Mock(claim=claim, left=spares.left)):
            self.modal()
        self.assertEqual((len(started), self.steps()["bot"]), (1, "running"))


class Corrections(Base):
    def test_the_form_with_a_failed_clone_takes_the_new_url(self):
        self.ctl.fail["project new"] = (1, "project: clone failed: fatal: repository 'bad' not found")
        self.modal(source="clone", target="bad")
        self.assertEqual(self.steps()["disk"], "failed")
        del self.ctl.fail["project new"]
        self.assertEqual(self.modal(source="clone", target="good"), "resumed")
        self.assertEqual(self.ctl.argvs(("project", "new"))[-1], ["project", "new", "np1", "--clone", "good"])
        self.assertEqual((self.state()["target"], self.steps()["disk"], self.steps()["bot"]), ("good", "done", "waiting"))

    def test_the_form_can_switch_the_source(self):
        self.ctl.fail["project new"] = (1, "project: clone failed: x")
        self.modal(source="clone", target="bad")
        del self.ctl.fail["project new"]
        self.modal(source="new")
        self.assertEqual(self.ctl.argvs(("project", "new"))[-1], ["project", "new", "np1", "--init"])
        self.assertEqual((self.state()["source"], self.state()["target"]), ("new", ""))

    def test_a_done_disk_step_keeps_its_source(self):
        self.modal(source="clone", target="u")
        self.modal(source="clone", target="other")
        self.assertEqual(self.state()["target"], "u")
        self.assertEqual(len(self.ctl.argvs(("project", "new"))), 1)

    def test_a_running_disk_step_is_not_replaced(self):
        with mock.patch.object(np, "_spawn", lambda fn: None):
            self.modal(source="clone", target="bad")
        self.assertEqual(self.modal(source="clone", target="good")[:8], "refused:")
        self.assertEqual(self.state()["target"], "bad")

    def test_a_clone_without_a_url_is_refused(self):
        self.ctl.fail["project new"] = (1, "project: clone failed: x")
        self.modal(source="clone", target="bad")
        self.assertEqual(self.modal(source="clone", target="")[:8], "refused:")
        self.assertEqual(self.state()["target"], "bad")


class DiskTimeout(Base):
    def test_disk_step_gets_the_clone_sized_timeout_and_other_steps_the_default(self):
        seen = []
        orig = self.ctl.__call__
        def spy(argv, stdin=None, timeout=180):
            seen.append((str(argv[1:3]) if len(argv) > 2 else "", timeout))
            return orig(argv, stdin=stdin, timeout=timeout)
        with mock.patch.object(np, "_run", spy):
            self.modal(source="clone", target="u")
        self.assertIn(("['project', 'new']", np.DISK_TIMEOUT_S), seen)
        self.assertGreater(np.DISK_TIMEOUT_S, 180)

    def test_a_disk_run_is_not_stale_before_its_own_timeout(self):
        with mock.patch.object(np, "_spawn", lambda fn: None):
            self.modal(source="clone", target="u")
        np.tick(self.bot, NOW + np.STALE_RUN_S + 1)
        self.assertEqual(self.steps()["disk"], "running")
        np.tick(self.bot, NOW + np.DISK_TIMEOUT_S + np.STALE_RUN_S + 1)
        self.assertEqual(self.steps()["disk"], "failed")


class LocalServer:
    """A server on 127.0.0.1 that answers every GET and PATCH with `status`. seen: [(method, path, Authorization)]."""
    def __init__(self, case, status=200, body=b"", location=None):
        self.status, self.body, self.location, self.seen = status, body, location, []
        server = self

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                self.rfile.read(int(self.headers.get("Content-Length") or 0))
                server.seen.append((self.command, self.path, self.headers.get("Authorization")))
                self.send_response(server.status)
                if server.location:
                    self.send_header("Location", server.location)
                self.send_header("Content-Length", str(len(server.body)))
                self.end_headers()
                self.wfile.write(server.body)

            do_PATCH = do_GET

            def log_message(self, *a):
                pass

        httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.port = httpd.server_address[1]
        thread = threading.Thread(target=httpd.serve_forever, args=(0.05,), daemon=True)
        thread.start()
        case.addCleanup(httpd.server_close)
        case.addCleanup(httpd.shutdown)


class Http(unittest.TestCase):
    """The real _http against local servers, with a made-up token."""
    def setUp(self):
        p = mock.patch.dict(os.environ, {"no_proxy": "*"})
        p.start()
        self.addCleanup(p.stop)

    def api(self, base):
        p = mock.patch.object(np, "API", base)
        p.start()
        self.addCleanup(p.stop)

    def test_a_redirect_is_returned_as_its_status_and_the_other_host_gets_nothing(self):
        # mutation: go back to urlopen -> the GET cases reach the second server with the token
        other = LocalServer(self)
        first = LocalServer(self, location=f"http://localhost:{other.port}/elsewhere")
        self.api(f"http://127.0.0.1:{first.port}")
        for status in (301, 302, 303, 307, 308):
            for method, body in (("GET", None), ("PATCH", {"name": "x"})):
                with self.subTest(status=status, method=method):
                    first.status = status
                    del first.seen[:], other.seen[:]
                    result = np._http(method, "/channels/1", TOKEN, body=body)
                    self.assertEqual(other.seen, [])
                    self.assertEqual(result, (status, None))
                    self.assertEqual(first.seen, [(method, "/channels/1", f"Bot {TOKEN}")])

    def test_a_200_returns_the_parsed_body(self):
        server = LocalServer(self, body=b'{"id": "1"}')
        self.api(f"http://127.0.0.1:{server.port}")
        self.assertEqual(np._http("GET", "/users/@me", TOKEN), (200, {"id": "1"}))
        self.assertEqual(np._http("PATCH", "/channels/1", TOKEN, body={"name": "x"}), (200, {"id": "1"}))

    def test_an_empty_200_returns_none(self):
        server = LocalServer(self)
        self.api(f"http://127.0.0.1:{server.port}")
        self.assertEqual(np._http("GET", "/users/@me", TOKEN), (200, None))

    def test_a_4xx_returns_its_status(self):
        server = LocalServer(self, status=403, body=b'{"message": "no"}')
        self.api(f"http://127.0.0.1:{server.port}")
        self.assertEqual(np._http("GET", "/channels/1", TOKEN), (403, None))

    def test_a_network_failure_raises_oserror(self):
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        self.api(f"http://127.0.0.1:{port}")
        with self.assertRaises(OSError):
            np._http("GET", "/users/@me", TOKEN)

    def test_https_uses_the_verifying_context_of_ssl_context(self):
        # mutation: drop HTTPSHandler(context=_ssl_context()) -> the connection gets another context
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        self.api(f"https://127.0.0.1:{port}")
        used, real = [], http.client.HTTPSConnection.__init__

        def spy(conn, *a, **kw):
            used.append(kw.get("context"))
            real(conn, *a, **kw)

        with mock.patch.object(http.client.HTTPSConnection, "__init__", spy), self.assertRaises(OSError):
            np._http("GET", "/users/@me", TOKEN)
        self.assertEqual(len(used), 1)
        self.assertIs(used[0], np._ssl_context())
        self.assertEqual(used[0].verify_mode, ssl.CERT_REQUIRED)
        self.assertTrue(used[0].check_hostname)


class RunKillsTheGroup(unittest.TestCase):
    def test_timeout_kills_the_child_of_the_shell(self):
        import time
        with tempfile.TemporaryDirectory() as t:
            marker = Path(t) / "late"
            rc, out = np._run(["/bin/sh", "-c", f"(sleep 2; touch {marker}) & wait"], timeout=0.3)
            self.assertEqual((rc, out), (124, "timed out after 0.3s"))
            time.sleep(2.5)
            self.assertFalse(marker.exists())


class Robustness(Base):
    def test_stale_worker_result_is_dropped(self):
        # mutation: drop the run-id guard in _start.go -> the late result marks disk done
        held = []
        with mock.patch.object(np, "_spawn", held.append):
            self.modal()
        st = self.state()
        st["steps"]["disk"]["run"] = "other"
        np._save(st)
        held[0]()
        self.assertEqual(self.steps()["disk"], "running")
        self.assertIn("np1 disk: stale result dropped", self.err.getvalue())

    def test_a_running_step_with_no_answer_fails_after_15_minutes(self):
        with mock.patch.object(np, "_spawn", lambda fn: None):
            self.modal()
        np.tick(self.bot, NOW + np.DISK_TIMEOUT_S + np.STALE_RUN_S + 1)
        self.assertEqual(self.state()["steps"]["disk"]["error"], "interrupted; Retry")

    def test_token_for_a_setup_not_waiting_is_deleted_unread(self):
        r, f = self.paste(name="ghost")
        self.assertEqual(r, "not waiting")
        self.assertFalse(f.exists())
        self.assertEqual(self.ctl.argvs(("discord", "token")), [])

    def test_a_token_for_a_step_that_is_not_waiting_is_not_read(self):
        # mutation: read the file before the waiting check -> read_text sees the .tok
        read, orig = [], Path.read_text
        def spy(p, *a, **kw):
            read.append(p.name)
            return orig(p, *a, **kw)
        with mock.patch.object(Path, "read_text", spy):
            r, f = self.paste(name="ghost")
        self.assertEqual((r, f.exists()), ("not waiting", False))
        self.assertNotIn(f.name, read)

    def test_a_file_name_outside_the_token_dir_is_never_read(self):
        secret = self.home / "secret.txt"
        secret.write_text("x")
        self.modal()
        r = np.on_token(self.bot, {"type": "np_token", "name": "np1", "file": "../../home/secret.txt", "user": "U1", "iid": "I2"})
        self.assertEqual(r, "bad token")
        self.assertTrue(secret.exists())

    def test_orphan_token_files_are_swept_after_10_minutes(self):
        tc_env.ensure_shared_dir()
        d = np.token_dir()
        d.mkdir()
        f = d / "1-00000000.tok"
        f.write_text(TOKEN)
        os.utime(f, (NOW - np.TOKEN_FILE_TTL_S - 1, NOW - np.TOKEN_FILE_TTL_S - 1))
        np.tick(self.bot, NOW)
        self.assertFalse(f.exists())


if __name__ == "__main__":
    unittest.main()
