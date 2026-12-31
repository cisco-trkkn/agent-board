# tier: fast
"""newproject through discord_controls: the agent-board bot's events (form, slash, token, Retry click, np_result)
dispatched by consume_events(), the same events on another project's bot, and the
leak test over every place the token could land. Fakes and helpers come from test_newproject. Spec: docs/superpowers/
specs/2026-11-23-new-project-remote-design.md §2, §3."""
import json
import os
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import discord_controls as controls  # noqa: E402
import newproject as np  # noqa: E402
import tc_env  # noqa: E402
from test_newproject import GUILD, NOW, TOKEN, Base  # noqa: E402


class Leak(Base):
    def haystacks(self):
        """The board log and every file under the temp state folder, but the new bot's own .env (the one place for its token)."""
        state = Path(os.environ["TC_STATE"])
        env = tc_env.discord_dir("np1") / ".env"
        texts = {str(p.relative_to(state)): p.read_bytes().decode("utf-8", "replace") for p in sorted(state.rglob("*")) if p.is_file() and p != env}
        texts["board log"] = self.err.getvalue()
        return texts

    def through_consume(self, ev, project="agent-board"):
        """Write ev as that project's bridge would and let discord_controls.consume_events dispatch it."""
        d = tc_env.discord_dir(project)
        e = d / "events"
        e.mkdir(parents=True, exist_ok=True)
        (e / f"{len(list(e.iterdir())):04d}.json").write_text(json.dumps(ev))
        controls.consume_events(d, project, {}, lambda argv: "", lambda *a: None)

    def audit(self, d=None):
        p = (d or self.bot) / "audit.jsonl"
        return [json.loads(x) for x in p.read_text().splitlines()] if p.exists() else []

    def token_file(self, tok=TOKEN):
        tc_env.ensure_shared_dir()
        d = np.token_dir()
        d.mkdir(exist_ok=True)
        f = d / "1700000000001-0a1b2c3d.tok"
        f.write_text(tok)
        return f

    def paste_via_consume(self, tok=TOKEN, user="U1"):
        f = self.token_file(tok)
        self.through_consume({"type": "np_token", "name": "np1", "file": f.name, "user": user, "iid": "I2", "ts": 1})
        return f

    def test_full_run_leaves_the_token_nowhere(self):
        # mutation: write the token into the state (st["token"] = tok in on_token) -> the state file check fails
        self.through_consume({"type": "modal", "form": "new-project", "fields": {"name": "np1", "source": "new", "target": ""}, "user": "U1", "channel_id": "CC", "iid": "I1", "ts": 1})
        f = self.paste_via_consume()
        self.rest.guilds = [GUILD]
        self.clock.t += np.POLL_S
        np.tick(self.bot, self.clock.t)
        self.through_consume({"type": "np_result", "action": "create_channel", "name": "np1", "req": self.last_op("create_channel")["req"], "ok": True, "channel_id": "555", "ts": 2})
        self.assertTrue(self.state()["done"])
        self.assertFalse(f.exists())
        self.assertEqual(list(np.token_dir().iterdir()), [])
        for where, text in self.haystacks().items():
            self.assertNotIn(TOKEN, text, where)

    def test_failed_token_step_leaves_the_token_nowhere_even_when_the_tool_echoes_it(self):
        # mutation: drop _scrub in _start.go -> the echoed token reaches the state file and the card
        self.through_consume({"type": "modal", "form": "new-project", "fields": {"name": "np1", "source": "new", "target": ""}, "user": "U1", "channel_id": "CC", "iid": "I1", "ts": 1})
        self.ctl.fail["discord token"] = (1, f"discord: could not write {TOKEN}")
        f = self.paste_via_consume()
        self.assertEqual(self.steps()["bot"], "waiting")
        self.assertIn("could not save the token: discord: could not write ***", self.state()["steps"]["bot"]["error"])
        self.assertFalse(f.exists())
        for where, text in self.haystacks().items():
            self.assertNotIn(TOKEN, text, where)

    def test_a_token_from_a_non_allowlisted_user_is_deleted_and_rejected(self):
        self.through_consume({"type": "modal", "form": "new-project", "fields": {"name": "np1", "source": "new", "target": ""}, "user": "U1", "channel_id": "CC", "iid": "I1", "ts": 1})
        f = self.paste_via_consume(user="EVIL")
        self.assertFalse(f.exists())
        self.assertEqual(self.ctl.argvs(("discord", "token")), [])
        self.assertEqual(self.audit()[-1]["result"], "rejected")

    def test_retry_clicks_reach_the_step_machine_through_consume(self):
        self.ctl.fail["project new"] = (1, "project: clone failed: fatal: x")
        self.through_consume({"type": "modal", "form": "new-project", "fields": {"name": "np1", "source": "clone", "target": "u"}, "user": "U1", "channel_id": "CC", "iid": "I1", "ts": 1})
        del self.ctl.fail["project new"]
        self.through_consume({"type": "click", "custom_id": "ab:np:retry:np1:disk", "user": "U1", "message_id": "m1", "channel_id": "CC", "ts": 2})
        self.assertEqual(self.steps()["disk"], "done")
        self.through_consume({"type": "click", "custom_id": "ab:np:retry:np1:disk", "user": "EVIL", "message_id": "m1", "channel_id": "CC", "ts": 3})
        self.assertEqual(self.audit()[-1]["result"], "rejected")

    def test_a_use_click_reaches_the_step_machine_through_consume(self):
        self.through_consume({"type": "modal", "form": "new-project", "fields": {"name": "np1", "source": "new", "target": ""}, "user": "U1", "channel_id": "CC", "iid": "I1", "ts": 1})
        self.paste_via_consume()
        self.rest.guilds, self.rest.visible = [GUILD], {"555"}
        self.clock.t += np.POLL_S
        np.tick(self.bot, self.clock.t)
        self.through_consume({"type": "np_result", "action": "create_channel", "name": "np1", "req": self.last_op("create_channel")["req"], "ok": False, "error": "channel exists", "channel_id": "555", "channel_type": 0, "ts": 2})
        click = {"type": "click", "custom_id": "ab:np:use:np1", "user": "EVIL", "message_id": "m1", "channel_id": "CC", "ts": 3}
        self.through_consume(click)
        self.assertEqual((self.audit()[-1]["result"], self.steps()["channel"]), ("rejected", "failed"))
        self.through_consume(dict(click, user="U1", ts=4))
        self.assertEqual((self.state()["channel_id"], self.state()["done"]), ("555", True))

    def test_a_slash_resume_and_a_repeated_np_result_through_consume(self):
        self.through_consume({"type": "modal", "form": "new-project", "fields": {"name": "np1", "source": "new", "target": ""}, "user": "U1", "channel_id": "CC", "iid": "I1", "ts": 1})
        self.through_consume({"type": "slash", "command": "new-project", "name": "np1", "user": "U1", "channel_id": "CC", "iid": "I3", "ts": 2})
        self.assertEqual(self.audit()[-1]["result"], "resumed")
        self.paste_via_consume()
        self.rest.guilds = [GUILD]
        self.clock.t += np.POLL_S
        np.tick(self.bot, self.clock.t)
        answer = {"type": "np_result", "action": "create_channel", "name": "np1", "req": self.last_op("create_channel")["req"], "ok": True, "channel_id": "555", "ts": 3}
        self.through_consume(answer)
        before = (self.state(), self.outbox())
        self.through_consume(dict(answer, channel_id="556"))
        self.assertEqual((self.state(), self.outbox()), before)
        self.assertEqual(self.audit()[-1]["result"], "stale")

    def test_a_token_for_a_setup_that_is_not_waiting_is_deleted(self):
        f = self.paste_via_consume()
        self.assertFalse(f.exists())
        self.assertEqual(self.audit()[-1]["result"], "not waiting")
        self.assertEqual(self.ctl.argvs(("discord", "token")), [])

    def test_the_same_events_on_another_bot_do_nothing(self):
        # mutation: drop the HOST_PROJECT check in any of the three dispatch branches -> the setup moves or a new one starts
        other = tc_env.discord_dir("other")
        other.mkdir(parents=True)
        for name in ("bridge.json", "access.json", "bridge-state.json"):
            (other / name).write_text((self.bot / name).read_text())
        self.ctl.fail["project new"] = (1, "project: clone failed: fatal: x")
        self.through_consume({"type": "modal", "form": "new-project", "fields": {"name": "np1", "source": "clone", "target": "u"}, "user": "U1", "channel_id": "CC", "iid": "I1", "ts": 1})
        del self.ctl.fail["project new"]
        before = (self.state(), self.outbox(), len(self.ctl.calls))
        for ev in ({"type": "modal", "form": "new-project", "fields": {"name": "np2", "source": "new", "target": ""}, "user": "U1", "channel_id": "CC", "iid": "I4", "ts": 2},
                   {"type": "slash", "command": "new-project", "name": "np1", "user": "U1", "channel_id": "CC", "iid": "I5", "ts": 3},
                   {"type": "click", "custom_id": "ab:np:retry:np1:disk", "user": "U1", "message_id": "m1", "channel_id": "CC", "ts": 4},
                   {"type": "np_result", "action": "create_channel", "name": "np1", "req": "x", "ok": True, "channel_id": "555", "ts": 5}):
            self.through_consume(ev, project="other")
            self.assertEqual(self.audit(other)[-1]["result"], "refused: other project", ev["type"])
        for user, result in (("U1", "refused: other project"), ("EVIL", "rejected")):
            f = self.token_file()
            self.through_consume({"type": "np_token", "name": "np1", "file": f.name, "user": user, "iid": "I6", "ts": 6}, project="other")
            self.assertFalse(f.exists(), user)
            self.assertEqual(self.audit(other)[-1]["result"], result)
        self.assertEqual((self.state(), self.outbox(), len(self.ctl.calls)), before)
        self.assertIsNone(np.load("np2"))
        self.assertFalse((other / "outbox").exists())


if __name__ == "__main__":
    unittest.main()
