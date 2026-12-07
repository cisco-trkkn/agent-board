'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createBridge } = require('../bridge');
const { FakeClient } = require('./fake-client');

const bases = [];
test.after(() => { for (const b of bases) fs.rmSync(b, { recursive: true, force: true }); });

const T0 = 1700000000000;
const HOUR = 3600 * 1000;
const sf = (ms) => String((BigInt(ms) - 1420070400000n) << 22n); // a Discord snowflake for a time
const SEED = sf(T0 - 5 * HOUR); // the newest message seen live before the gap

// A project bridge whose home channel C1 holds `history`; the seed message was seen live, so a catch-up has a last id.
async function setup({ desk = true, seed = true, seedMs = T0 - 5 * HOUR } = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'dbcatch-'));
  bases.push(base);
  const dir = path.join(base, 'discord', 'p');
  fs.mkdirSync(path.join(dir, 'outbox'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'bridge.json'), JSON.stringify({ channel: 'C1', user: 'U1' }));
  fs.writeFileSync(path.join(dir, '.env'), 'DISCORD_BOT_TOKEN=T.x.y\n');
  fs.writeFileSync(path.join(dir, 'access.json'), JSON.stringify({ allowFrom: ['U1'] }));
  const rows = [];
  const fakeDesk = { feedFile: path.join(base, 'feed', 'p.jsonl'), add: async (r) => { rows.push(r); return { running: true }; }, start: async () => {} };
  const client = new FakeClient({ guildId: 'G1' });
  const logs = [];
  const bridge = createBridge({ dir, client, log: (l) => logs.push(l), now: () => T0, sleep: async () => {}, desk: desk ? fakeDesk : null });
  const ch = await client.channels.fetch('C1');
  ch.history = [];
  const mk = (o) => ({ id: o.id, author: { id: o.user || 'U1', bot: false }, content: o.text, channelId: 'C1', channel: { id: 'C1' }, createdTimestamp: o.created ?? T0 - HOUR, reference: o.ref ? { messageId: o.ref } : null });
  // The seed is a stranger's, so it only moves home_last_id.
  if (seed) await bridge.onMessage(mk({ id: sf(seedMs), text: 'earlier', user: 'U9' }));
  const missed = () => fs.existsSync(path.join(dir, 'events')) ? fs.readdirSync(path.join(dir, 'events')).sort().map((f) => JSON.parse(fs.readFileSync(path.join(dir, 'events', f), 'utf8'))).filter((e) => e.type === 'missed') : [];
  return { dir, client, ch, bridge, rows, logs, mk, missed, st: () => JSON.parse(fs.readFileSync(path.join(dir, 'bridge-state.json'), 'utf8')) };
}

test('a missed free-text message becomes one missed event', async () => {
  const s = await setup();
  const id = sf(T0 - 2 * HOUR);
  s.ch.history.push(s.mk({ id, text: '  deploy it  ', created: Date.parse('2026-12-05T01:40:04.000Z') }));
  await s.bridge.onReady();
  const f = s.client.callsOf('fetchMessages');
  assert.deepStrictEqual(f.map((c) => c.target), [{ after: SEED, limit: 50 }]);
  assert.deepStrictEqual(s.missed().map((e) => ({ ...e, ts: typeof e.ts })), [{ type: 'missed', text: 'deploy it', message_id: id, channel_id: 'C1', user: 'U1', created: '2026-12-05T01:40:04.000Z', ts: 'number' }]);
  assert.strictEqual(s.missed()[0].ts, T0);
  assert.ok(s.logs.includes('catch-up: 1 fetched, 1 to the lead, 0 too old'), s.logs.join('|'));
});

test('a message newer than the reconnect snapshot is not caught up', async () => {
  const s = await setup();
  s.ch.history.push(s.mk({ id: sf(T0 - 2 * HOUR), text: 'before' }), s.mk({ id: sf(T0 + 60000), text: 'after the snapshot' }));
  await s.bridge.onReady();
  assert.deepStrictEqual(s.missed().map((e) => e.text), ['before']);
});

test('two reconnects in a row write one missed event per message', async () => {
  const s = await setup();
  s.ch.history.push(s.mk({ id: sf(T0 - 2 * HOUR), text: 'one' }), s.mk({ id: sf(T0 - HOUR), text: 'two' }));
  await Promise.all([s.bridge.onReady(), s.bridge.onReady()]);
  assert.strictEqual(s.client.callsOf('fetchMessages').length, 1, 'concurrent: one catch-up');
  assert.deepStrictEqual(s.missed().map((e) => e.text), ['one', 'two']);
  await s.bridge.onReady();
  assert.deepStrictEqual(s.missed().map((e) => e.text), ['one', 'two']);
  assert.ok(s.st().missed_sent.length === 2);
});

test('a repeat catch-up that refetches the same ids writes nothing (missed_sent)', async () => {
  const s = await setup();
  s.ch.history.push(s.mk({ id: sf(T0 - 2 * HOUR), text: 'one' }));
  await s.bridge.onReady();
  const st = s.st(); st.home_last_id = SEED; // as if the last id had not been saved
  fs.writeFileSync(path.join(s.dir, 'bridge-state.json'), JSON.stringify(st));
  const again = createBridge({ dir: s.dir, client: s.client, log: () => {}, now: () => T0, sleep: async () => {}, desk: { feedFile: 'x', add: async () => ({ running: true }), start: async () => {} } });
  await again.onReady();
  assert.strictEqual(s.missed().length, 1);
});

test('a missed desk command goes to the desk, not to the lead', async () => {
  const s = await setup();
  const id = sf(T0 - 2 * HOUR);
  s.ch.history.push(s.mk({ id, text: 'status' }));
  await s.bridge.onReady();
  assert.deepStrictEqual(s.rows.map((r) => r.source_id), [id]);
  assert.deepStrictEqual(s.missed(), []);
});

test('a stranger\'s missed message writes nothing', async () => {
  const s = await setup();
  s.ch.history.push(s.mk({ id: sf(T0 - 2 * HOUR), text: 'hello', user: 'U9' }));
  await s.bridge.onReady();
  assert.deepStrictEqual(s.missed(), []);
  assert.deepStrictEqual(s.rows, []);
});

test('a message older than 24 h is skipped and counted', async () => {
  const s = await setup();
  s.ch.history.push(s.mk({ id: sf(T0 - 2 * HOUR), text: 'ancient', created: T0 - 30 * HOUR }), s.mk({ id: sf(T0 - HOUR), text: 'recent' })); // id and timestamp disagree: the timestamp rules
  await s.bridge.onReady();
  assert.deepStrictEqual(s.missed().map((e) => e.text), ['recent']);
  assert.ok(s.logs.includes('catch-up: 2 fetched, 1 to the lead, 1 too old'), s.logs.join('|'));
});

test('no last id: no fetch, and live traffic records the id', async () => {
  const s = await setup({ seed: false });
  await s.bridge.onReady();
  assert.strictEqual(s.client.callsOf('fetchMessages').length, 0);
  await s.bridge.onMessage(s.mk({ id: SEED, text: 'x', user: 'U9' }));
  assert.strictEqual(s.st().home_last_id, SEED);
});

test('a fetch failure is logged and onReady resolves', async () => {
  const s = await setup();
  s.client.failNext('fetchMessages', { status: 500, message: 'boom' });
  await s.bridge.onReady();
  assert.ok(s.logs.some((l) => l.startsWith('catch-up failed: boom')), s.logs.join('|'));
  assert.deepStrictEqual(s.missed(), []);
});

test('50 fetched logs cap hit and messages are handled oldest first', async () => {
  const s = await setup({ desk: false });
  for (let i = 0; i < 60; i++) s.ch.history.push(s.mk({ id: sf(T0 - 4 * HOUR + i * 1000), text: `m${i}` }));
  await s.bridge.onReady();
  const got = s.missed();
  assert.strictEqual(got.length, 50);
  assert.deepStrictEqual(got.map((e) => e.message_id), got.map((e) => e.message_id).slice().sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1)));
  assert.ok(s.logs.some((l) => l.endsWith(', cap hit')), s.logs.join('|'));
});

test('a message delivered live while the fetch is pending is not caught up again', async () => {
  const s = await setup();
  const cmd = s.mk({ id: sf(T0 - 3 * HOUR), text: 'status' });
  const free = s.mk({ id: sf(T0 - 2 * HOUR), text: 'free text' });
  s.ch.history.push(cmd, free);
  const real = s.ch.messages.fetch;
  s.ch.messages.fetch = async (arg) => { await s.bridge.onMessage(cmd); await s.bridge.onMessage(free); return real(arg); }; // the gateway delivers both during the fetch
  await s.bridge.onReady();
  assert.deepStrictEqual(s.missed(), [], 'the live path (plugin) has the free text');
  assert.deepStrictEqual(s.rows.map((r) => r.source_id), [cmd.id, free.id], 'one desk row each, not two');
});

test('an outage over 24 h with more than 50 old messages still catches up the recent one', async () => {
  const s = await setup({ seedMs: T0 - 60 * HOUR });
  for (let i = 0; i < 60; i++) s.ch.history.push(s.mk({ id: sf(T0 - 50 * HOUR + i * 1000), text: `old${i}`, created: T0 - 50 * HOUR + i * 1000 }));
  const recent = sf(T0 - HOUR);
  s.ch.history.push(s.mk({ id: recent, text: 'recent' }));
  await s.bridge.onReady();
  assert.deepStrictEqual(s.missed().map((e) => e.message_id), [recent]);
});

test('a live message handled while onReady is pending does not erase the gap', async () => {
  const s = await setup();
  const gap = sf(T0 - 2 * HOUR);
  s.ch.history.push(s.mk({ id: gap, text: 'sent while asleep' }));
  const ready = s.bridge.onReady(); // takes its gap cursor synchronously
  await s.bridge.onMessage(s.mk({ id: sf(T0 + 1000), text: 'Update?', user: 'U9' })); // live, newer than the snapshot: moves home_last_id
  await ready;
  assert.deepStrictEqual(s.missed().map((e) => e.message_id), [gap]);
  assert.strictEqual(s.st().gap_after, undefined, 'a finished catch-up clears the gap cursor');
});

test('a failed fetch keeps the gap cursor: a live message and a second onReady still catch up the gap', async () => {
  const s = await setup();
  const gap = sf(T0 - 2 * HOUR);
  s.ch.history.push(s.mk({ id: gap, text: 'sent while asleep' }));
  s.client.failNext('fetchMessages', { status: 500, message: 'boom' });
  await s.bridge.onReady();
  assert.strictEqual(s.st().gap_after, SEED, 'left as it was for the retry');
  await s.bridge.onMessage(s.mk({ id: sf(T0 + 1000), text: 'live', user: 'U9' }));
  await s.bridge.onReady();
  assert.deepStrictEqual(s.missed().map((e) => e.message_id), [gap]);
});

test('the gap cursor advances to a message only after its missed event is written', async () => {
  const s = await setup();
  const a = sf(T0 - 3 * HOUR); const b = sf(T0 - 2 * HOUR);
  s.ch.history.push(s.mk({ id: a, text: 'one' }), s.mk({ id: b, text: 'two' }));
  let n = 0; // the second event's write dies (disk full, crash): its message must stay in the gap
  const origWrite = fs.writeFileSync;
  fs.writeFileSync = function (p, ...rest) { if (String(p).includes(`${path.sep}events${path.sep}`) && ++n === 2) throw new Error('disk'); return origWrite.call(this, p, ...rest); };
  try { await s.bridge.onReady(); } finally { fs.writeFileSync = origWrite; }
  assert.ok(s.logs.some((l) => l.startsWith('catch-up failed: disk')), s.logs.join('|'));
  assert.deepStrictEqual(s.missed().map((e) => e.message_id), [a]);
  assert.strictEqual(s.st().gap_after, a, 'cursor stopped at the last written event');
});
