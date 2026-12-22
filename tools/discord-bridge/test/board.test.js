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

// ---- the board replaces the old status card (project mode) ----
const put = (s, op) => {
  const name = `${String(++put.n).padStart(13, '0')}-00000001.json`;
  fs.writeFileSync(path.join(s.dir, 'outbox', name), JSON.stringify(op));
};
put.n = 1700000000000;
const board = (text) => ({ op: 'needs_you', text, rows: [] });
const outboxLeft = (s) => fs.readdirSync(path.join(s.dir, 'outbox')).filter((n) => n !== 'failed');
const failedLeft = (s) => { try { return fs.readdirSync(path.join(s.dir, 'outbox', 'failed')); } catch { return []; } };
// The channel holds the old status card (and, with `withBoard`, S4 b's Needs-you message); state names both.
async function seeded({ withBoard = false, ...opts } = {}) {
  const s = setup(opts);
  const ch = await s.client.channels.fetch('C1');
  const card = await ch.send({ content: 'old card' });
  const needs = withBoard ? await ch.send({ content: 'old needs you' }) : null;
  fs.writeFileSync(path.join(s.dir, 'bridge-state.json'),
    JSON.stringify({ card_message_id: card.id, card_pinned: true, threads: { a: 'T1' }, ...(needs ? { needs_you_msg: needs.id } : {}) }));
  const logs = [];
  const bridge = createBridge({ dir: s.dir, client: s.client, log: (l) => logs.push(l), now: () => s.clock.t, sleep: async () => {} });
  s.client.calls.length = 0;
  return { ...s, bridge, logs, card, needs };
}
const did = (s, method) => s.client.callsOf(method).map((c) => c.target);

test('the first board draw deletes the old status card and forgets its id', async () => {
  const s = await seeded();
  put(s, board('board v1'));
  await s.bridge.tick();
  const id = s.st().needs_you_msg;
  assert.ok(id);
  assert.deepStrictEqual([did(s, 'send'), did(s, 'pin'), did(s, 'delete')], [['C1'], [id], [s.card.id]]);
  const order = s.client.calls.map((c) => c.method).filter((m) => ['send', 'pin', 'delete'].includes(m));
  assert.deepStrictEqual(order, ['send', 'pin', 'delete']);
  assert.deepStrictEqual([s.st().card_message_id, 'card_pinned' in s.st(), s.st().threads], [null, false, { a: 'T1' }]);
  assert.deepStrictEqual([outboxLeft(s), failedLeft(s)], [[], []]);
});

test('with S4 b\'s message already there the board edits it, deletes the card and keeps needs_you_msg', async () => {
  const s = await seeded({ withBoard: true });
  put(s, board('board v1'));
  await s.bridge.tick();
  assert.deepStrictEqual([did(s, 'send'), did(s, 'edit'), did(s, 'delete')], [[], [s.needs.id], [s.card.id]]);
  assert.deepStrictEqual([s.st().needs_you_msg, s.st().card_message_id], [s.needs.id, null]);
});

test('the second draw deletes nothing', async () => {
  const s = await seeded();
  put(s, board('v1'));
  await s.bridge.tick();
  put(s, board('v2'));
  await s.bridge.tick();
  assert.deepStrictEqual([did(s, 'edit').length, did(s, 'delete').length], [1, 1]);
});

test('an old card that is already gone is forgotten without a log line', async () => {
  const s = await seeded();
  s.card.deleted = true;
  put(s, board('v1'));
  await s.bridge.tick();
  assert.strictEqual(s.st().card_message_id, null);
  assert.deepStrictEqual([s.logs, failedLeft(s)], [[], []]);
});

test('a board edit that finds its message gone makes a new one and still deletes the card', async () => {
  const s = await seeded({ withBoard: true });
  s.needs.deleted = true;
  put(s, board('v1'));
  await s.bridge.tick();
  assert.notStrictEqual(s.st().needs_you_msg, s.needs.id);
  assert.deepStrictEqual([did(s, 'send'), did(s, 'delete'), s.st().card_message_id], [['C1'], [s.card.id], null]);
});

test('a card delete that fails keeps the id, is tried again on the next draw and logged once', async () => {
  const s = await seeded();
  s.client.failNext('delete', { status: 403, code: 50013, message: 'Missing Permissions' }, 2);
  for (const text of ['v1', 'v2']) {
    put(s, board(text));
    await s.bridge.tick();
    assert.strictEqual(s.st().card_message_id, s.card.id, text);
  }
  assert.strictEqual(s.logs.filter((l) => l.startsWith('old card delete failed')).length, 1, s.logs.join('|'));
  assert.deepStrictEqual(failedLeft(s), []);
  put(s, board('v3'));
  await s.bridge.tick();
  assert.deepStrictEqual([did(s, 'delete').length, s.st().card_message_id], [3, null]);
});

test('no board, no delete: a board send that fails keeps the old card', async () => {
  const s = await seeded();
  s.client.failNext('send', { status: 403, message: 'Missing Access' });
  put(s, board('v1'));
  await s.bridge.tick();
  assert.deepStrictEqual([did(s, 'delete'), s.st().card_message_id], [[], s.card.id]);
});

test('a board over 2000 characters is cut, and its edit pings nobody', async () => {
  const s = await seeded({ withBoard: true });
  put(s, board('x'.repeat(2500)));
  await s.bridge.tick();
  const [edit] = s.client.callsOf('edit');
  assert.deepStrictEqual([edit.payload.content.length, edit.payload.allowedMentions], [2000, { parse: [] }]);
});

test('a card op in project mode sends nothing', async () => {
  const s = await seeded();
  put(s, { op: 'card', text: 'status' });
  await s.bridge.tick();
  put(s, { op: 'card', text: 'status again' });
  await s.bridge.tick();
  assert.deepStrictEqual(s.client.calls, []);
  assert.deepStrictEqual([outboxLeft(s), failedLeft(s), s.logs, s.st().card_message_id], [[], [], [], s.card.id]);
});

test('a card op in ops mode still creates and edits', async () => {
  const s = setup();
  fs.writeFileSync(path.join(s.dir, 'bridge.json'), JSON.stringify({ command_center: 'C1', user: 'U1' }));
  const bridge = createBridge({ dir: s.dir, client: s.client, ops: true, log: () => {}, now: () => s.clock.t, sleep: async () => {} });
  put(s, { op: 'card', text: 'v1' });
  await bridge.tick();
  const id = s.st().card_message_id;
  assert.ok(id);
  s.clock.t += 31000;
  put(s, { op: 'card', text: 'v2' });
  await bridge.tick();
  assert.deepStrictEqual([did(s, 'send'), did(s, 'edit'), did(s, 'delete')], [['C1'], [id], []]);
});

test('an ops bridge keeps its status card when it draws a needs_you op', async () => {
  const s = setup();
  fs.writeFileSync(path.join(s.dir, 'bridge.json'), JSON.stringify({ command_center: 'C1', user: 'U1' }));
  const bridge = createBridge({ dir: s.dir, client: s.client, ops: true, log: () => {}, now: () => s.clock.t, sleep: async () => {} });
  put(s, { op: 'card', text: 'v1' });
  await bridge.tick();
  const id = s.st().card_message_id;
  put(s, board('v1'));
  await bridge.tick();
  assert.deepStrictEqual([did(s, 'delete'), s.st().card_message_id], [[], id]);
});

// ---- a project with no engine gets no needs_you op: the old card goes when the client is ready ----
test('ready with no board deletes the old status card and forgets its id', async () => {
  const s = await seeded();
  await s.bridge.onReady();
  assert.deepStrictEqual([did(s, 'delete'), s.st().card_message_id, 'card_pinned' in s.st()], [[s.card.id], null, false]);
});

test('ready with a board keeps the old card for the draw to delete', async () => {
  const s = await seeded({ withBoard: true });
  await s.bridge.onReady();
  assert.deepStrictEqual([did(s, 'delete'), s.st().card_message_id], [[], s.card.id]);
});

test('ready in ops mode keeps the status card', async () => {
  const s = setup();
  fs.writeFileSync(path.join(s.dir, 'bridge.json'), JSON.stringify({ command_center: 'C1', user: 'U1' }));
  fs.writeFileSync(path.join(s.dir, 'bridge-state.json'), JSON.stringify({ card_message_id: 'm77' }));
  const bridge = createBridge({ dir: s.dir, client: s.client, ops: true, log: () => {}, now: () => s.clock.t, sleep: async () => {} });
  await bridge.onReady();
  assert.deepStrictEqual([did(s, 'delete'), s.st().card_message_id], [[], 'm77']);
});

test('ready forgets an old card that is already gone, without a log line about it', async () => {
  const s = await seeded();
  s.card.deleted = true;
  await s.bridge.onReady();
  assert.deepStrictEqual([s.st().card_message_id, s.logs.filter((l) => l.startsWith('old card'))], [null, []]);
});

test('ready keeps the id of a card it cannot delete and logs that once', async () => {
  const s = await seeded();
  s.client.failNext('delete', { status: 403, code: 50013, message: 'Missing Permissions' }, 2);
  await s.bridge.onReady();
  await s.bridge.onReady();
  assert.deepStrictEqual([did(s, 'delete').length, s.st().card_message_id], [2, s.card.id]);
  assert.strictEqual(s.logs.filter((l) => l.startsWith('old card delete failed')).length, 1, s.logs.join('|'));
});

// ---- `status`: a repost puts a fresh board at the bottom of the channel ----
const repost = (text, extra = {}) => ({ ...board(text), repost: true, ...extra });
const STAYS = "couldn't pin the board; the old one stays";
// A home channel with S4 b's board (withBoard, default), no old status card, and a recorder of every attached file.
async function reposting({ withBoard = true, onSleep } = {}) {
  const s = setup();
  const ch = await s.client.channels.fetch('C1');
  const needs = withBoard ? await ch.send({ content: 'old board' }) : null;
  fs.writeFileSync(path.join(s.dir, 'bridge-state.json'), JSON.stringify(needs ? { needs_you_msg: needs.id } : {}));
  const attached = [];
  const send = ch.send;
  ch.send = async (p) => { for (const f of p.files || []) attached.push({ file: f, name: path.basename(f), body: fs.readFileSync(f, 'utf8') }); return send(p); };
  const logs = []; const sleeps = [];
  const sleep = async (ms) => { sleeps.push(ms); if (onSleep) onSleep(s); };
  const bridge = createBridge({ dir: s.dir, client: s.client, log: (l) => logs.push(l), now: () => s.clock.t, sleep });
  s.client.calls.length = 0;
  return { ...s, bridge, ch, needs, logs, sleeps, attached };
}
const draw = async (s, op) => { put(s, op); await s.bridge.tick(); };
const lines = (s) => s.client.callsOf('send').map((c) => c.payload.content);
const alive = (s) => [...s.client.messages.values()].filter((m) => !m.deleted && m.content.startsWith('board')).map((m) => m.id);
const tmpLeft = (s) => { try { return fs.readdirSync(path.join(s.dir, 'tmp')); } catch { return []; } };

test('a repost sends, pins, records, then unpins and deletes the old board', async () => {
  const s = await reposting();
  let recorded;
  const del = s.needs.delete;
  s.needs.delete = async () => { recorded = s.st().needs_you_msg; return del(); };
  await draw(s, repost('board v2', { rows: [[{ label: 'A', custom_id: 'ab:desk:q1:opt:0' }]] }));
  const id = s.st().needs_you_msg;
  assert.notStrictEqual(id, s.needs.id);
  const order = s.client.calls.filter((c) => ['send', 'pin', 'unpin', 'delete'].includes(c.method)).map((c) => `${c.method} ${c.target}`);
  assert.deepStrictEqual(order, ['send C1', `pin ${id}`, `unpin ${s.needs.id}`, `delete ${s.needs.id}`, `delete ${id}.notice`]);
  assert.strictEqual(recorded, id);
  const [sent] = s.client.callsOf('send');
  assert.deepStrictEqual([sent.payload.allowedMentions, sent.payload.components.length, sent.payload.files], [{ parse: [] }, 1, undefined]);
  assert.deepStrictEqual([s.client.callsOf('edit'), s.logs, failedLeft(s), s.sleeps], [[], [], [], []]);
});

test('the pin notice is deleted and a stranger\'s message in the same window is not', async () => {
  const s = await reposting();
  const other = (id, type, ref, author) => ({ id, type, reference: ref ? { messageId: ref } : null, author: { id: author }, delete: async () => { s.client.calls.push({ method: 'delete', target: id }); } });
  s.ch.history = [other('z1', 0, null, 'U9'), other('z2', 6, 'm999', 'U9'), other('z3', 0, null, 'BOT')];
  const pinned = s.client._pinNotice.bind(s.client);
  s.client._pinNotice = (m) => { pinned(m); s.ch.history.push(other('z4', 19, m.id, 'BOT')); };
  await draw(s, repost('board v2'));
  const id = s.st().needs_you_msg;
  assert.deepStrictEqual(did(s, 'delete'), [s.needs.id, `${id}.notice`]);
  assert.deepStrictEqual(s.client.callsOf('fetchMessages').map((c) => c.target), [{ after: id, limit: 5 }]);
});

test('a pin notice that arrives late is looked for once more', async () => {
  const s = await reposting({ onSleep: (x) => x.client.flushNotices() });
  s.client.pinNotice = 'late';
  await draw(s, repost('board v2'));
  assert.deepStrictEqual(did(s, 'delete'), [s.needs.id, `${s.st().needs_you_msg}.notice`]);
  assert.deepStrictEqual([s.sleeps, s.client.callsOf('fetchMessages').length], [[1000], 2]);
});

test('a pin notice that never arrives is given up without a log line', async () => {
  const s = await reposting();
  s.client.pinNotice = 'never';
  await draw(s, repost('board v2'));
  assert.deepStrictEqual([s.sleeps, s.client.callsOf('fetchMessages').length, did(s, 'delete'), s.logs], [[1000], 2, [s.needs.id], []]);
});

test('a failed pin deletes the new message and keeps the old board', async () => {
  const s = await reposting();
  s.client.failNext('pin', { status: 403, code: 30003, message: 'Maximum number of pins reached' }, 2);
  await draw(s, repost('board v2', { rows: [[{ label: 'A', custom_id: 'ab:desk:q1:opt:0' }]] }));
  const made = s.client.callsOf('pin')[0].target;
  assert.deepStrictEqual([did(s, 'delete'), did(s, 'edit'), s.st().needs_you_msg], [[made], [s.needs.id], s.needs.id]);
  assert.deepStrictEqual([s.needs.content, s.needs.payload.components.length, lines(s)], ['board v2', 1, ['board v2', STAYS]]);
  assert.deepStrictEqual([s.client.callsOf('unpin'), s.client.callsOf('fetchMessages'), failedLeft(s), outboxLeft(s)], [[], [], [], []]);
  await draw(s, repost('board v3'));
  assert.strictEqual(s.logs.filter((l) => l.startsWith('pin failed')).length, 1, s.logs.join('|'));
});

test('a failed pin whose message cannot be deleted keeps the old id and logs once', async () => {
  const s = await reposting();
  s.client.failNext('pin', { status: 403, message: 'Missing Permissions' }, 2);
  s.client.failNext('delete', { status: 403, message: 'Missing Permissions' }, 2);
  await draw(s, repost('board v2'));
  await draw(s, repost('board v3'));
  assert.deepStrictEqual([s.st().needs_you_msg, s.needs.content, failedLeft(s)], [s.needs.id, 'board v3', []]);
  assert.strictEqual(s.logs.filter((l) => l.startsWith('unpinned board delete failed')).length, 1, s.logs.join('|'));
});

test('a failed pin with no old board keeps the new one', async () => {
  const s = await reposting({ withBoard: false });
  s.client.failNext('pin', { status: 403, message: 'Missing Permissions' });
  await draw(s, repost('board v2'));
  assert.deepStrictEqual([did(s, 'delete'), lines(s), alive(s)], [[], ['board v2'], [s.st().needs_you_msg]]);
});

test('a repost processed twice leaves one board', async () => {
  const s = await reposting();
  await draw(s, repost('board v2'));
  await draw(s, repost('board v2'));
  assert.deepStrictEqual(alive(s), [s.st().needs_you_msg]);
});

test('a repost with no old board sends and pins only', async () => {
  const s = await reposting({ withBoard: false });
  await draw(s, repost('board v2'));
  const id = s.st().needs_you_msg;
  assert.deepStrictEqual([did(s, 'send'), did(s, 'pin'), did(s, 'unpin'), did(s, 'delete')], [['C1'], [id], [], [`${id}.notice`]]);
});

test('a missing old message does not fail it', async () => {
  const s = await reposting();
  s.needs.deleted = true;
  await draw(s, repost('board v2'));
  assert.deepStrictEqual([s.logs, failedLeft(s), alive(s)], [[], [], [s.st().needs_you_msg]]);
});

test('an old board or notice it may not delete is logged once each and the repost stands', async () => {
  const s = await reposting();
  const denied = { status: 403, code: 50013, message: 'Missing Permissions' };
  s.client.failNext('unpin', denied, 2);
  s.client.failNext('delete', denied);
  s.client.failNext('deleteNotice', denied, 2);
  await draw(s, repost('board v2'));
  const second = s.st().needs_you_msg;
  assert.notStrictEqual(second, s.needs.id);
  s.client.failNext('delete', denied);
  await draw(s, repost('board v3'));
  assert.notStrictEqual(s.st().needs_you_msg, second);
  assert.deepStrictEqual([failedLeft(s), lines(s)], [[], ['board v2', 'board v3']]);
  for (const what of ['old board delete failed', 'pin notice delete failed']) assert.strictEqual(s.logs.filter((l) => l.startsWith(what)).length, 1, s.logs.join('|'));
});

test('an unpin that fails still lets the old board be deleted', async () => {
  const s = await reposting();
  s.client.failNext('unpin', { status: 403, message: 'Missing Permissions' });
  await draw(s, repost('board v2'));
  assert.deepStrictEqual([s.needs.deleted, s.logs], [true, []]);
});

test('a repost still deletes the old status card', async () => {
  const s = await reposting();
  const card = await s.ch.send({ content: 'old card' });
  fs.writeFileSync(path.join(s.dir, 'bridge-state.json'), JSON.stringify({ needs_you_msg: s.needs.id, card_message_id: card.id }));
  const bridge = createBridge({ dir: s.dir, client: s.client, log: () => {}, now: () => s.clock.t, sleep: async () => {} });
  put(s, repost('board v2'));
  await bridge.tick();
  assert.deepStrictEqual([card.deleted, s.st().card_message_id], [true, null]);
});

test('full text is attached as board.md', async () => {
  const s = await reposting();
  await draw(s, repost('board v2', { full: 'board v2 and every line behind it' }));
  assert.deepStrictEqual(s.attached.map((a) => [a.name, a.body]), [['board.md', 'board v2 and every line behind it']]);
  assert.deepStrictEqual([fs.existsSync(s.attached[0].file), tmpLeft(s)], [false, []]);
});

test('a full that is not longer than the text sends no attachment', async () => {
  const s = await reposting();
  await draw(s, repost('board v2', { full: 'board v2' }));
  await draw(s, repost('board v3'));
  assert.deepStrictEqual([s.attached, tmpLeft(s)], [[], []]);
});

test('the attached file is removed when the send fails', async () => {
  const s = await reposting();
  s.client.failNext('send', { status: 403, message: 'Missing Access' });
  await draw(s, repost('board v2', { full: 'board v2 and much more behind it' }));
  assert.deepStrictEqual([s.attached.length, tmpLeft(s), s.st().needs_you_msg, failedLeft(s).length], [1, [], s.needs.id, 2]);
});

test('an op without repost edits in place and attaches nothing', async () => {
  const s = await reposting();
  await draw(s, { ...board('board v2'), full: 'board v2 and much more behind it' });
  assert.deepStrictEqual([did(s, 'send'), did(s, 'edit'), s.attached], [[], [s.needs.id], []]);
});

test('a failed pin never says the old board stays when it was already deleted by hand', async () => {
  const s = await reposting();
  s.needs.deleted = true;
  s.client.failNext('pin', { status: 403, message: 'Missing Permissions' }, 2);
  await draw(s, repost('board v2'));
  assert.deepStrictEqual([lines(s), alive(s)], [['board v2', 'board v2'], [s.st().needs_you_msg]]);
});

test('board.md shows jump links and local times, never the board\'s tokens or time codes', async () => {
  const s = await reposting();
  s.clock.t = new Date(2026, 11, 22, 15, 30).getTime();
  fs.writeFileSync(path.join(s.dir, 'bridge-state.json'), JSON.stringify({ needs_you_msg: s.needs.id, desk_msgs: { 900: 'c1' } }));
  const bridge = createBridge({ dir: s.dir, client: s.client, log: () => {}, now: () => s.clock.t, sleep: async () => {} });
  const today = Math.floor(new Date(2026, 11, 22, 14, 5).getTime() / 1000);
  const older = Math.floor(new Date(2026, 11, 20, 9, 7).getTime() / 1000);
  const filler = 'done: a spec that ended\n'.repeat(100);
  put(s, repost('board v2 {{c1}}', { full: `1. a: ok? · <t:${today}:R> {{c1}}\n2. b: go? · <t:${older}:R> {{c2}}\n${filler}last line` }));
  await bridge.tick();
  const link = 'https://discord.com/channels/G1/C1/900';
  assert.deepStrictEqual(s.attached.map((a) => a.body), [`1. a: ok? · since 14:05 <${link}>\n2. b: go? · since 2026-12-20 09:07\n${filler}last line`]);
  assert.deepStrictEqual(lines(s), [`board v2 <${link}>`]);
});

// ---- queued boards: only the newest is drawn ----
const queue = (s, ops) => { for (const op of ops) put(s, op); };
const boards = (n) => Array.from({ length: n }, (_, i) => board(`board v${i + 1}`));

test('60 queued boards end in one draw', async () => {
  const s = await reposting();
  queue(s, boards(60));
  await s.bridge.tick();
  assert.deepStrictEqual(s.client.callsOf('edit').map((c) => c.payload.content), ['board v60']);
  assert.deepStrictEqual([did(s, 'send'), outboxLeft(s), failedLeft(s)], [[], [], []]);
});

test('a repost among 60 queued boards still reposts, once, with the newest text', async () => {
  const s = await reposting();
  const ops = boards(60);
  ops[29] = repost('board v30');
  queue(s, ops);
  await s.bridge.tick();
  assert.deepStrictEqual([lines(s), did(s, 'pin').length, s.client.callsOf('edit'), s.needs.deleted], [['board v60'], 1, [], true]);
  assert.deepStrictEqual([outboxLeft(s), failedLeft(s)], [[], []]);
});

test('a carried repost is written to the newest op before the older one goes, so a shutdown keeps it', async () => {
  const s = await reposting();
  queue(s, [repost('board v1'), board('board v2')]);
  s.client.failNext('send', { status: 503, message: 'unavailable' }, 2);
  const bridge = createBridge({ dir: s.dir, client: s.client, log: () => {}, now: () => s.clock.t, sleep: async () => { bridge.close(); } });
  await bridge.tick();
  const left = outboxLeft(s);
  assert.deepStrictEqual(left.map((n) => JSON.parse(fs.readFileSync(path.join(s.dir, 'outbox', n), 'utf8'))), [repost('board v2')]);
});

test('the other ops keep their order around the dropped boards', async () => {
  const s = await reposting();
  const post = (text) => ({ op: 'post', text, tier: 'progress', mention_user: false });
  queue(s, [post('A'), board('board v1'), post('B'), board('board v2'), post('C')]);
  await s.bridge.tick();
  const seq = s.client.calls.filter((c) => ['send', 'edit'].includes(c.method)).map((c) => c.payload.content);
  assert.deepStrictEqual(seq, ['A', 'B', 'board v2', 'C']);
  assert.deepStrictEqual([outboxLeft(s), failedLeft(s)], [[], []]);
});
