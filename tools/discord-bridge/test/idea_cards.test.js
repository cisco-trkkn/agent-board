'use strict';
// S3 b threads, Task 19: a card with thread_key is posted, edited and linked in that thread, and its taps count there.
// A fake client and a fake desk: nothing reaches Discord.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createBridge } = require('../bridge');
const deskLib = require('../lib/desk');
const { FakeClient, fakeInteraction, fakeReply } = require('./fake-client');

const bases = [];
test.after(() => { for (const b of bases) fs.rmSync(b, { recursive: true, force: true }); });
const KEY = 'idea:faster-board';
let seq = 0;

// A bridge with one open idea thread (id s.tid), an empty feed read, and no calls recorded yet.
async function setup() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'dbcard-'));
  bases.push(base);
  const dir = path.join(base, 'discord', 'p');
  fs.mkdirSync(path.join(dir, 'outbox'), { recursive: true });
  fs.mkdirSync(path.join(base, 'feed'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'bridge.json'), JSON.stringify({ channel: 'C1', user: 'U1' }));
  fs.writeFileSync(path.join(dir, '.env'), 'DISCORD_BOT_TOKEN=T.x.y\n');
  fs.writeFileSync(path.join(dir, 'access.json'), JSON.stringify({ allowFrom: ['U1'] }));
  const rows = [];
  const fake = { feedFile: deskLib.feedFile(dir), add: async (r) => { rows.push(r); return { running: true }; }, start: async () => {} };
  const client = new FakeClient({ guildId: 'G1' });
  const clock = { t: 1700000000000 };
  const start = () => createBridge({ dir, client, log: () => {}, now: () => clock.t, sleep: async () => {}, desk: fake });
  const put = (op) => fs.writeFileSync(path.join(dir, 'outbox', `${String(1700000000000 + ++seq).padStart(13, '0')}-x.json`), JSON.stringify(op));
  const feed = (card) => fs.appendFileSync(fake.feedFile, JSON.stringify({ ts: 1, src: 'desk', project: 'p', spec: '', kind: 'card', tier: 'routine', text: card.text, refs: {}, card }) + '\n');
  const st = () => JSON.parse(fs.readFileSync(path.join(dir, 'bridge-state.json'), 'utf8'));
  const bridge = start();
  put({ op: 'idea_thread', key: KEY, title: 'faster board', home_text: 'Opened' });
  await bridge.tick();
  const tid = st().threads[KEY];
  client.calls.length = 0; rows.length = 0;
  const sends = () => client.callsOf('send').map((c) => [c.target, c.payload.content]);
  const mid = (card) => Object.entries(st().desk_msgs).filter(([, c]) => c === card).at(-1)[0];
  return { dir, client, clock, bridge, start, rows, put, feed, st, sends, mid, tid };
}
const q = (id, o = {}) => ({ id, type: 'question', text: `${id}: ok?`, buttons: [{ label: 'allow', style: 2, custom_id: `ab:desk:${id}:opt:0` }], ...o });
const edited = (id, text) => ({ id, type: 'question', edit: true, text, buttons: [] });

test('a card with a thread_key is posted and closed in that thread; without one it goes home', async () => {
  const s = await setup();
  s.feed(q('c1', { thread_key: KEY }));
  s.feed(q('c2'));
  await s.bridge.tick();
  assert.deepStrictEqual(s.sends(), [[s.tid, 'c1: ok?'], ['C1', 'c2: ok?']]);
  assert.deepStrictEqual(s.st().desk_chans, { [s.mid('c1')]: s.tid });
  s.feed({ ...edited('c1', 'c1 answered'), thread_key: KEY });
  s.feed(edited('c2', 'c2 answered'));
  await s.bridge.tick();
  assert.strictEqual(s.client.messages.get(s.mid('c1')).content, 'c1 answered');
  assert.strictEqual(s.client.messages.get(s.mid('c2')).content, 'c2 answered');
  assert.strictEqual(s.sends().length, 2);
});

test('a restarted bridge still edits the card in its thread', async () => {
  const s = await setup();
  s.feed(q('c1', { thread_key: KEY }));
  await s.bridge.tick();
  const again = s.start();
  s.client.calls.length = 0;
  s.feed({ ...edited('c1', 'c1 answered'), thread_key: KEY });
  await again.tick();
  assert.deepStrictEqual(s.client.callsOf('fetchChannel').map((c) => c.target).filter((t) => t !== 'C1'), [s.tid]);
  assert.strictEqual(s.sends().length, 0);
});

test('a reaction card with a thread_key reacts to the message in the thread', async () => {
  const s = await setup();
  const ch = await s.client.channels.fetch(s.tid);
  const msg = await ch.send({ content: 'idea: faster' });
  s.feed({ id: 'c1', type: 'reply', text: 'filed', buttons: [], react: '💡', react_to: msg.id, thread_key: KEY });
  await s.bridge.tick();
  assert.deepStrictEqual(s.client.callsOf('react').map((c) => [c.target, c.payload]), [[msg.id, '💡']]);
});

test('a thread that is gone sends the card home: never opened, deleted, or found gone at the send', async () => {
  const s = await setup();
  s.feed(q('c1', { thread_key: 'idea:never-opened' }));
  await s.bridge.tick();
  s.client.deleteThread(s.tid, { emit: false });
  s.feed(q('c2', { thread_key: KEY }));
  await s.bridge.tick();
  s.feed(q('c3', { thread_key: KEY }));
  await s.bridge.tick();
  assert.deepStrictEqual(s.client.callsOf('send').filter((c) => c.target === 'C1').map((c) => c.payload.content), ['c1: ok?', 'c2: ok?', 'c3: ok?']);
  assert.strictEqual(s.st().threads[KEY], undefined);
  assert.deepStrictEqual(s.rows.map((r) => r.kind), ['thread_deleted']);
});

test('an archived thread is opened again for the card', async () => {
  const s = await setup();
  const ch = await s.client.channels.fetch(s.tid);
  ch.archived = true;
  s.feed(q('c1', { thread_key: KEY }));
  await s.bridge.tick();
  assert.deepStrictEqual(s.sends().at(-1), [s.tid, 'c1: ok?']);
  assert.strictEqual(ch.archived, false);
});

test('the pinned board links a card in its thread, and one at home at home', async () => {
  const s = await setup();
  s.feed(q('c1', { thread_key: KEY }));
  s.feed(q('c2'));
  s.put({ op: 'needs_you', text: 'Needs you (2)\n1. a {{c1}}\n2. b {{c2}}', rows: [] });
  await s.bridge.tick();
  await s.bridge.tick();
  const board = s.client.messages.get(s.st().needs_you_msg).content;
  assert.ok(board.includes(`<https://discord.com/channels/G1/${s.tid}/${s.mid('c1')}>`), board);
  assert.ok(board.includes(`<https://discord.com/channels/G1/C1/${s.mid('c2')}>`), board);
});

test('a reply to a card in its thread names the card', async () => {
  const s = await setup();
  s.feed(q('c1', { thread_key: KEY }));
  await s.bridge.tick();
  await s.bridge.onMessage({ ...fakeReply({ id: '900', content: 'allow', ref: s.mid('c1') }), channel: { id: s.tid, parentId: 'C1' } });
  assert.strictEqual(s.rows.at(-1).payload.reply_card, 'c1');
});

test('taps: an allowlisted user at home and in a known idea thread; Not authorized elsewhere and for anyone else', async () => {
  const s = await setup();
  const tap = async (customId, channelId, user = 'U1') => {
    const i = fakeInteraction({ customId, channelId, user, id: `i${++seq}` });
    await s.bridge.onInteraction(i);
    return i;
  };
  for (const [customId, channelId] of [['ab:desk:c1:opt:0', 'C1'], ['ab:desk:c1:opt:0', s.tid], ['ab:desk:q1:opt:0', s.tid]]) {
    assert.deepStrictEqual((await tap(customId, channelId)).replies, []);
  }
  assert.strictEqual(s.rows.length, 3);
  for (const [customId, channelId, user] of [['ab:desk:c1:opt:0', 'T-other', 'U1'], ['ab:desk:c1:opt:0', s.tid, 'U9'], ['ab:desk:q1:opt:0', 'C1', 'U9'],
    [`ab:deskstart:${'a'.repeat(12)}:start`, s.tid, 'U1']]) {
    assert.strictEqual((await tap(customId, channelId, user)).replies[0].content, 'Not authorized.', `${customId} ${channelId} ${user}`);
  }
  assert.strictEqual(s.rows.length, 3);
});

test('a prompt posted into a thread is edited there; with its thread gone it goes home, not dropped', async () => {
  const s = await setup();
  const rows = [[{ label: '1. Yes', style: 2, custom_id: 'ab:dlg:p1:1' }]];
  const prompt = (key, thread_key) => ({ op: 'post', key, thread_key, text: `dialog ${key}`, rows, tier: 'decision', mention_user: true });
  s.put(prompt('p1', KEY));
  await s.bridge.tick();
  s.put({ op: 'edit', key: 'p1', text: 'answered' });
  await s.bridge.tick();
  assert.deepStrictEqual(s.sends(), [[s.tid, '<@U1> dialog p1']]);
  assert.strictEqual(s.client.messages.get(s.st().posts.p1).content, 'answered');
  s.put(prompt('p2', 'idea:never-opened'));
  await s.bridge.tick();
  s.client.deleteThread(s.tid, { emit: false });
  s.put(prompt('p3', KEY));
  await s.bridge.tick();
  const home = s.client.callsOf('send').filter((c) => c.target === 'C1');
  assert.deepStrictEqual(home.map((c) => c.payload.content), ['<@U1> dialog p2 (thread idea:never-opened missing)', `<@U1> dialog p3 (thread ${KEY} missing)`]);
  assert.strictEqual(home[0].payload.components.length, 1);
});
