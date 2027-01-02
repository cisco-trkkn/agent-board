'use strict';
// The agent-board (host) bot has the only slash commands: which project one acts on, who may use it there, and what is refused.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createBridge } = require('../bridge');
const { FakeClient, fakeCommand, fakeModal, fakeInteraction } = require('./fake-client');

const T0 = 1700000000000;
// project -> [home channel, allowlist]; each folder is a project, `bot` the one whose bridge runs.
const PROJECTS = { 'agent-board': ['H1', ['U1', 'UH']], alpha: ['C1', ['U1', 'UA']], beta: ['C2', ['U1']] };
function setup(t, { bot = 'agent-board', projects = PROJECTS } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dbh-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const add = (name, [channel, allowFrom]) => {
    fs.mkdirSync(path.join(root, name, 'outbox'), { recursive: true });
    fs.writeFileSync(path.join(root, name, 'bridge.json'), JSON.stringify({ channel, user: 'U1' }));
    fs.writeFileSync(path.join(root, name, 'access.json'), JSON.stringify({ allowFrom }));
    fs.writeFileSync(path.join(root, name, '.env'), 'DISCORD_BOT_TOKEN=TOK.abc.SECRETSECRETSECRET\n');
  };
  for (const [name, p] of Object.entries(projects)) add(name, p);
  const client = new FakeClient({ guildId: 'G1' });
  const logs = [];
  const bridge = createBridge({ dir: path.join(root, bot), client, log: (l) => logs.push(l), now: () => T0, sleep: async () => {} });
  const events = (name) => { try { return fs.readdirSync(path.join(root, name, 'events')).map((n) => JSON.parse(fs.readFileSync(path.join(root, name, 'events', n), 'utf8'))); } catch { return []; } };
  // {project: [event, without ts]}, only the folders that have one
  const all = () => Object.fromEntries(fs.readdirSync(root).map((n) => [n, events(n).map(({ ts, ...e }) => e)]).filter(([, e]) => e.length));
  const run = async (i) => { await bridge.onInteraction(i); return i; };
  return { add, client, logs, bridge, all, run };
}
const PAUSE = (project, user = 'U1') => ({ type: 'slash', command: 'pause', project, user });
const inThread = (id, parentId) => ({ channelId: id, channel: { id, parentId } });
const only = (i) => { assert.strictEqual(i.replies.length + i.updates.length, 1); return (i.replies[0] ?? i.updates[0]).content; };
const NO_PROJECT = "Use this in a project's channel.";
const OTHER = 'This belongs to another project; run the command again in this channel.';

test('the host registers the full set, any other bridge an empty one', async (t) => {
  // mutation: payload() of another project returns the set -> alpha registers 14
  for (const [bot, n] of [['agent-board', 14], ['alpha', 0]]) {
    const s = setup(t, { bot });
    await s.bridge.onReady();
    assert.deepStrictEqual(s.client.callsOf('setCommands').map((c) => [c.target, c.payload.length]), [['G1', n]], bot);
  }
});

test('a failed empty registration is logged and tried again at the next connection', async (t) => {
  const s = setup(t, { bot: 'alpha' });
  s.client.failNext('setCommands', { status: 403, message: 'Missing Access' });
  await s.bridge.onReady();
  assert.ok(s.logs.some((l) => /commands registration failed: Missing Access/.test(l)));
  s.bridge.onDisconnect();
  await s.bridge.onReady();
  assert.deepStrictEqual(s.client.callsOf('setCommands').map((c) => c.payload), [[], []]);
});

test('a command acts on the project of its channel, or of the channel its thread is in', async (t) => {
  // mutation: act on the bridge's own project -> the events are in agent-board
  const s = setup(t);
  await s.run(fakeCommand({ name: 'pause', channelId: 'C1' }));
  await s.run(fakeCommand({ name: 'pause', ...inThread('T2', 'C2') }));
  await s.run(fakeCommand({ name: 'pause', channelId: 'H1' }));
  assert.deepStrictEqual(s.all(), { alpha: [PAUSE('alpha')], beta: [PAUSE('beta')], 'agent-board': [PAUSE('agent-board')] });
});

test('a thread discord.js has not cached is fetched for its parent; one that cannot be read has no project', async (t) => {
  // mutation: read only i.channel -> the first answer is NO_PROJECT
  const s = setup(t);
  s.client._makeChannel('T1', true, 'C1');
  const at = () => fakeCommand({ name: 'pause', channelId: 'T1', channel: null });
  assert.strictEqual(only(await s.run(at())), 'Sent to alpha.');
  s.client.failNext('fetchChannel', { status: 403, code: 50001, message: 'Missing Access' });
  assert.strictEqual(only(await s.run(at())), NO_PROJECT);
  assert.deepStrictEqual(s.all(), { alpha: [PAUSE('alpha')] });
});

test('a project added while the bridge runs has its commands at once', async (t) => {
  const s = setup(t);
  assert.strictEqual(only(await s.run(fakeCommand({ name: 'pause', channelId: 'C9' }))), NO_PROJECT);
  s.add('gamma', ['C9', ['U1']]);
  assert.strictEqual(only(await s.run(fakeCommand({ name: 'pause', channelId: 'C9' }))), 'Sent to gamma.');
});

test('a channel of no project and a direct message: a private reply, no event', async (t) => {
  // mutation: fall back to the host's project -> an event in agent-board
  const s = setup(t);
  for (const where of [{ channelId: 'SCOUT' }, inThread('T9', 'SCOUT'), { channelId: 'D1', channel: { id: 'D1' } }]) {
    const i = await s.run(fakeCommand({ name: 'gauth', ...where }));
    assert.deepStrictEqual([only(i), i.replies[0].flags, i.deferredReplies.length], [NO_PROJECT, 64, 0]);
  }
  assert.deepStrictEqual(s.all(), {});
});

test('a channel two projects claim is refused and logged, never guessed', async (t) => {
  // mutation: take the first name -> an event in alpha
  const s = setup(t, { projects: { ...PROJECTS, beta: ['C1', ['U1']] } });
  const i = await s.run(fakeCommand({ name: 'pause', channelId: 'C1' }));
  assert.match(only(i), /^More than one project uses this channel, so nothing was done\./);
  assert.ok(s.logs.some((l) => l.includes('/pause: channel claimed by alpha, beta')));
  assert.deepStrictEqual(s.all(), {});
});

test('the allowlist is the project\'s: a user of the host alone is refused there, a user of the project alone is served', async (t) => {
  // mutation: check the host's access.json -> UH's pause is taken and UA's refused
  const s = setup(t);
  assert.strictEqual(only(await s.run(fakeCommand({ name: 'pause', channelId: 'C1', user: 'UH' }))), 'Not authorized.');
  assert.strictEqual(only(await s.run(fakeModal({ customId: 'ab:modal:idea:alpha', channelId: 'C1', user: 'UH', fields: { title: 't', text: 'x' } }))), 'Not authorized.');
  assert.strictEqual(only(await s.run(fakeInteraction({ customId: `ab:lead:restart:alpha:${T0}`, channelId: 'C1', user: 'UH' }))), 'Not authorized.');
  assert.strictEqual(only(await s.run(fakeCommand({ name: 'pause', channelId: 'C1', user: 'UA' }))), 'Sent to alpha.');
  const { alpha, ...rest } = s.all();
  assert.deepStrictEqual(rest, {});
  assert.deepStrictEqual(alpha.map((e) => [e.type, e.user]).sort(), [['rejected', 'UH'], ['rejected', 'UH'], ['rejected', 'UH'], ['slash', 'UA']]);
});

test('a form or button of another project is refused on the host and on a project\'s own bridge', async (t) => {
  // mutation: drop the `named` check -> an event naming beta
  const made = [
    () => fakeModal({ customId: 'ab:modal:idea:beta', channelId: 'C1', fields: { title: 't', text: 'x' } }),
    () => fakeModal({ customId: 'ab:modal:new-spec:beta', channelId: 'C1', fields: { what: 'w', why: 'y' } }),
    () => fakeModal({ customId: 'ab:modal:gauth:beta', channelId: 'C1', fields: { code: 'SECRET-CODE' } }),
    () => fakeInteraction({ customId: 'ab:gauth:code:beta', channelId: 'C1', user: 'U1', ephemeral: true }),
    () => fakeInteraction({ customId: `ab:lead:restart:beta:${T0}`, channelId: 'C1', user: 'U1', ephemeral: true }),
    () => fakeInteraction({ customId: `ab:lead:cancel:beta:${T0}`, channelId: 'C1', user: 'U1', ephemeral: true }),
  ];
  for (const bot of ['agent-board', 'alpha']) {
    const s = setup(t, { bot });
    for (const make of made) {
      const i = await s.run(make());
      assert.strictEqual(only(i), OTHER, i.customId);
      assert.deepStrictEqual(i.modals ?? [], [], i.customId);
    }
    const { alpha, ...rest } = s.all();
    assert.deepStrictEqual(rest, {}, bot);
    assert.deepStrictEqual(alpha.map((e) => e.type), made.map(() => 'rejected'), bot);
    assert.ok(!JSON.stringify([alpha, s.logs]).includes('SECRET-CODE'));
  }
});

test('a second /lead Confirm, and a Confirm after Cancel, do nothing', async (t) => {
  // mutation: a new consumed Set in forProject() -> two events
  const s = setup(t);
  const click = (action, ms) => s.run(fakeInteraction({ customId: `ab:lead:${action}:alpha:${ms}`, channelId: 'C1', user: 'U1', ephemeral: true }));
  assert.strictEqual(only(await click('restart', T0)), 'running…');
  assert.strictEqual(only(await click('restart', T0)), 'already confirmed');
  assert.strictEqual(only(await click('cancel', T0 - 1)), 'cancelled');
  assert.strictEqual(only(await click('restart', T0 - 1)), 'already confirmed');
  assert.deepStrictEqual(Object.entries(s.all()).map(([p, e]) => [p, e.length]), [['alpha', 1]]);
});

test('another bridge answers no command, and still takes the forms and buttons of its own project', async (t) => {
  // mutation: drop the NO_COMMANDS refusal -> a pause typed in beta's channel reaches alpha
  const s = setup(t, { bot: 'alpha' });
  for (const name of ['pause', 'status', 'gauth']) {
    const i = await s.run(fakeCommand({ name, channelId: 'C2' }));
    assert.deepStrictEqual([only(i), i.deferredReplies.length], ["This bot has no commands any more; use the agent-board bot's.", 0]);
  }
  assert.deepStrictEqual(s.all(), {});
  assert.strictEqual(only(await s.run(fakeInteraction({ customId: `ab:lead:restart:alpha:${T0}`, user: 'U1', ephemeral: true }))), 'running…');
  assert.strictEqual(only(await s.run(fakeModal({ customId: 'ab:modal:idea:alpha', fields: { title: 't', text: 'x' } }))), '💡 noted for alpha');
  assert.strictEqual(s.all().alpha.length, 2);
});

test('/new-project keeps its own rule: the host\'s home channel, whatever project a channel has', async (t) => {
  const s = setup(t);
  assert.strictEqual(only(await s.run(fakeCommand({ name: 'new-project', channelId: 'C1' }))), 'Use /new-project in #agent-board.');
  assert.strictEqual((await s.run(fakeCommand({ name: 'new-project', channelId: 'H1' }))).modals.length, 1);
  assert.deepStrictEqual(Object.keys(s.all()), ['agent-board']);
});
