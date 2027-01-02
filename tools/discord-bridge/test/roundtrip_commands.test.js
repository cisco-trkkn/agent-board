'use strict';
// The whole route of a slash command: typed in alpha's channel, received by the agent-board bridge, its event taken from
// alpha's folder by the real board code (python3), the answer written to the agent-board outbox and put on the kept interaction.
// tmux, tmux-ctl and gcloud are fakes in the driver; Discord is the fake client; TC_STATE and HOME are scratch.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createBridge } = require('../bridge');
const { FakeClient, fakeCommand, fakeModal, fakeInteraction } = require('./fake-client');

const BOARD = path.join(__dirname, '..', '..', '..', 'board');
// argv: board dir, step, clock in s. Prints {ran: the tmux-ctl argvs, lines: the lines for the lead}.
const DRIVER = `
import json, sys
sys.path.insert(0, sys.argv[1])
import discord_commands as cmds, discord_controls as dc, discord_views, tc_env
step, now = sys.argv[2], float(sys.argv[3])
ran, lines = [], []
class Gauth:
    GauthError = type("GauthError", (Exception,), {})
    load_config = staticmethod(lambda p: {})
    status = staticmethod(lambda p: "idle")
    start = close = staticmethod(lambda p: None)
    read_url = staticmethod(lambda p, timeout=0: "https://accounts.example/sign-in")
    send_code = staticmethod(lambda p, code: None)
    result = staticmethod(lambda p: ("ok", ""))
    token_check = staticmethod(lambda cfg: "token ok")
def tmux(*a, check=False):   # alpha's session is open and has no lead pane
    return {"list-sessions": "alpha~|~~|~\\n", "list-windows": "shell~|~@1~|~%1\\n"}.get(a[0], "")
def run(argv):
    ran.append([str(x) for x in argv[1:]])
    return "started alpha: pane %9"
def add(project, line):
    if step == "broken":
        raise OSError("disk gone")
    lines.append([project, line])
cmds.gauth, cmds._tmux, cmds._clock, cmds._sleep = Gauth, tmux, lambda: now, lambda s: None
if step == "sweep":
    cmds.gauth_sweep(now)
elif step == "views":   # no session at all
    discord_views.write([], {}, now, closed=discord_views.closed_projects([]))
else:
    dc.consume_events(tc_env.discord_dir("alpha"), "alpha", {}, run, add, spawn=lambda fn: fn())
print(json.dumps({"ran": ran, "lines": lines}))
`;

function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dbrc-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dirOf = (p) => path.join(root, 'discord', p);
  for (const [project, channel] of [['agent-board', 'H1'], ['alpha', 'C1']]) {
    fs.mkdirSync(path.join(dirOf(project), 'outbox'), { recursive: true });
    fs.writeFileSync(path.join(dirOf(project), 'bridge.json'), JSON.stringify({ channel, user: 'U1' }));
    fs.writeFileSync(path.join(dirOf(project), 'access.json'), JSON.stringify({ allowFrom: ['U1'] }));
    fs.writeFileSync(path.join(dirOf(project), '.env'), 'DISCORD_BOT_TOKEN=TOK.abc.SECRETSECRETSECRET\n');
  }
  fs.mkdirSync(path.join(root, 'home'));
  const clock = { ms: 1800000000000 };
  const views = (v) => { fs.mkdirSync(path.join(root, 'discord', '_shared'), { recursive: true }); fs.writeFileSync(path.join(root, 'discord', '_shared', 'views.json'), JSON.stringify(v)); };
  const client = new FakeClient({ guildId: 'G1' });
  const bridge = createBridge({ dir: dirOf('agent-board'), client, now: () => clock.ms, sleep: async () => {} });
  const board = (step) => JSON.parse(execFileSync('python3', ['-I', '-B', '-c', DRIVER, BOARD, step, String(clock.ms / 1000)], {
    env: { PATH: process.env.PATH, HOME: path.join(root, 'home'), TC_STATE: root, TC_IDEAS_DIR: path.join(root, 'ideas'), TC_ENGINE_DIR: path.join(root, 'engine') },
    encoding: 'utf8', timeout: 10000, stdio: 'pipe',
  }));
  const ops = (p) => fs.readdirSync(path.join(dirOf(p), 'outbox')).filter((n) => n.endsWith('.json')).sort().map((n) => JSON.parse(fs.readFileSync(path.join(dirOf(p), 'outbox', n), 'utf8')));
  const audit = (p) => { try { return fs.readFileSync(path.join(dirOf(p), 'audit.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).map((r) => [r.target, r.result]); } catch { return []; } };
  const run = async (i) => { await bridge.onInteraction(i); return i; };
  return { dirOf, clock, views, client, bridge, board, ops, audit, run };
}
const sends = (s) => s.client.callsOf('send').map((c) => [c.target, c.payload.content]);

test('/lead restart in alpha\'s channel, no lead pane: a start is offered, run once and answered on the click', async (t) => {
  const s = setup(t);
  s.views({ projects: ['alpha'], approvals: { alpha: { desk: true, read: true, items: [] } }, leads: {} });
  const ask = await s.run(fakeCommand({ name: 'lead', options: { action: 'restart' }, channelId: 'C1' }));
  const confirm = ask.replies[0].components[0].components[0].custom_id;
  const click = await s.run(fakeInteraction({ customId: confirm, channelId: 'C1', user: 'U1', ephemeral: true, id: 'iid-1' }));
  await s.run(fakeInteraction({ customId: confirm, channelId: 'C1', user: 'U1', ephemeral: true, id: 'iid-2' }));
  assert.deepStrictEqual(s.board('consume').ran, [['engine', 'pane', 'start', '--role', 'lead', '--session', 'alpha', '--project', 'alpha']]);
  assert.deepStrictEqual([s.ops('alpha'), s.ops('agent-board').map((o) => [o.op, o.iid])], [[], [['ireply', 'iid-1']]]);
  await s.bridge.tick();
  assert.deepStrictEqual(click.edits.map((e) => e.content), ['ℹ️ started alpha: pane %9']);
  assert.deepStrictEqual([sends(s), s.audit('alpha'), s.audit('agent-board')], [[], [['alpha:lead:restart', 'restarted']], []]);
});

test('/gauth in alpha\'s channel: the URL and the result reach the same interaction, privately', async (t) => {
  const s = setup(t);
  const ask = await s.run(fakeCommand({ name: 'gauth', channelId: 'C1', id: 'iid-g' }));
  s.board('consume');
  await s.bridge.tick();
  assert.match(ask.edits[0].content, /https:\/\/accounts\.example\/sign-in/);
  const button = ask.edits[0].components[0].components[0].custom_id;
  const form = await s.run(fakeInteraction({ customId: button, channelId: 'C1', user: 'U1', ephemeral: true }));
  await s.run(fakeModal({ customId: form.modals[0].custom_id, channelId: 'C1', fields: { code: 'abc' } }));
  s.board('consume');
  await s.bridge.tick();
  assert.match(ask.edits[1].content, /authenticated: token ok/);
  assert.deepStrictEqual([sends(s), s.ops('alpha')], [[], []]);
  assert.deepStrictEqual(s.audit('alpha').map(([, r]) => r), ['url sent', 'authenticated']);
});

test('/gauth answers: the sweep\'s reaches the interaction; one after 14 minutes is dropped, never posted', async (t) => {
  const s = setup(t);
  const ask = await s.run(fakeCommand({ name: 'gauth', channelId: 'C1', id: 'iid-g' }));
  s.board('consume');
  await s.bridge.tick();
  s.clock.ms += 601 * 1000;
  s.board('sweep');
  await s.bridge.tick();
  assert.match(ask.edits[1].content, /gauth for alpha timed out/);
  const late = await s.run(fakeCommand({ name: 'gauth', channelId: 'C1', id: 'iid-h' }));
  s.board('consume'); // the URL is in the outbox; the bridge gets to it too late
  s.clock.ms += 841 * 1000;
  await s.bridge.tick();
  assert.deepStrictEqual([late.edits, sends(s), s.ops('agent-board')], [[], [], []]);
});

test('/ideas that the board cannot pass on: one line for alpha\'s own channel, one audit row', async (t) => {
  const s = setup(t);
  fs.writeFileSync(path.join(s.dirOf('alpha'), 'lead-state.json'), JSON.stringify({ state: 'ready', at: new Date(s.clock.ms).toISOString() }));
  const ask = await s.run(fakeCommand({ name: 'ideas', channelId: 'C1' }));
  assert.strictEqual(ask.replies[0].content, 'asked the alpha lead, about 1 min');
  s.board('broken');
  assert.deepStrictEqual(s.ops('alpha').map((o) => [o.op, o.text]),
    [['post', 'ℹ️ /ideas was not sent: the board could not pass it to the lead; run it again, or ask the lead in this channel']]);
  assert.deepStrictEqual([s.ops('agent-board'), s.audit('alpha')], [[], [['ideas:alpha', 'failed']]]);
});

test('with alpha\'s session closed, /status, /approvals and /lead restart say so in its channel', async (t) => {
  const s = setup(t);
  s.board('views');
  const say = async (name, options) => (await s.run(fakeCommand({ name, options, channelId: 'C1' }))).replies[0].content;
  assert.strictEqual(await say('status'), 'ℹ️ **alpha** · session closed');
  assert.strictEqual(await say('approvals'), 'The alpha session is closed.');
  assert.strictEqual(await say('lead', { action: 'restart' }), 'ℹ️ the alpha session is closed; open it with `agent-board dev` and retry');
});
