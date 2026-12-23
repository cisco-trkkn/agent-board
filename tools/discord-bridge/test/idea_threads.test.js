'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createBridge } = require('../bridge');
const deskLib = require('../lib/desk');
const stateLib = require('../lib/state');
const { FakeClient } = require('./fake-client');

const bases = [];
test.after(() => { for (const b of bases) fs.rmSync(b, { recursive: true, force: true }); });

let seq = 0;
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

// <base>/discord/p, a fake client and a fake desk; start() makes a bridge on the same dir (a restart).
function setup() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'dbidea-'));
  bases.push(base);
  const dir = path.join(base, 'discord', 'p');
  fs.mkdirSync(path.join(dir, 'outbox'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'bridge.json'), JSON.stringify({ channel: 'C1', user: 'U1' }));
  fs.writeFileSync(path.join(dir, '.env'), 'DISCORD_BOT_TOKEN=T.x.y\n');
  const client = new FakeClient({ guildId: 'G1' });
  const rows = []; const logs = []; const fails = [];
  const desk = { feedFile: deskLib.feedFile(dir), start: async () => {}, add: async (r) => { const f = fails.shift(); if (f) throw f; rows.push(r); return { running: true }; } };
  const start = () => createBridge({ dir, client, log: (l) => logs.push(l), now: () => 1700000000000, sleep: async () => {}, desk });
  const put = (op) => fs.writeFileSync(path.join(dir, 'outbox', `${String(1700000000000 + ++seq).padStart(13, '0')}-x.json`), JSON.stringify(op));
  const outboxFiles = () => fs.readdirSync(path.join(dir, 'outbox')).filter((n) => n.endsWith('.json'));
  const failed = () => { try { return fs.readdirSync(path.join(dir, 'outbox', 'failed')); } catch { return []; } };
  const ideas = () => readJson(path.join(dir, 'idea-threads.json'));
  const st = () => readJson(path.join(dir, 'bridge-state.json'));
  const sends = () => client.callsOf('send').map((c) => [c.target, c.payload.content]);
  return { base, dir, client, rows, logs, fails, start, put, outboxFiles, failed, ideas, st, sends };
}

const open = (extra = {}) => ({ op: 'idea_thread', key: 'idea:faster-board', title: 'faster board startup', home_text: 'Opened the thread "faster board startup" (1 of 3 active)', ...extra });
const row = (kind, id, key = 'idea:faster-board') => ({ source: 'bridge', kind: `thread_${kind}`, source_id: `${kind}:${id}`, payload: { thread_key: key, thread_id: id } });

// A bridge with one open idea thread; the calls and rows of opening it are cleared.
async function opened() {
  const s = setup();
  s.bridge = s.start();
  s.put(open());
  await s.bridge.tick();
  s.id = s.st().threads['idea:faster-board'];
  s.client.calls.length = 0; s.rows.length = 0;
  return s;
}

test('KEY_RE is the engine store KEY_RE', () => {
  assert.strictEqual(require('../lib/idea').KEY_RE.source, require('../../../engine/lib/threads/store').KEY_RE.source);
});

test('a new thread: created, both files written, Session starting, the home line, then thread_opened', async () => {
  const s = setup();
  const seen = [];
  const bridge = s.start();
  const ch = await s.client.channels.fetch('C1');
  const create = ch.threads.create;
  ch.threads.create = async (o) => {
    const t = await create(o);
    const send = t.send;
    t.send = async (p) => { seen.push({ text: p.content, ideas: s.ideas(), state: s.st().threads, rows: s.rows.length }); return send(p); };
    return t;
  };
  const sendHome = ch.send;
  ch.send = async (p) => { seen.push({ text: p.content, rows: s.rows.length }); return sendHome(p); };
  s.put(open());
  await bridge.tick();
  const id = s.st().threads['idea:faster-board'];
  assert.deepStrictEqual(s.client.callsOf('createThread').map((c) => [c.target, c.payload.name]), [['C1', 'faster board startup']]);
  assert.deepStrictEqual(seen, [
    { text: 'Session starting', ideas: { [id]: 'idea:faster-board' }, state: { 'idea:faster-board': id }, rows: 0 },
    { text: 'Opened the thread "faster board startup" (1 of 3 active)', rows: 0 },
  ]);
  assert.deepStrictEqual(s.rows, [row('opened', id)]);
  assert.deepStrictEqual(s.outboxFiles(), []);
});

test('the op again for a known key creates and sends nothing, and sends thread_opened again', async () => {
  const s = await opened();
  s.put(open());
  await s.bridge.tick();
  assert.deepStrictEqual(s.client.callsOf('createThread'), []);
  assert.deepStrictEqual(s.sends(), []);
  assert.deepStrictEqual(s.rows, [row('opened', s.id)]);
});

test('a send that fails after the thread was created is finished by the retry, with one thread', async () => {
  const s = setup();
  const bridge = s.start();
  s.client.failNext('send', { status: 503 });
  s.put(open());
  await bridge.tick();
  assert.strictEqual(s.client.callsOf('createThread').length, 1);
  const id = s.st().threads['idea:faster-board'];
  assert.deepStrictEqual(s.sends().slice(1), [[id, 'Session starting'], ['C1', 'Opened the thread "faster board startup" (1 of 3 active)']]);
  assert.deepStrictEqual(s.rows, [row('opened', id)]);
});

test('a crash between creation and the state write leaves one unused thread; the repeated op works', async (t) => {
  const s = setup();
  const first = s.start();
  const write = stateLib.write;
  t.after(() => { stateLib.write = write; });
  const ch = await s.client.channels.fetch('C1');
  const create = ch.threads.create;
  let dead = false;
  ch.threads.create = async (o) => { const th = await create(o); if (!s.client.callsOf('createThread')[1]) dead = true; return th; };
  stateLib.write = (...a) => { if (dead) throw new Error('crash'); return write(...a); };
  s.put(open());
  await assert.rejects(first.tick(), /crash/); // the process stops here: the op file stays or fails
  assert.strictEqual(s.client.callsOf('createThread').length, 1);
  assert.deepStrictEqual(s.sends(), []);
  dead = false;
  s.put(open());
  await s.start().tick();
  assert.strictEqual(s.client.callsOf('createThread').length, 2);
  const id = s.st().threads['idea:faster-board'];
  assert.deepStrictEqual(s.ideas(), { [id]: 'idea:faster-board' });
  assert.deepStrictEqual(s.rows, [row('opened', id)]);
});

test('a thread_opened row that inbox-add fails to take is sent on a later tick', async () => {
  const s = setup();
  const bridge = s.start();
  s.fails.push(new Error('inbox-add exit 1: busy'));
  s.put(open());
  await bridge.tick();
  const id = s.st().threads['idea:faster-board'];
  await bridge.tick();
  await bridge.tick();
  assert.deepStrictEqual(s.rows, [row('opened', id)]);
});

test('a row the engine refuses (exit 2) is dropped, not sent again', async () => {
  const s = setup();
  const bridge = s.start();
  s.fails.push(Object.assign(new Error('inbox-add exit 2: bad row'), { rc: 2 }));
  s.put(open());
  await bridge.tick();
  await bridge.tick();
  assert.deepStrictEqual(s.rows, []);
  assert.deepStrictEqual(s.st().idea_rows, []);
});

test('a post for an idea key with no thread is dropped with a log line; another key falls back home', async () => {
  const s = setup();
  const bridge = s.start();
  s.put({ op: 'post', thread_key: 'idea:gone', text: 'for the thinker', mention_user: true });
  s.put({ op: 'post', thread_key: 'spec-a', text: 'progress' });
  await bridge.tick();
  assert.deepStrictEqual(s.sends(), [['C1', 'progress (thread spec-a missing)']]);
  assert.ok(s.logs.some((l) => l.includes('idea:gone') && l.includes('dropped')), s.logs.join('\n'));
  assert.deepStrictEqual(s.outboxFiles(), []);
  assert.deepStrictEqual(s.failed(), []);
});

test('a send to an archived thread unarchives it and runs once more', async () => {
  const s = await opened();
  s.client.chans.get(s.id).archived = true;
  s.put({ op: 'post', thread_key: 'idea:faster-board', text: 'hello' });
  await s.bridge.tick();
  assert.deepStrictEqual(s.client.callsOf('setArchived').map((c) => [c.target, c.payload]), [[s.id, false]]);
  assert.deepStrictEqual(s.sends(), [[s.id, 'hello'], [s.id, 'hello']]);
  assert.deepStrictEqual(s.failed(), []);
});

test('a send that still fails as archived after one unarchive fails the op', async () => {
  const s = await opened();
  s.client.failNext('send', { status: 400, code: 50083 }, 2);
  s.put({ op: 'post', thread_key: 'idea:faster-board', text: 'hello' });
  await s.bridge.tick();
  assert.strictEqual(s.client.callsOf('send').length, 2);
  assert.strictEqual(s.failed().length, 2);
});

test('an edit of a post in an archived thread unarchives it and runs once more', async () => {
  const s = await opened();
  s.put({ op: 'post', thread_key: 'idea:faster-board', key: 'k1', text: 'one' });
  await s.bridge.tick();
  s.client.chans.get(s.id).archived = true;
  s.put({ op: 'edit', key: 'k1', text: 'two' });
  await s.bridge.tick();
  assert.deepStrictEqual(s.client.callsOf('edit').map((c) => c.payload.content), ['two', 'two']);
  assert.deepStrictEqual(s.client.callsOf('setArchived').map((c) => c.payload), [false]);
  assert.deepStrictEqual(s.failed(), []);
});

async function assertGone(s) {
  assert.deepStrictEqual(s.rows, [row('deleted', s.id)]);
  assert.deepStrictEqual(s.ideas(), {});
  assert.deepStrictEqual(s.st().threads, {});
  assert.deepStrictEqual(s.failed(), []);
}

test('unknown channel on a send: one thread_deleted row, the id leaves both files, nothing goes home', async () => {
  const s = await opened();
  s.client.deleteThread(s.id, { emit: false });
  s.put({ op: 'post', thread_key: 'idea:faster-board', text: 'one' });
  s.put({ op: 'post', thread_key: 'idea:faster-board', text: 'two' });
  await s.bridge.tick();
  assert.deepStrictEqual(s.sends().filter(([t]) => t === 'C1'), []);
  await assertGone(s);
});

test('threadDelete: one thread_deleted row and the id leaves both files; a repeat adds nothing', async () => {
  const s = await opened();
  s.bridge.attach();
  s.client.deleteThread(s.id);
  s.client.emit('threadDelete', { id: s.id });
  s.client.emit('threadDelete', { id: 'not-ours' });
  await new Promise((r) => setImmediate(r));
  await s.bridge.tick();
  await assertGone(s);
});

test('at start the bridge rewrites idea-threads.json from its state', () => {
  const s = setup();
  fs.writeFileSync(path.join(s.dir, 'bridge-state.json'), JSON.stringify({ threads: { 'idea:a': 't1', 'spec-b': 't2' } }));
  fs.writeFileSync(path.join(s.dir, 'idea-threads.json'), JSON.stringify({ stale: 'idea:old' }));
  s.start();
  assert.deepStrictEqual(s.ideas(), { t1: 'idea:a' });
  assert.deepStrictEqual(fs.readdirSync(s.dir).filter((n) => n.endsWith('.tmp')), []);
});

test('keyOf names the idea thread of a channel id only', () => {
  const { keyOf } = require('../lib/idea');
  const st = { threads: { 'idea:a': 't1', 'spec-b': 't2' } };
  assert.deepStrictEqual([keyOf(st, 't1'), keyOf(st, 't2'), keyOf(st, 'C1')], ['idea:a', null, null]);
});

test('desk add passes a row kind as --kind and reports the exit code of a refusal', async () => {
  const calls = [];
  let rc = 0;
  const spawn = (cmd, args) => {
    const ch = new EventEmitter();
    ch.stdout = new EventEmitter(); ch.stderr = new EventEmitter();
    ch.stdin = { end: (input) => { calls.push({ args, input }); setImmediate(() => ch.emit('close', rc)); } };
    return ch;
  };
  const desk = deskLib.real({ dir: '/s/discord/p', tmuxCtl: 'tmux-ctl', spawn });
  await desk.add(row('opened', 't1'));
  assert.deepStrictEqual(calls[0].args, ['engine', 'inbox-add', '--project', 'p', '--source', 'bridge', '--source-id', 'opened:t1', '--kind', 'thread_opened']);
  assert.deepStrictEqual(JSON.parse(calls[0].input), { thread_key: 'idea:faster-board', thread_id: 't1' });
  rc = 2;
  await assert.rejects(desk.add(row('opened', 't1')), (e) => e.rc === 2);
});

test('a thread deleted while it is being opened gets thread_deleted only, no thread_opened', async () => {
  const s = setup();
  const bridge = s.start();
  bridge.attach();
  const ch = await s.client.channels.fetch('C1');
  const send = ch.send;
  let id;
  ch.send = async (p) => { id = s.st().threads['idea:faster-board']; s.client.deleteThread(id); return send(p); };
  s.put(open());
  await bridge.tick();
  assert.deepStrictEqual(s.rows, [row('deleted', id)]);
  assert.deepStrictEqual(s.ideas(), {});
});
