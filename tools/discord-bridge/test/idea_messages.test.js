'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { createBridge, fetchBytes } = require('../bridge');
const deskLib = require('../lib/desk');
const { FakeClient, fakeMessage, fakeInteraction } = require('./fake-client');

const bases = [];
const env0 = { TC_STATE: process.env.TC_STATE, HOME: process.env.HOME, TC_ENGINE_DIR: process.env.TC_ENGINE_DIR };
test.after(() => {
  for (const [k, v] of Object.entries(env0)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  for (const b of bases) fs.rmSync(b, { recursive: true, force: true });
});

const KEY = 'idea:faster-board';
const T0 = 1700000000000;
const sf = (ms) => String((BigInt(ms) - 1420070400000n) << 22n); // a Discord snowflake for a time
const MB = 1024 * 1024;
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

// <base>/discord/p, a fake client, a fake desk and a fake download; TC_STATE is <base>, so the thread folder is under it.
async function setup({ keys = [KEY] } = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'dbimsg-'));
  bases.push(base);
  process.env.TC_STATE = base;
  const dir = path.join(base, 'discord', 'p');
  fs.mkdirSync(path.join(dir, 'outbox'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'bridge.json'), JSON.stringify({ channel: 'C1', user: 'U1' }));
  fs.writeFileSync(path.join(dir, '.env'), 'DISCORD_BOT_TOKEN=T.x.y\n');
  fs.writeFileSync(path.join(dir, 'access.json'), JSON.stringify({ allowFrom: ['U1'] }));
  const client = new FakeClient({ guildId: 'G1' });
  const rows = []; const logs = []; const order = []; const downloads = [];
  const clock = { t: T0 };
  const ctl = { fails: [], hold: null, running: true, startFails: null, started: 0 };
  const desk = {
    feedFile: deskLib.feedFile(dir),
    start: async () => { ctl.started++; if (ctl.startFails) throw new Error(ctl.startFails); },
    add: async (r) => {
      const f = ctl.fails.shift(); if (f) throw f;
      if (ctl.hold?.(r)) throw new Error('inbox-add exit 1: busy');
      rows.push(r); order.push(`row:${r.source_id}`);
      return { running: ctl.running };
    },
  };
  const files = { bytes: new Map(), failing: new Set() }; // url -> content
  const download = async (url) => {
    downloads.push(url);
    if (files.failing.has(url)) throw new Error('HTTP 404');
    return files.bytes.get(url) ?? Buffer.from(`bytes of ${url}`);
  };
  const start = () => createBridge({ dir, client, log: (l) => logs.push(l), now: () => clock.t, sleep: async () => {}, desk, download });
  const s = { base, dir, client, rows, logs, order, downloads, clock, ctl, files, start, threads: {} };
  s.bridge = start();
  for (const [n, key] of keys.entries()) {
    fs.writeFileSync(path.join(dir, 'outbox', `${String(T0 + n).padStart(13, '0')}-x.json`), JSON.stringify({ op: 'idea_thread', key, title: key.slice(5), home_text: `Opened ${key}` }));
  }
  await s.bridge.tick();
  const st = readJson(path.join(dir, 'bridge-state.json'));
  for (const key of keys) s.threads[key] = st.threads[key];
  s.id = s.threads[keys[0]];
  client.calls.length = 0; rows.length = 0; order.length = 0; logs.length = 0;
  s.st = () => readJson(path.join(dir, 'bridge-state.json'));
  s.filesDir = (key = KEY) => path.join(base, 'threads', 'p', key.slice(5), 'files');
  s.sends = (chan = s.id) => client.callsOf('send').filter((c) => c.target === chan).map((c) => c.payload);
  // a message of an idea thread; reacted ones record into order when the engine row exists
  s.msg = (o = {}) => {
    const m = fakeMessage({ id: sf(T0 + 1000), authorId: 'U1', content: 'hello', channelId: s.id, parentId: 'C1', createdTimestamp: T0 + 1000, ...o });
    if (m.author.id === 'BOT') m.author.bot = true;
    const react = m.react;
    m.react = async (e) => { order.push(`react:${m.id}:${e}`); return react(e); };
    return m;
  };
  return s;
}

const hasKeys = (o, keys) => keys.every((k) => Object.hasOwn(o, k));

test('a plain message gives one thread_message row, then the 📥 reaction', async () => {
  const s = await setup();
  const m = s.msg({ id: sf(T0 + 5000), content: '  how about a cache?  ', createdTimestamp: T0 + 5000 });
  await s.bridge.onMessage(m);
  assert.strictEqual(s.rows.length, 1);
  const r = s.rows[0];
  assert.deepStrictEqual({ ...r, payload: undefined }, { source: 'user', kind: 'thread_message', source_id: m.id, payload: undefined });
  assert.deepStrictEqual(r.payload, { thread_key: KEY, message_id: m.id, author_id: 'U1', text: 'how about a cache?', ts: (T0 + 5000) / 1000, files: [] });
  assert.strictEqual(typeof r.payload.ts, 'number');
  assert.deepStrictEqual(s.order, [`row:${m.id}`, `react:${m.id}:📥`], 'the reaction comes after the row is stored');
});

test('a message is never a home command, a source line or a missed event', async () => {
  const s = await setup();
  const m = s.msg({ content: 'source: https://example.com/feed' });
  await s.bridge.onMessage(m);
  await s.bridge.onMessage(s.msg({ id: sf(T0 + 2000), content: 'status' }));
  assert.deepStrictEqual(s.rows.map((r) => [r.kind, r.payload.text]), [['thread_message', 'source: https://example.com/feed'], ['thread_message', 'status']]);
  assert.deepStrictEqual(s.rows.map((r) => Object.hasOwn(r.payload, 'reply_card')), [false, false]);
  assert.strictEqual(fs.existsSync(path.join(s.dir, 'events')), false, 'no event of any type');
});

test('a message from anyone else, a bot or the system writes nothing and gets no reaction', async () => {
  const s = await setup();
  const ms = [
    s.msg({ id: sf(T0 + 1), authorId: 'U9' }),
    s.msg({ id: sf(T0 + 2), authorId: 'U1', authorBot: true }),
    s.msg({ id: sf(T0 + 3), authorId: 'BOT' }),
    s.msg({ id: sf(T0 + 4), type: 21, content: 'thread started' }),
    s.msg({ id: sf(T0 + 5), system: true }),
    s.msg({ id: sf(T0 + 6), content: '   ' }),
  ];
  for (const m of ms) await s.bridge.onMessage(m);
  assert.deepStrictEqual(s.rows, []);
  assert.deepStrictEqual(s.order, []);
  assert.deepStrictEqual(s.downloads, []);
});

test('a reply to an armed dialog keeps today\'s path: a reply event, no row', async () => {
  const s = await setup();
  const st = s.st(); st.reply_armed = { mA: 'ab:scout:reject:x' };
  fs.writeFileSync(path.join(s.dir, 'bridge-state.json'), JSON.stringify(st));
  const again = s.start();
  const m = s.msg({ reference: 'mA', content: 'too noisy' });
  await again.onMessage(m);
  assert.deepStrictEqual(s.rows, []);
  const evs = fs.readdirSync(path.join(s.dir, 'events')).map((f) => readJson(path.join(s.dir, 'events', f)));
  assert.deepStrictEqual(evs.map((e) => [e.type, e.text]), [['reply', 'too noisy']]);
});

test('a reply to a desk card carries reply_card', async () => {
  const s = await setup();
  const st = s.st(); st.desk_msgs = { mCard: 'c7' };
  fs.writeFileSync(path.join(s.dir, 'bridge-state.json'), JSON.stringify(st));
  await s.start().onMessage(s.msg({ reference: 'mCard', content: '1' }));
  assert.strictEqual(s.rows[0].payload.reply_card, 'c7');
});

test('attachments are saved as <message id>-<n>-<safe name>; the row names the real paths; an image alone is a message', async () => {
  const s = await setup();
  s.files.bytes.set('u/a', Buffer.from('PNG1'));
  s.files.bytes.set('u/b', Buffer.from('PDFPDF'));
  const m = s.msg({ content: '', attachments: [{ name: 'shot.png', size: 4, url: 'u/a' }, { name: 'my doc.pdf', size: 6, url: 'u/b' }] });
  await s.bridge.onMessage(m);
  const p = s.rows[0].payload;
  assert.strictEqual(p.text, '');
  const dirReal = fs.realpathSync.native(s.filesDir());
  assert.deepStrictEqual(p.files, [
    { name: 'shot.png', path: path.join(dirReal, `${m.id}-1-shot.png`), size: 4 },
    { name: 'my doc.pdf', path: path.join(dirReal, `${m.id}-2-my_doc.pdf`), size: 6 },
  ]);
  assert.strictEqual(fs.readFileSync(p.files[1].path, 'utf8'), 'PDFPDF');
  assert.deepStrictEqual(fs.readdirSync(s.filesDir()).sort(), [`${m.id}-1-shot.png`, `${m.id}-2-my_doc.pdf`]);
  assert.deepStrictEqual(s.order, [`row:${m.id}`, `react:${m.id}:📥`]);
});

test('hostile names stay inside files/: ../../x.png and a b/ü.png', async () => {
  const s = await setup();
  const m = s.msg({ content: 'see', attachments: [{ name: '../../x.png', size: 3, url: 'u/1' }, { name: 'a b/ü.png', size: 3, url: 'u/2' }, { name: '..', size: 3, url: 'u/3' }, { name: 'bad\nname\u0000.txt', size: 3, url: 'u/4' }] });
  await s.bridge.onMessage(m);
  const dirReal = fs.realpathSync.native(s.filesDir());
  const names = fs.readdirSync(s.filesDir());
  assert.strictEqual(names.length, 4);
  for (const n of names) assert.match(n, new RegExp(`^${m.id}-[1-4]-[A-Za-z0-9._-]+$`));
  for (const f of s.rows[0].payload.files) {
    assert.strictEqual(path.dirname(f.path), dirReal);
    assert.ok(fs.statSync(f.path).isFile());
    assert.doesNotMatch(f.name, /[\u0000-\u001f]/, 'a display name has no control characters');
  }
  assert.deepStrictEqual(fs.readdirSync(path.dirname(s.filesDir())).sort(), ['files'], 'nothing next to files/');
  assert.strictEqual(fs.existsSync(path.join(s.base, 'x.png')), false);
});

test('a failed or too large attachment is named in the text and the message goes through; at most 10 are saved', async () => {
  const s = await setup();
  s.files.failing.add('u/bad');
  const atts = [{ name: 'ok.txt', size: 2, url: 'u/ok' }, { name: 'gone.png', size: 2, url: 'u/bad' }, { name: 'huge.zip', size: 25 * MB + 1, url: 'u/huge' }];
  const m = s.msg({ content: 'look', attachments: atts });
  await s.bridge.onMessage(m);
  const p = s.rows[0].payload;
  assert.deepStrictEqual(p.files.map((f) => f.name), ['ok.txt']);
  assert.match(p.text, /^look\n/);
  assert.ok(p.text.includes('[attachment not saved: gone.png: HTTP 404]'), p.text);
  assert.ok(p.text.includes('[attachment not saved: huge.zip: larger than 25 MB]'), p.text);
  assert.ok(!s.downloads.includes('u/huge'), 'a too large file is not downloaded');
  assert.strictEqual(s.order.at(-1), `react:${m.id}:📥`);

  const many = Array.from({ length: 12 }, (_, n) => ({ name: `f${n}.txt`, size: 1, url: `u/m${n}` }));
  const m2 = s.msg({ id: sf(T0 + 9000), content: '', attachments: many });
  await s.bridge.onMessage(m2);
  const p2 = s.rows[1].payload;
  assert.strictEqual(p2.files.length, 10);
  assert.ok(p2.text.includes('[attachment not saved: f10.txt: more than 10 attachments]'), p2.text);
});

test('a download that returns more than 25 MB is refused too', async () => {
  const s = await setup();
  s.files.bytes.set('u/lie', Buffer.alloc(25 * MB + 1));
  await s.bridge.onMessage(s.msg({ content: 'x', attachments: [{ name: 'lie.bin', size: 10, url: 'u/lie' }] }));
  assert.deepStrictEqual(s.rows[0].payload.files, []);
  assert.ok(s.rows[0].payload.text.includes('[attachment not saved: lie.bin: larger than 25 MB]'));
  assert.deepStrictEqual(fs.existsSync(s.filesDir()) ? fs.readdirSync(s.filesDir()) : [], []);
});

test('a text over 4000 UTF-16 units is cut to fit and says so at the end', async () => {
  const s = await setup();
  await s.bridge.onMessage(s.msg({ content: '😀'.repeat(2500) }));
  const t = s.rows[0].payload.text;
  assert.ok(t.length <= 4000, `length ${t.length}`);
  assert.match(t, /\[message cut: it was longer than 4000 characters\]$/);
  assert.doesNotMatch(t, /[\uD800-\uDBFF](?![\uDC00-\uDFFF])/, 'no half of a surrogate pair');
  assert.doesNotMatch(t, /(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
  const exact = s.msg({ id: sf(T0 + 3000), content: 'a'.repeat(4000) });
  await s.bridge.onMessage(exact);
  assert.strictEqual(s.rows[1].payload.text, 'a'.repeat(4000), 'exactly 4000 is not cut');
});

test('a refusal is told in the thread in one line, once; the message is not retried and gets no 📥', async () => {
  const s = await setup();
  s.ctl.fails.push(Object.assign(new Error('inbox-add exit 2: engine: inbox-add: a message has a text or a file'), { rc: 2, refused: true }));
  const m = s.msg();
  await s.bridge.onMessage(m);
  await s.bridge.tick(); await s.bridge.tick();
  assert.deepStrictEqual(s.rows, []);
  assert.deepStrictEqual(s.order, []);
  const told = s.sends();
  assert.strictEqual(told.length, 1);
  assert.ok(!told[0].content.includes('\n'));
  assert.ok(told[0].content.includes('a message has a text or a file'), told[0].content);
  assert.deepStrictEqual(s.st().idea_msgs, []);
});

test('another failure is retried every tick and keeps its message; no 📥 until it is stored; the log says so', async () => {
  const s = await setup();
  s.ctl.fails.push(new Error('inbox-add exit 1: db busy'), new Error('inbox-add exit 1: db busy'));
  const m = s.msg();
  await s.bridge.onMessage(m);
  assert.deepStrictEqual(s.rows, []);
  assert.deepStrictEqual(s.order, []);
  assert.strictEqual(s.st().idea_msgs.length, 1, 'persisted');
  assert.ok(s.logs.some((l) => l.includes('waits') && l.includes(KEY)), s.logs.join('|'));
  await s.bridge.tick();
  await s.bridge.tick();
  assert.deepStrictEqual(s.order, [`row:${m.id}`, `react:${m.id}:📥`]);
  assert.deepStrictEqual(s.st().idea_msgs, []);
});

test('a message waiting when the bridge restarts is delivered by the next one, files included', async () => {
  const s = await setup();
  s.ctl.fails.push(new Error('inbox-add exit 1: busy'));
  const m = s.msg({ attachments: [{ name: 'a.txt', size: 5, url: 'u/a' }] });
  await s.bridge.onMessage(m);
  assert.deepStrictEqual(s.rows, []);
  s.downloads.length = 0;
  const again = s.start();
  await again.tick();
  assert.strictEqual(s.rows.length, 1);
  assert.deepStrictEqual(s.rows[0].payload.files.map((f) => path.basename(f.path)), [`${m.id}-1-a.txt`]);
  assert.deepStrictEqual(s.downloads, [], 'the file saved before the failure is not fetched again');
});

test('a stuck message holds back its own thread only, in order; other threads go on', async () => {
  const s = await setup({ keys: [KEY, 'idea:other'] });
  const other = s.threads['idea:other'];
  s.ctl.hold = (r) => r.payload.text === 'a1';
  const a1 = s.msg({ id: sf(T0 + 1000), content: 'a1' });
  const a2 = s.msg({ id: sf(T0 + 2000), content: 'a2' });
  const b1 = s.msg({ id: sf(T0 + 3000), content: 'b1', channelId: other });
  await s.bridge.onMessage(a1); await s.bridge.onMessage(a2); await s.bridge.onMessage(b1);
  assert.deepStrictEqual(s.rows.map((r) => r.payload.text), ['b1']);
  await s.bridge.tick();
  assert.deepStrictEqual(s.rows.map((r) => r.payload.text), ['b1'], 'still stuck');
  s.ctl.hold = null;
  await s.bridge.tick();
  assert.deepStrictEqual(s.rows.map((r) => r.payload.text), ['b1', 'a1', 'a2']);
  assert.deepStrictEqual(s.order.filter((o) => o.startsWith('react')), [`react:${b1.id}:📥`, `react:${a1.id}:📥`, `react:${a2.id}:📥`]);
});

test('the engine is stopped: one line with Start, once per stop and thread; a row that finds an engine clears it', async () => {
  const s = await setup({ keys: [KEY, 'idea:other'] });
  const other = s.threads['idea:other'];
  s.ctl.running = false;
  await s.bridge.onMessage(s.msg({ id: sf(T0 + 1000) }));
  await s.bridge.onMessage(s.msg({ id: sf(T0 + 2000) }));
  const lines = s.sends();
  assert.strictEqual(lines.length, 1);
  assert.strictEqual(lines[0].content, 'The engine is stopped: your message is waiting.');
  const btn = lines[0].components[0].components;
  assert.deepStrictEqual(btn.map((b) => [b.label, b.custom_id]), [['Start', 'ab:ideastart']]);
  await s.bridge.onMessage(s.msg({ id: sf(T0 + 3000), channelId: other }));
  assert.strictEqual(s.sends(other).length, 1, 'its own thread has its own line');
  s.ctl.running = true;
  await s.bridge.onMessage(s.msg({ id: sf(T0 + 4000) }));
  assert.deepStrictEqual(s.st().idea_down, {});
  s.ctl.running = false;
  await s.bridge.onMessage(s.msg({ id: sf(T0 + 5000) }));
  assert.strictEqual(s.sends().length, 2, 'a new stop gets a new line');
  assert.strictEqual(s.rows.length, 5, 'every message was stored');
});

test('Start: an allowlisted tap starts the engine, with no expiry; an engine that already runs is success; others and other places are refused', async () => {
  const s = await setup();
  const tap = (o = {}) => fakeInteraction({ customId: 'ab:ideastart', user: 'U1', channelId: s.id, ...o });
  s.clock.t = T0 + 90 * 24 * 3600 * 1000; // months later: no expiry
  const i = tap();
  await s.bridge.onInteraction(i);
  assert.strictEqual(s.ctl.started, 1);
  assert.strictEqual(i.updates.length, 1);
  assert.deepStrictEqual(i.updates[0].components, []);
  const j = tap({ user: 'U9' });
  await s.bridge.onInteraction(j);
  assert.strictEqual(s.ctl.started, 1);
  assert.strictEqual(j.replies[0].content, 'Not authorized.');
  const k = tap({ channelId: 'C1' });
  await s.bridge.onInteraction(k);
  assert.strictEqual(s.ctl.started, 1, 'not in an idea thread');
  assert.deepStrictEqual(fs.existsSync(path.join(s.dir, 'events')), false, 'never a click event');
  await s.bridge.onInteraction(tap());
  assert.strictEqual(s.ctl.started, 2, 'a second tap on a running engine is success: start is asked again and nothing is told');
  assert.deepStrictEqual(s.sends(), []);
});

test('Start from the line clears the stopped mark: a second stop before any message gets its own line', async () => {
  const s = await setup();
  s.ctl.running = false;
  await s.bridge.onMessage(s.msg({ id: sf(T0 + 1000) }));
  await s.bridge.onInteraction(fakeInteraction({ customId: 'ab:ideastart', user: 'U1', channelId: s.id }));
  assert.deepStrictEqual(s.st().idea_down, {});
  await s.bridge.onMessage(s.msg({ id: sf(T0 + 2000) }));
  assert.strictEqual(s.sends().length, 2);
});

test('Start that fails says so in the thread', async () => {
  const s = await setup();
  s.ctl.startFails = 'no session p';
  await s.bridge.onInteraction(fakeInteraction({ customId: 'ab:ideastart', user: 'U1', channelId: s.id }));
  const t = s.sends();
  assert.strictEqual(t.length, 1);
  assert.ok(t[0].content.includes('no session p'), t[0].content);
});

// ---- catch-up after a reconnect ------------------------------------------------------------------------------------
const history = (s, list) => { s.client.chans.get(s.id).history = list; };

test('a reconnect fetches the thread\'s messages since the last seen id and handles them in order', async () => {
  const s = await setup();
  const seen = s.msg({ id: sf(T0 + 1000), content: 'before' });
  await s.bridge.onMessage(seen);
  s.rows.length = 0; s.order.length = 0;
  const m1 = s.msg({ id: sf(T0 + 2000), content: 'm1' }); const m2 = s.msg({ id: sf(T0 + 3000), content: 'm2' });
  const bot = s.msg({ id: sf(T0 + 2500), authorId: 'BOT', content: 'Session starting' });
  const stranger = s.msg({ id: sf(T0 + 2600), authorId: 'U9', content: 'hi' });
  history(s, [m2, bot, stranger, m1, seen]);
  await s.bridge.onReady();
  const f = s.client.callsOf('fetchMessages').filter((c) => c.target.after === seen.id);
  assert.deepStrictEqual(f.map((c) => c.target.limit), [50]);
  assert.deepStrictEqual(s.rows.map((r) => r.payload.text), ['m1', 'm2']);
  assert.deepStrictEqual(s.order.filter((o) => o.startsWith('react')), [`react:${m1.id}:📥`, `react:${m2.id}:📥`]);
  assert.deepStrictEqual(s.sends(), [], 'no warning');
});

test('live and caught-up copies of one message are one row and one reaction', async () => {
  const s = await setup();
  const seen = s.msg({ id: sf(T0 + 1000) });
  await s.bridge.onMessage(seen);
  const m = s.msg({ id: sf(T0 + 2000), content: 'twice' });
  history(s, [m, seen]);
  await s.bridge.onMessage(m);
  await s.bridge.onReady();
  await s.bridge.onReady();
  assert.deepStrictEqual(s.rows.map((r) => r.payload.text), ['hello', 'twice']);
  assert.strictEqual(s.order.filter((o) => o === `react:${m.id}:📥`).length, 1);
});

test('a caught-up message older than a live one still arrives', async () => {
  const s = await setup();
  const seen = s.msg({ id: sf(T0 + 1000) });
  await s.bridge.onMessage(seen);
  s.rows.length = 0;
  s.bridge.onDisconnect();
  const older = s.msg({ id: sf(T0 + 2000), content: 'older' });
  const live = s.msg({ id: sf(T0 + 3000), content: 'live' });
  history(s, [live, older, seen]);
  // the gateway resumes: ready fires and the live message arrives before the fetch is read
  const ready = s.bridge.onReady();
  await s.bridge.onMessage(live);
  await ready;
  assert.deepStrictEqual(s.rows.map((r) => r.payload.text), ['older', 'live'].sort(), 'both arrive, once each');
});

test('a full page of 50 or a failed fetch posts the offline warning in that thread', async () => {
  const s = await setup();
  const seen = s.msg({ id: sf(T0 + 1000) });
  await s.bridge.onMessage(seen);
  s.rows.length = 0;
  history(s, Array.from({ length: 50 }, (_, n) => s.msg({ id: sf(T0 + 2000 + n), content: `p${n}` })).reverse());
  await s.bridge.onReady();
  assert.strictEqual(s.rows.length, 50);
  assert.deepStrictEqual(s.sends().map((p) => p.content), ['Messages from the time I was offline may be missing.']);

  const t = await setup();
  await t.bridge.onMessage(t.msg({ id: sf(T0 + 1000) }));
  t.client.failNext('fetchMessages', { status: 500 });
  await t.bridge.onReady();
  assert.deepStrictEqual(t.sends().map((p) => p.content), ['Messages from the time I was offline may be missing.']);
  await t.bridge.onReady(); // the gap is still open: it is fetched again
  assert.ok(t.client.callsOf('fetchMessages').length >= 2);
});

test('a message caught up while the engine is down still becomes a row once it is up', async () => {
  const s = await setup();
  const seen = s.msg({ id: sf(T0 + 1000) });
  await s.bridge.onMessage(seen);
  s.rows.length = 0;
  const m = s.msg({ id: sf(T0 + 2000), content: 'while away' });
  history(s, [m, seen]);
  s.ctl.fails.push(new Error('inbox-add exit 1: busy'));
  await s.bridge.onReady();
  assert.deepStrictEqual(s.rows, []);
  await s.bridge.tick();
  assert.deepStrictEqual(s.rows.map((r) => r.payload.text), ['while away']);
});

// ---- the real engine door --------------------------------------------------------------------------------------------
test('the real inbox-add takes the row the bridge builds, with its file (a scratch state, no live engine)', async () => {
  const s = await setup();
  const home = path.join(s.base, 'home'); fs.mkdirSync(home);
  process.env.HOME = home; process.env.TC_ENGINE_DIR = path.join(s.base, 'engine');
  const real = deskLib.real({ dir: s.dir, tmuxCtl: path.resolve(__dirname, '../../../bin/tmux-ctl') });
  const bridge = createBridge({ dir: s.dir, client: s.client, log: (l) => s.logs.push(l), now: () => s.clock.t, sleep: async () => {}, desk: real, download: async () => Buffer.from('PNG') });
  const m = s.msg({ id: sf(T0 + 7000), content: 'real', attachments: [{ name: '../../x.png', size: 3, url: 'u/x' }] });
  await bridge.onMessage(m);
  assert.deepStrictEqual(s.st().idea_msgs, [], s.logs.join('|'));
  assert.deepStrictEqual(s.st().idea_done, [m.id]);
  assert.deepStrictEqual(s.order, [`react:${m.id}:📥`], 'stored by the real command, then reacted');
  assert.deepStrictEqual(fs.readdirSync(s.filesDir()), [`${m.id}-1-x.png`]);
});

test('a caught-up message older than a waiting live one is stored before it', async () => {
  const s = await setup();
  const seen = s.msg({ id: sf(T0 + 1000) });
  await s.bridge.onMessage(seen);
  s.rows.length = 0;
  const older = s.msg({ id: sf(T0 + 2000), content: 'older' });
  const live = s.msg({ id: sf(T0 + 3000), content: 'live' });
  s.ctl.hold = () => true; // the engine's door is shut
  history(s, [live, older, seen]);
  const ready = s.bridge.onReady();
  await s.bridge.onMessage(live);
  await ready;
  assert.deepStrictEqual(s.st().idea_msgs.map((m) => m.text), ['older', 'live']);
  s.ctl.hold = null;
  await s.bridge.tick();
  assert.deepStrictEqual(s.rows.map((r) => r.payload.text), ['older', 'live']);
});

// ---- the real fetchBytes against a local server on 127.0.0.1 (fix round 1)
async function serve(handler) {
  const sockets = new Set();
  const srv = http.createServer(handler);
  srv.on('connection', (c) => { sockets.add(c); c.on('close', () => sockets.delete(c)); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const url = (p = '/') => `http://127.0.0.1:${srv.address().port}${p}`;
  const close = () => { for (const c of sockets) c.destroy(); srv.close(); };
  return { url, close };
}
const local = { hosts: ['127.0.0.1'], protocols: ['http:'] };

test('fetchBytes: a server that never answers times out', async () => {
  const sv = await serve(() => {});
  try {
    await assert.rejects(fetchBytes(sv.url(), { ...local, timeoutMs: 150 }), /timed out/);
  } finally { sv.close(); }
});

test('fetchBytes: a body that stops midway times out', async () => {
  const sv = await serve((q, r) => { r.writeHead(200, { 'content-length': '1000' }); r.write('abc'); });
  try {
    await assert.rejects(fetchBytes(sv.url(), { ...local, timeoutMs: 200 }), /timed out/);
  } finally { sv.close(); }
});

test('fetchBytes: a chunked body over the limit with no content-length stops at the limit', async () => {
  let sent = 0; let aborted = false;
  const sv = await serve((q, r) => {
    r.writeHead(200); // chunked: no content-length
    r.on('close', () => { aborted = true; });
    const pump = () => { while (!aborted && sent < 100 * 1024) { sent++; if (!r.write(Buffer.alloc(1024))) return r.once('drain', pump); } r.end(); };
    pump();
  });
  try {
    await assert.rejects(fetchBytes(sv.url(), { ...local, maxBytes: 10 * 1024 }), /larger than 25 MB/);
    await new Promise((r) => setTimeout(r, 100));
    assert.ok(sent < 100 * 1024, `the server was cut off (${sent} KB sent)`);
  } finally { sv.close(); }
});

test('fetchBytes: a redirect to another host is refused; an allowed host works', async () => {
  const sv = await serve((q, r) => {
    if (q.url === '/ok') { r.writeHead(200, { 'content-length': '2' }); return r.end('hi'); }
    r.writeHead(302, { location: 'http://localhost:1/x' }); r.end();
  });
  try {
    assert.strictEqual((await fetchBytes(sv.url('/ok'), local)).toString(), 'hi');
    await assert.rejects(fetchBytes(sv.url('/r'), local), /host not allowed/);
    await assert.rejects(fetchBytes(sv.url('/ok')), /host not allowed/, 'default: https on the Discord hosts only');
  } finally { sv.close(); }
});

test('a hanging download in one thread delays neither another thread nor the outbox; its own thread keeps its order', async () => {
  const s = await setup({ keys: [KEY, 'idea:other'] });
  const other = s.threads['idea:other'];
  let release; const gate = new Promise((r) => { release = r; });
  const bridge = createBridge({ dir: s.dir, client: s.client, log: (l) => s.logs.push(l), now: () => s.clock.t, sleep: async () => {}, desk: { feedFile: deskLib.feedFile(s.dir), start: async () => {}, add: async (r) => { s.rows.push(r); return { running: true }; } }, download: async () => { await gate; return Buffer.from('x'); } });
  const a1 = s.msg({ id: sf(T0 + 1000), content: 'a1', attachments: [{ name: 'f.png', size: 1, url: 'u/hang' }] });
  const a2 = s.msg({ id: sf(T0 + 2000), content: 'a2' });
  const b1 = s.msg({ id: sf(T0 + 3000), content: 'b1', channelId: other });
  const pending = [bridge.onMessage(a1), bridge.onMessage(a2)];
  await bridge.onMessage(b1);
  fs.writeFileSync(path.join(s.dir, 'outbox', `${String(T0 + 50).padStart(13, '0')}-p.json`), JSON.stringify({ op: 'post', text: 'hello home', tier: 'progress', mention_user: false }));
  const ticked = await Promise.race([bridge.tick().then(() => true), new Promise((r) => setTimeout(() => r(false), 1500))]);
  assert.ok(ticked, 'the tick finished while a download hangs');
  assert.deepStrictEqual(s.rows.map((r) => r.payload.text), ['b1']);
  assert.ok(s.client.callsOf('send').some((c) => /hello home/.test(JSON.stringify(c.payload))), 'the outbox post went out');
  release();
  await Promise.all(pending);
  assert.deepStrictEqual(s.rows.map((r) => r.payload.text), ['b1', 'a1', 'a2']);
});
