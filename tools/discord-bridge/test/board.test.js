'use strict';
// The pinned board's "Done since you last wrote" mark: st.user_seen_at in bridge-state.json (epoch seconds).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createBridge } = require('../bridge');
const deskLib = require('../lib/desk');
const { FakeClient, fakeInteraction } = require('./fake-client');

const bases = [];
test.after(() => { for (const b of bases) fs.rmSync(b, { recursive: true, force: true }); });

// <base>/discord/p with its feed file at <base>/feed/p.jsonl, as on disk; a fake desk records the rows.
function setup({ running = true, desk = true } = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'dbboard-'));
  bases.push(base);
  const dir = path.join(base, 'discord', 'p');
  fs.mkdirSync(path.join(dir, 'outbox'), { recursive: true });
  fs.mkdirSync(path.join(base, 'feed'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'bridge.json'), JSON.stringify({ channel: 'C1', user: 'U1' }));
  fs.writeFileSync(path.join(dir, '.env'), 'DISCORD_BOT_TOKEN=T.x.y\n');
  fs.writeFileSync(path.join(dir, 'access.json'), JSON.stringify({ allowFrom: ['U1'] }));
  const rows = []; const starts = [];
  const fake = { feedFile: deskLib.feedFile(dir), add: async (r) => { rows.push(r); return { running }; }, start: async () => { starts.push(1); } };
  const client = new FakeClient({ guildId: 'G1' });
  const clock = { t: 1700000000000 };
  const bridge = createBridge({ dir, client, log: () => {}, now: () => clock.t, sleep: async () => {}, desk: desk ? fake : null });
  const st = () => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'bridge-state.json'), 'utf8')); } catch { return {}; } };
  return { base, dir, client, clock, bridge, rows, starts, st, seen: () => st().user_seen_at };
}
const msg = (o) => ({ id: o.id || '1111111', author: { id: o.user || 'U1', bot: !!o.bot }, content: o.text, createdTimestamp: o.at, channelId: o.channel || 'C1', channel: { id: o.channel || 'C1', parentId: o.parent || null }, reference: o.ref ? { messageId: o.ref } : null });
const tap = (o) => Object.assign(fakeInteraction({ customId: o.customId || 'ab:desk:c2:opt:1', user: o.user || 'U1', channelId: o.channel || 'C1', id: o.id || '3000001' }), { createdTimestamp: o.at });
const T = 1700000100000; // message time in ms; the mark is in seconds

test('a plain message by an allowlisted user in the home channel sets user_seen_at', async () => {
  const s = setup();
  await s.bridge.onMessage(msg({ id: '2000001', text: 'hello', at: T }));
  assert.strictEqual(s.seen(), 1700000100);
});

test('a message with no timestamp is marked with the bridge clock', async () => {
  const s = setup();
  await s.bridge.onMessage(msg({ id: '2000001', text: 'hello' }));
  assert.strictEqual(s.seen(), 1700000000);
});

test('status, queue, why and events do not move user_seen_at', async () => {
  const s = setup();
  await s.bridge.onMessage(msg({ id: '2000001', text: 'hello', at: T }));
  let n = 1;
  for (const text of ['status', 'queue', 'why alpha', 'events alpha', 'Status', ' QUEUE ', 'Why alpha']) {
    n += 1;
    await s.bridge.onMessage(msg({ id: `200000${n}`, text, at: T + n * 1000 }));
    await s.bridge.onMessage(msg({ id: `210000${n}`, text, at: T + n * 1000, channel: 'T1', parent: 'C1' }));
    assert.strictEqual(s.seen(), 1700000100, text);
  }
});

test('free text that only starts with a command word, and a command that writes, move user_seen_at', async () => {
  const s = setup();
  let n = 0;
  for (const text of ['why is this red?', 'status of the build?', 'pause']) {
    n += 1;
    await s.bridge.onMessage(msg({ id: `220000${n}`, text, at: T + n * 1000 }));
    assert.strictEqual(s.seen(), 1700000100 + n, text);
  }
});

test('a message in a spec thread counts; one in another channel, from a stranger or from a bot does not', async () => {
  const s = setup();
  await s.bridge.onMessage(msg({ id: '2000001', text: 'hello', at: T, channel: 'T1', parent: 'C1' }));
  assert.strictEqual(s.seen(), 1700000100);
  const later = { text: 'hello', at: T + 60000 };
  await s.bridge.onMessage(msg({ ...later, id: '2000002', channel: 'C7' }));
  await s.bridge.onMessage(msg({ ...later, id: '2000003', channel: 'T7', parent: 'C7' }));
  await s.bridge.onMessage(msg({ ...later, id: '2000004', user: 'U9' }));
  await s.bridge.onMessage(msg({ ...later, id: '2000005', user: 'U9', channel: 'T1', parent: 'C1' }));
  await s.bridge.onMessage(msg({ ...later, id: '2000006', bot: true }));
  assert.strictEqual(s.seen(), 1700000100);
});

test('a system message and one with no text do not count', async () => {
  const s = setup();
  await s.bridge.onMessage({ ...msg({ id: '2000001', text: 'thread name', at: T }), type: 18 });
  await s.bridge.onMessage(msg({ id: '2000002', text: '  ', at: T }));
  assert.strictEqual(s.seen(), undefined);
});

test('a reply to an armed dialog message counts too', async () => {
  const s = setup();
  fs.writeFileSync(path.join(s.dir, 'bridge-state.json'), JSON.stringify({ reply_armed: { m5: 'k' } }));
  const bridge = createBridge({ dir: s.dir, client: s.client, log: () => {}, now: () => s.clock.t, sleep: async () => {}, desk: { add: async () => ({ running: true }) } });
  await bridge.onMessage(msg({ id: '2000001', text: 'because', ref: 'm5', at: T }));
  assert.deepStrictEqual(s.st().reply_armed, {});
  assert.strictEqual(s.seen(), 1700000100);
});

test('a desk tap by an allowlisted user sets it; an unauthorised tap does not', async () => {
  const s = setup();
  await s.bridge.onInteraction(tap({ user: 'U9', at: T }));
  await s.bridge.onInteraction(tap({ channel: 'C7', at: T }));
  assert.strictEqual(s.seen(), undefined);
  await s.bridge.onInteraction(tap({ at: T }));
  assert.strictEqual(s.seen(), 1700000100);
  await s.bridge.onInteraction(tap({ customId: 'ab:desk:q7:opt:0', id: '3000002', at: T + 60000 }));
  assert.strictEqual(s.seen(), 1700000160);
});

test('an older timestamp never moves it backwards', async () => {
  const s = setup();
  await s.bridge.onMessage(msg({ id: '2000001', text: 'hello', at: T }));
  await s.bridge.onMessage(msg({ id: '2000002', text: 'late', at: T - 60000 }));
  await s.bridge.onInteraction(tap({ at: T - 60000 }));
  assert.strictEqual(s.seen(), 1700000100);
});

test('the mark leaves the other keys of bridge-state.json in place', async () => {
  const s = setup();
  fs.writeFileSync(path.join(s.dir, 'bridge-state.json'), JSON.stringify({ needs_you_msg: 'm7', threads: { a: 'T1' } }));
  const bridge = createBridge({ dir: s.dir, client: s.client, log: () => {}, now: () => s.clock.t, sleep: async () => {}, desk: { add: async () => ({ running: true }) } });
  await bridge.onMessage(msg({ id: '2000001', text: 'hello', at: T }));
  assert.deepStrictEqual([s.seen(), s.st().needs_you_msg, s.st().threads], [1700000100, 'm7', { a: 'T1' }]);
});

test('with no desk nothing is written', async () => {
  const s = setup({ desk: false });
  await s.bridge.onMessage(msg({ id: '2000001', text: 'hello', at: T, channel: 'T1', parent: 'C1' }));
  await s.bridge.onInteraction(tap({ at: T }));
  await s.bridge.onMessage(msg({ id: '2000002', text: 'hello', at: T }));
  assert.strictEqual(s.seen(), undefined);
});
