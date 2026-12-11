'use strict';
// /sources (spec docs/superpowers/specs/2026-12-04-discord-noise-and-scout-sources-design.md, goal 2), the bridge side:
// registration on the agent-board project bot only, the `sources` event, the list buttons (page and Remove) from an
// allowlisted and a non-allowlisted user, and the board's edit op landing on the /sources reply in its own channel.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createBridge } = require('../bridge');
const commands = require('../lib/commands');
const { FakeClient, fakeCommand, fakeInteraction } = require('./fake-client');

function setup(name = 'agent-board') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dbs-'));
  const dir = path.join(root, name);
  fs.mkdirSync(path.join(dir, 'outbox'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'bridge.json'), JSON.stringify({ channel: 'C1', user: 'U1' }));
  fs.writeFileSync(path.join(dir, '.env'), 'DISCORD_BOT_TOKEN=TOK.abc.SECRETSECRETSECRET\n');
  fs.writeFileSync(path.join(dir, 'access.json'), JSON.stringify({ allowFrom: ['U1'] }));
  const client = new FakeClient({ guildId: 'G1' });
  let t = 1700000000000;
  const bridge = createBridge({ dir, client, ops: false, log: () => {}, now: () => (t += 1), sleep: async () => {} });
  const events = () => { try { return fs.readdirSync(path.join(dir, 'events')).filter((n) => n.endsWith('.json')).sort().map((n) => JSON.parse(fs.readFileSync(path.join(dir, 'events', n), 'utf8'))); } catch { return []; } };
  let seq = 0;
  const put = (op) => fs.writeFileSync(path.join(dir, 'outbox', `${String(1700000000000 + ++seq).padStart(13, '0')}-${String(seq).padStart(8, '0')}.json`), JSON.stringify(op));
  return { dir, client, bridge, events, put };
}
const shape = (evs) => evs.map(({ ts, ...r }) => r);

// /sources in channel C7: its public reply is a real fake message, so an edit op can fetch it
function sourcesCommand(s, user = 'U1') {
  const i = fakeCommand({ name: 'sources', user, channelId: 'C7' });
  const reply = s.client._makeMessage('C7', { content: '' });
  i.fetchReply = async () => reply;
  return { i, reply };
}

test('/sources is registered by the agent-board project bot only, with no options', () => {
  // mutation: drop `name === 'sources'` from skip -> the ops bot and another project's bot register it, this fails
  assert.ok(commands.payload(false, 'agent-board').some((c) => c.name === 'sources'));
  assert.ok(!commands.payload(false, 'myproj').some((c) => c.name === 'sources'));
  assert.ok(!commands.payload(true, 'agent-board').some((c) => c.name === 'sources'));
  const c = commands.payload(false, 'agent-board').find((x) => x.name === 'sources');
  assert.deepStrictEqual([c.type, c.options], [1, undefined]);
});

test('/sources by an allowlisted user: a public deferred reply, noted for edits, and one sources event', async () => {
  const s = setup();
  const { i, reply } = sourcesCommand(s);
  await s.bridge.onInteraction(i);
  assert.deepStrictEqual(i.deferredReplies, [undefined]);
  assert.deepStrictEqual(shape(s.events()), [{ type: 'sources', iid: 'iid-1', channel_id: 'C7', message_id: reply.id, user: 'U1' }]);
  // the board's page / Remove answer: an edit op keyed scout-src:<reply id> edits the reply in C7
  s.put({ op: 'edit', key: `scout-src:${reply.id}`, text: 'page 2', rows: [[{ label: 'Prev', style: 2, custom_id: 'ab:scout:src-pg:0' }]] });
  await s.bridge.tick();
  const [e] = s.client.callsOf('edit');
  assert.strictEqual(e.target, reply.id);
  assert.strictEqual(e.payload.content, 'page 2');
  assert.strictEqual(e.payload.components[0].components[0].custom_id, 'ab:scout:src-pg:0');
});

test('/sources by a non-allowlisted user: Not authorized, a rejected event, no sources event', async () => {
  const s = setup();
  const { i } = sourcesCommand(s, 'U9');
  await s.bridge.onInteraction(i);
  assert.strictEqual(i.replies[0].content, 'Not authorized.');
  assert.deepStrictEqual(shape(s.events()), [{ type: 'rejected', what: '/sources', user: 'U9' }]);
});

test('/sources on another project bot is not available', async () => {
  const s = setup('myproj');
  const { i } = sourcesCommand(s);
  await s.bridge.onInteraction(i);
  assert.strictEqual(i.replies[0].content, 'Not available here.');
  assert.deepStrictEqual(s.events(), []);
});

for (const id of ['ab:scout:src-pg:1', 'ab:scout:src-rm:0:claude-blog']) {
  test(`${id} by an allowlisted user is one click event for the board`, async () => {
    const s = setup();
    const i = fakeInteraction({ customId: id, user: 'U1', messageId: 'm42', channelId: 'C7' });
    await s.bridge.onInteraction(i);
    assert.strictEqual(i.deferred, 1);
    assert.deepStrictEqual(shape(s.events()), [{ type: 'click', custom_id: id, user: 'U1', message_id: 'm42', channel_id: 'C7' }]);
  });

  test(`${id} by a non-allowlisted user: Not authorized and no event`, async () => {
    const s = setup();
    const i = fakeInteraction({ customId: id, user: 'U9', messageId: 'm42', channelId: 'C7' });
    await s.bridge.onInteraction(i);
    assert.strictEqual(i.replies[0].content, 'Not authorized.');
    assert.deepStrictEqual(s.events(), []);
  });
}
