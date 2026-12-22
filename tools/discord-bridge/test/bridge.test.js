'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createBridge, DLG_RE } = require('../bridge');
const { FakeClient, fakeInteraction, fakeMessage, fakeReaction, fakeReply } = require('./fake-client');

const TOKEN = 'TESTTOKEN.abc123.SECRETSECRETSECRET';
let seq = 0;

function setup({ t0 = 1700000000000, ops = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbb-'));
  fs.mkdirSync(path.join(dir, 'outbox'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'bridge.json'), JSON.stringify({ channel: 'C1', user: 'U1', ...(ops ? { command_center: 'C1' } : {}) }));
  fs.writeFileSync(path.join(dir, '.env'), `DISCORD_BOT_TOKEN=${TOKEN}\n`);
  const client = new FakeClient({ guildId: 'G1' });
  const clock = { t: t0 };
  const sleeps = [];
  const logs = [];
  const bridge = createBridge({
    dir, client, ops, log: (l) => logs.push(l), now: () => clock.t,
    sleep: async (ms) => { sleeps.push(ms); clock.t += ms; },
  });
  const put = (op) => {
    const name = `${String(1700000000000 + ++seq).padStart(13, '0')}-${String(seq).padStart(8, '0')}.json`;
    fs.writeFileSync(path.join(dir, 'outbox', name), typeof op === 'string' ? op : JSON.stringify(op));
    return name;
  };
  const files = () => fs.readdirSync(path.join(dir, 'outbox')).filter((n) => n.endsWith('.json')).sort();
  const failed = () => { try { return fs.readdirSync(path.join(dir, 'outbox', 'failed')).sort(); } catch { return []; } };
  const st = () => JSON.parse(fs.readFileSync(path.join(dir, 'bridge-state.json'), 'utf8'));
  return { dir, client, clock, sleeps, logs, bridge, put, files, failed, st };
}
const post = (text, extra = {}) => ({ op: 'post', text, tier: 'progress', mention_user: false, ...extra });

test('outbox files are sent in name order', async () => {
  const s = setup();
  s.put(post('one')); s.put(post('two')); s.put(post('three'));
  await s.bridge.tick();
  assert.deepStrictEqual(s.client.callsOf('send').map((c) => c.payload.content), ['one', 'two', 'three']);
  assert.deepStrictEqual(s.files(), []);
});

test('a file is deleted only after success', async () => {
  // Mutation: delete before send -> the file is gone while send is still pending.
  const s = setup();
  s.put(post('one'));
  let seenDuringSend;
  const ch = await s.client.channels.fetch('C1');
  const orig = ch.send;
  ch.send = async (p) => { seenDuringSend = s.files().length; return orig(p); };
  await s.bridge.tick();
  assert.strictEqual(seenDuringSend, 1);
  assert.deepStrictEqual(s.files(), []);
});

test('4xx moves the file to failed/ with an .err of status and message; later files still go', async () => {
  const s = setup();
  const n = s.put(post('bad')); s.put(post('good'));
  s.client.failNext('send', { status: 403, message: 'Missing Access' });
  await s.bridge.tick();
  assert.deepStrictEqual(s.failed().sort(), [n, `${n}.err`].sort());
  const err = fs.readFileSync(path.join(s.dir, 'outbox', 'failed', `${n}.err`), 'utf8');
  assert.match(err, /403/); assert.match(err, /Missing Access/);
  assert.deepStrictEqual(s.client.callsOf('send').slice(-1)[0].payload.content, 'good');
});

test('5xx/network retries with backoff 1s,2s and keeps order', async () => {
  const s = setup();
  s.put(post('first')); s.put(post('second'));
  s.client.failNext('send', { status: 502 });
  s.client.failNext('send', {}); // network error: no status
  await s.bridge.tick();
  assert.deepStrictEqual(s.sleeps, [1000, 2000]);
  const sent = s.client.callsOf('send').map((c) => c.payload.content);
  assert.deepStrictEqual(sent, ['first', 'first', 'first', 'second']);
  assert.deepStrictEqual(s.files(), []);
});

test('backoff doubles and caps at 60s', async () => {
  const s = setup();
  s.put(post('x'));
  s.client.failNext('send', { status: 500 }, 9);
  await s.bridge.tick();
  assert.deepStrictEqual(s.sleeps, [1000, 2000, 4000, 8000, 16000, 32000, 60000, 60000, 60000]);
});

test('a non-network error without a status goes to failed/ and later files still go', async () => {
  const s = setup();
  const n = s.put(post('bug')); s.put(post('after'));
  s.client.failNext('send', { plain: true, message: 'ENOENT: no such file' });
  await s.bridge.tick();
  assert.deepStrictEqual(s.sleeps, []);
  assert.ok(s.failed().includes(n));
  assert.strictEqual(s.client.callsOf('send').slice(-1)[0].payload.content, 'after');
});

test('retryable: 429, 503 and each named network code retry; ENOENT code does not', async () => {
  for (const f of [{ status: 429 }, { status: 503 }, { code: 'ETIMEDOUT' }, { code: 'ENOTFOUND' }, { code: 'EAI_AGAIN' }, { code: 'ECONNREFUSED' }, { code: 'UND_ERR_SOCKET' }, { plain: true, message: 'socket hang up' }]) {
    const s = setup(); const n = s.put(post('x')); s.client.failNext('send', f);
    await s.bridge.tick();
    assert.deepStrictEqual(s.sleeps, [1000], JSON.stringify(f)); assert.deepStrictEqual(s.files(), [], n);
  }
  const s = setup(); s.put(post('x')); s.client.failNext('send', { code: 'ENOENT' });
  await s.bridge.tick();
  assert.deepStrictEqual(s.sleeps, []); assert.strictEqual(s.failed().length, 2);
});

test('a request timeout (AbortError/TimeoutError, on the error or its cause) is retried, not failed', async () => {
  for (const f of [{ plain: true, name: 'AbortError', message: 'This operation was aborted' }, { plain: true, name: 'TimeoutError', message: 'x' },
    { plain: true, message: 'boom', cause: Object.assign(new Error('c'), { name: 'AbortError' }) }]) {
    const s = setup(); s.put(post('x')); s.client.failNext('send', f);
    await s.bridge.tick();
    assert.deepStrictEqual(s.sleeps, [1000], JSON.stringify(f)); assert.deepStrictEqual(s.failed(), []);
  }
});

test('a missing bridge.json channel fails the op instead of retrying forever', async () => {
  const s = setup();
  fs.writeFileSync(path.join(s.dir, 'bridge.json'), '{}');
  s.put(post('x'));
  await s.bridge.tick();
  assert.deepStrictEqual(s.sleeps, []);
  assert.strictEqual(s.failed().length, 2);
});

test('an unparsable file goes to failed/', async () => {
  const s = setup();
  const n = s.put('{not json'); s.put(post('after'));
  await s.bridge.tick();
  assert.ok(s.failed().includes(n));
  assert.strictEqual(s.client.callsOf('send').length, 1);
});

test('card: first op creates, pins, records id; later ops edit', async () => {
  const s = setup({ ops: true });
  s.put({ op: 'card', text: 'v1' });
  await s.bridge.tick();
  assert.strictEqual(s.client.callsOf('send')[0].target, 'C1');
  assert.strictEqual(s.client.callsOf('send')[0].payload.content, 'v1');
  assert.strictEqual(s.client.callsOf('pin').length, 1);
  const id = s.st().card_message_id; assert.ok(id);
  s.clock.t += 31000;
  s.put({ op: 'card', text: 'v2' });
  await s.bridge.tick();
  const edits = s.client.callsOf('edit');
  assert.strictEqual(edits.length, 1); assert.strictEqual(edits[0].target, id);
  assert.strictEqual(edits[0].payload.content, 'v2');
});

test('card: Unknown Message (10008) on edit creates and pins a new card', async () => {
  const s = setup({ ops: true });
  s.put({ op: 'card', text: 'v1' }); await s.bridge.tick();
  const old = s.st().card_message_id;
  s.clock.t += 31000;
  s.put({ op: 'card', text: 'v2' });
  s.client.failNext('edit', { status: 404, code: 10008 });
  await s.bridge.tick();
  assert.notStrictEqual(s.st().card_message_id, old);
  assert.strictEqual(s.client.callsOf('pin').length, 2);
  assert.strictEqual(s.client.callsOf('send').slice(-1)[0].payload.content, 'v2');
  assert.deepStrictEqual(s.files(), []);
});

test('card: two ops within 30s send one edit with the later text', async () => {
  // Mutation: remove the throttle -> two edits.
  const s = setup({ ops: true });
  s.put({ op: 'card', text: 'v1' }); await s.bridge.tick();
  s.clock.t += 5000; s.put({ op: 'card', text: 'v2' }); await s.bridge.tick();
  s.clock.t += 5000; s.put({ op: 'card', text: 'v3' }); await s.bridge.tick();
  assert.strictEqual(s.client.callsOf('edit').length, 0);
  s.clock.t += 31000; await s.bridge.tick();
  const edits = s.client.callsOf('edit');
  assert.strictEqual(edits.length, 1); assert.strictEqual(edits[0].payload.content, 'v3');
});

test('card: held card files stay in the outbox until the coalesced edit is accepted', async () => {
  // Mutation: delete a throttled card file at once -> files() is empty after the held ticks.
  const s = setup({ ops: true });
  s.put({ op: 'card', text: 'v1' }); await s.bridge.tick();
  s.clock.t += 5000; s.put({ op: 'card', text: 'v2' }); await s.bridge.tick();
  s.clock.t += 5000; s.put({ op: 'card', text: 'v3' }); await s.bridge.tick();
  assert.strictEqual(s.files().length, 2);
  s.clock.t += 31000; s.client.failNext('edit', { status: 500 });
  await s.bridge.tick(); // edit fails once, is retried, then accepted
  assert.strictEqual(s.client.callsOf('edit').length, 2);
  assert.deepStrictEqual(s.files(), []);
});

test('card: a held card whose edit gets a 4xx moves every held file to failed/', async () => {
  const s = setup({ ops: true });
  s.put({ op: 'card', text: 'v1' }); await s.bridge.tick();
  s.clock.t += 5000; s.put({ op: 'card', text: 'v2' }); await s.bridge.tick();
  s.clock.t += 31000; s.client.failNext('edit', { status: 403, message: 'Missing Permissions' });
  await s.bridge.tick();
  assert.deepStrictEqual(s.files(), []);
  assert.strictEqual(s.failed().filter((n) => n.endsWith('.err')).length, 1);
});

test('threads: one per key; second op is a no-op; recorded in state', async () => {
  const s = setup();
  s.put({ op: 'thread', key: 'spec-a', title: 'Spec A' });
  s.put({ op: 'thread', key: 'spec-a', title: 'Spec A again' });
  await s.bridge.tick();
  assert.strictEqual(s.client.callsOf('createThread').length, 1);
  assert.strictEqual(s.client.callsOf('createThread')[0].payload.name, 'Spec A');
  assert.ok(s.st().threads['spec-a']);
});

test('threads: post with thread_key goes to the thread; unknown key goes home with a suffix', async () => {
  const s = setup();
  s.put({ op: 'thread', key: 'k', title: 'K' });
  s.put(post('in thread', { thread_key: 'k' }));
  s.put(post('lost', { thread_key: 'nokey' }));
  await s.bridge.tick();
  const tid = s.st().threads.k;
  const sends = s.client.callsOf('send');
  assert.strictEqual(sends[0].target, tid); assert.strictEqual(sends[0].payload.content, 'in thread');
  assert.strictEqual(sends[1].target, 'C1'); assert.strictEqual(sends[1].payload.content, 'lost (thread nokey missing)');
});

test('threads: archive archives the thread', async () => {
  const s = setup();
  s.put({ op: 'thread', key: 'k', title: 'K' });
  s.put({ op: 'archive', key: 'k' });
  await s.bridge.tick();
  assert.deepStrictEqual(s.client.callsOf('setArchived').map((c) => [c.target, c.payload]), [[s.st().threads.k, true]]);
});

test('posts: mention_user prefixes the user and allows only that user', async () => {
  const s = setup();
  s.put(post('hey', { mention_user: true }));
  await s.bridge.tick();
  const p = s.client.callsOf('send')[0].payload;
  assert.strictEqual(p.content, '<@U1> hey');
  assert.deepStrictEqual(p.allowedMentions, { users: ['U1'] });
});

test('posts: no mention sets allowedMentions parse []', async () => {
  const s = setup();
  s.put(post('hey'));
  await s.bridge.tick();
  assert.deepStrictEqual(s.client.callsOf('send')[0].payload.allowedMentions, { parse: [] });
});

test('posts: link_thread_key appends the deep link; files attach', async () => {
  const s = setup();
  const fd = fs.mkdtempSync(path.join(os.tmpdir(), 'dbf-'));
  const a = path.join(fd, 'a.txt'); const b = path.join(fd, 'b.txt');
  fs.writeFileSync(a, 'a'); fs.writeFileSync(b, 'b');
  s.put({ op: 'thread', key: 'k', title: 'K' });
  s.put(post('see', { link_thread_key: 'k', files: [a, b] }));
  await s.bridge.tick();
  const tid = s.st().threads.k;
  const p = s.client.callsOf('send')[0].payload;
  assert.ok(p.content.endsWith(`https://discord.com/channels/G1/${tid}`), p.content);
  assert.deepStrictEqual(p.files, [a, b]);
});

function mkfiles(names) {
  const fd = fs.mkdtempSync(path.join(os.tmpdir(), 'dbf-'));
  return names.map((n) => { const p = path.join(fd, n); fs.writeFileSync(p, n); return p; });
}

test('files: over 25 MB is not attached and the text names it', async () => {
  // Mutation: remove the size check -> big.bin is attached.
  const s = setup();
  const [ok] = mkfiles(['ok.txt']);
  const big = path.join(path.dirname(ok), 'big.bin');
  fs.writeFileSync(big, ''); fs.truncateSync(big, 26 * 1024 * 1024);
  s.put(post('hi', { files: [ok, big] }));
  await s.bridge.tick();
  const p = s.client.callsOf('send')[0].payload;
  assert.deepStrictEqual(p.files, [ok]);
  assert.ok(p.content.includes('big.bin too large (26.0 MB)'), p.content);
});

test('files: a missing path is dropped with a line and the op is still sent', async () => {
  const s = setup();
  const [ok] = mkfiles(['ok.txt']);
  s.put(post('hi', { files: [path.join(path.dirname(ok), 'gone.log'), ok] }));
  await s.bridge.tick();
  const p = s.client.callsOf('send')[0].payload;
  assert.deepStrictEqual(p.files, [ok]);
  assert.ok(p.content.includes('gone.log not found'), p.content);
  assert.deepStrictEqual(s.files(), []);
  assert.deepStrictEqual(s.failed(), []);
});

test('files: 12 files send the first 10 and a line for the rest', async () => {
  const s = setup();
  const all = mkfiles(Array.from({ length: 12 }, (_, i) => `f${i}.txt`));
  s.put(post('hi', { files: all }));
  await s.bridge.tick();
  const p = s.client.callsOf('send')[0].payload;
  assert.deepStrictEqual(p.files, all.slice(0, 10));
  assert.ok(p.content.includes('2 more files not sent (10 max)'), p.content);
});

const SPILL_LINE = 'full text attached ↓ (full.md)';
// Record the content of every attached file at the moment the client method is called (the bridge deletes full.md after).
function snapFiles(s) {
  const rec = s.client._record.bind(s.client);
  s.snaps = [];
  s.client._record = (m, t, p, ...r) => { if (p && Array.isArray(p.files)) s.snaps.push(p.files.map((f) => ({ f, text: fs.readFileSync(f, 'utf8') }))); return rec(m, t, p, ...r); };
}
const tmpLeft = (s) => { try { return fs.readdirSync(path.join(s.dir, 'tmp')); } catch { return []; } };

test('files: content stays within 2000 chars with the added lines, and the whole text goes to full.md', async () => {
  const s = setup();
  snapFiles(s);
  const all = mkfiles(Array.from({ length: 12 }, (_, i) => `f${i}.txt`));
  s.put(post('x'.repeat(3000), { files: all }));
  await s.bridge.tick();
  const p = s.client.callsOf('send')[0].payload;
  assert.ok(p.content.length <= 2000);
  assert.ok(p.content.endsWith(SPILL_LINE));
  assert.ok(p.files.length <= 10, String(p.files.length));
  assert.ok(p.files.some((f) => f.endsWith('-full.md')));
  assert.ok(s.snaps[0].find((x) => x.f.endsWith('-full.md')).text.includes('f9.txt not sent (10 files max)'));
  assert.deepStrictEqual(tmpLeft(s).filter((n) => n.endsWith('-full.md')), []);
});

test('spill: a 3000-char post sends the first part and attaches full.md, deleted after the send', async () => {
  const s = setup();
  snapFiles(s);
  const text = 'word '.repeat(600).trim();
  s.put(post(text));
  await s.bridge.tick();
  const p = s.client.callsOf('send')[0].payload;
  assert.ok(p.content.length <= 2000);
  assert.ok(p.content.endsWith(SPILL_LINE), p.content);
  assert.strictEqual(p.files.length, 1);
  assert.ok(p.files[0].startsWith(path.join(s.dir, 'tmp') + path.sep));
  assert.strictEqual(s.snaps[0][0].text, text);
  assert.deepStrictEqual(tmpLeft(s), []);
  assert.deepStrictEqual(s.files(), []);
});

test('spill: an edit over 2000 chars attaches full.md through msg.edit', async () => {
  const s = setup();
  s.put(prompt(['x']));
  await s.bridge.tick();
  snapFiles(s);
  const text = 'line of text\n'.repeat(250).trim();
  s.put({ op: 'edit', key: '%3:abc', text });
  await s.bridge.tick();
  const e = s.client.callsOf('edit');
  assert.strictEqual(e.length, 1);
  assert.ok(e[0].payload.content.length <= 2000);
  assert.ok(e[0].payload.content.endsWith(SPILL_LINE));
  assert.strictEqual(s.snaps[0][0].text, text);
  assert.deepStrictEqual(tmpLeft(s), []);
});

test('spill: an open code fence is closed before the marker', async () => {
  const s = setup();
  const text = '```\n' + 'code line\n'.repeat(300);
  s.put(post(text));
  await s.bridge.tick();
  const lines = s.client.callsOf('send')[0].payload.content.split('\n');
  assert.strictEqual(lines[lines.length - 1], SPILL_LINE);
  assert.strictEqual(lines[lines.length - 2], '```');
});

test('spill: 1999 chars go unchanged with no files', async () => {
  const s = setup();
  s.put(post('y'.repeat(1999)));
  await s.bridge.tick();
  const p = s.client.callsOf('send')[0].payload;
  assert.strictEqual(p.content, 'y'.repeat(1999));
  assert.strictEqual(p.files, undefined);
  assert.deepStrictEqual(tmpLeft(s), []);
});

function tmpFile(s, name, sub = 'tmp') {
  const d = path.join(s.dir, sub); fs.mkdirSync(d, { recursive: true });
  const p = path.join(d, name); fs.writeFileSync(p, 'x'); return p;
}

test('delete_files removes a file under <dir>/tmp/ after a successful send', async () => {
  const s = setup();
  const p = tmpFile(s, 'snap.png');
  s.put(post('pic', { files: [p], delete_files: true }));
  await s.bridge.tick();
  assert.strictEqual(s.client.callsOf('send').length, 1);
  assert.ok(!fs.existsSync(p));
});

test('delete_files keeps a file outside <dir>/tmp/ and logs it', async () => {
  // Mutation: remove the tmp/ containment check -> the outside file is deleted.
  const s = setup();
  const [out] = mkfiles(['keep.txt']);
  const sib = tmpFile(s, 'sib.txt', 'tmpx'); // prefix-sibling of tmp/
  s.put(post('pic', { files: [out, sib], delete_files: true }));
  await s.bridge.tick();
  assert.ok(fs.existsSync(out));
  assert.ok(fs.existsSync(sib));
  assert.ok(s.logs.some((l) => l.includes('kept') && l.includes(out)), s.logs.join('\n'));
});

test('delete_files keeps a file reached through a symlinked dir in tmp/ that points outside', async () => {
  // Mutation: compare path.resolve instead of realpath -> the outside file is deleted.
  const s = setup();
  const [out] = mkfiles(['outside.txt']);
  fs.mkdirSync(path.join(s.dir, 'tmp'), { recursive: true });
  fs.symlinkSync(path.dirname(out), path.join(s.dir, 'tmp', 'link'));
  const via = path.join(s.dir, 'tmp', 'link', path.basename(out));
  s.put(post('pic', { files: [via], delete_files: true }));
  await s.bridge.tick();
  assert.strictEqual(s.client.callsOf('send').length, 1);
  assert.ok(fs.existsSync(out));
});

test('delete_files keeps the tmp file when the send fails', async () => {
  const s = setup();
  const p = tmpFile(s, 'snap.png');
  s.client.failNext('send', { status: 400 });
  s.put(post('pic', { files: [p], delete_files: true }));
  await s.bridge.tick();
  assert.ok(fs.existsSync(p));
  assert.strictEqual(s.failed().length > 0, true);
});

test('bridge-state: connected true on ready, false on disconnect, with guild_id, atomic', async () => {
  const s = setup();
  await s.bridge.onReady();
  assert.deepStrictEqual([s.st().connected, s.st().guild_id], [true, 'G1']);
  assert.ok(!fs.existsSync(path.join(s.dir, 'bridge-state.json.tmp')));
  s.bridge.onDisconnect();
  assert.strictEqual(s.st().connected, false);
});

test('interactions: other customId is ignored (no file, no reply)', async () => {
  // Mutation: drop the ab: prefix check -> a file and a deferUpdate appear.
  const s = setup();
  const i = fakeInteraction({ customId: 'other:1' });
  await s.bridge.onInteraction(i);
  assert.ok(!fs.existsSync(path.join(s.dir, 'events')) || fs.readdirSync(path.join(s.dir, 'events')).length === 0);
  assert.strictEqual(i.deferred, 0); assert.deepStrictEqual(i.replies, []);
});

test('attach wires one interactionCreate and one messageCreate listener', () => {
  const s = setup();
  s.bridge.attach();
  assert.strictEqual(s.client.listenerCount('messageCreate'), 1);
  assert.strictEqual(s.client.listenerCount('interactionCreate'), 1);
});

test('log never holds the token or more than 80 chars of a body', async () => {
  const s = setup();
  const body = `${TOKEN} ` + 'abcdefghij'.repeat(20); // 200+ chars, token inside
  s.put(post(body));
  s.put(post('b'.repeat(200)));
  s.client.failNext('send', { status: 400, message: `bad ${TOKEN} ` + 'z'.repeat(200) });
  s.put(post('c'.repeat(200)));
  await s.bridge.tick();
  const all = s.logs.join('\n');
  assert.ok(!all.includes(TOKEN));
  assert.ok(!all.includes('SECRETSECRET'));
  assert.ok(!/[a-z]{81}/.test(all.replace(/\*\*\*/g, '')), 'a run of 81+ body chars is logged');
  assert.ok(all.length > 0);
});

// ---- discord controls: prompt/edit ops, authorized clicks, reactions ----
const allow = (s, ids) => fs.writeFileSync(path.join(s.dir, 'access.json'), JSON.stringify({ allowFrom: ids }));
const events = (s) => { try { return fs.readdirSync(path.join(s.dir, 'events')).filter((n) => n.endsWith('.json')).sort(); } catch { return []; } };
const readEv = (s, n) => JSON.parse(fs.readFileSync(path.join(s.dir, 'events', n), 'utf8'));
const prompt = (lines, extra = {}) => ({ op: 'prompt', key: '%3:abc', window: 'w1', tool: 'Bash command', lines, tier: 'decision', mention_user: true, ...extra });

test('prompt op: one home send with mention, code block, Allow/Deny row; id kept in state', async () => {
  const s = setup();
  s.put(prompt(['echo a', 'echo b']));
  await s.bridge.tick();
  const sends = s.client.callsOf('send');
  assert.strictEqual(sends.length, 1);
  assert.strictEqual(sends[0].target, 'C1');
  const p = sends[0].payload;
  assert.ok(p.content.startsWith('<@U1> 🔐 w1 wants to run Bash command'));
  assert.ok(p.content.includes('```\necho a\necho b\n```'));
  assert.deepStrictEqual(p.allowedMentions, { users: ['U1'] });
  assert.deepStrictEqual(p.components, [{ type: 1, components: [
    { type: 2, style: 3, label: 'Allow once', custom_id: 'ab:perm:%3:abc:allow' },
    { type: 2, style: 4, label: 'Deny', custom_id: 'ab:perm:%3:abc:deny' },
  ] }]);
  assert.strictEqual(s.st().prompts['%3:abc'], 'm1');
  assert.deepStrictEqual(s.files(), []);
});

test('prompt over 1500 chars is cut on a line boundary, notes the rest, Deny only', async () => {
  const s = setup();
  const lines = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0').repeat(20));
  s.put(prompt(lines));
  await s.bridge.tick();
  const p = s.client.callsOf('send')[0].payload;
  const kept = Math.floor(1501 / 41); // 36 lines of 40 plus newlines: 36*41-1 = 1475 <= 1500
  assert.ok(p.content.includes(`… (${60 - kept} more lines)`), p.content);
  assert.ok(p.content.includes('Open on the board to see all of it.'));
  assert.ok(p.content.length <= 2000);
  const btns = p.components[0].components;
  assert.deepStrictEqual(btns.map((b) => b.label), ['Deny']);
  assert.ok(!p.content.includes(lines[kept]) || kept === 59);
});

test('a ``` inside a prompt line cannot close the block early', async () => {
  const s = setup();
  s.put(prompt(['echo ```hi```', 'next']));
  await s.bridge.tick();
  const c = s.client.callsOf('send')[0].payload.content;
  assert.strictEqual(c.split('```').length - 1, 2, c);
  assert.ok(c.includes('echo `​``hi`​``'));
});

test('edit op: fetches prompts[key], edits text and clears buttons', async () => {
  const s = setup();
  s.put(prompt(['x']));
  await s.bridge.tick();
  s.put({ op: 'edit', key: '%3:abc', text: '🔐 w1 wants to run Bash command: ⛔ denied' });
  await s.bridge.tick();
  const e = s.client.callsOf('edit');
  assert.strictEqual(e.length, 1);
  assert.deepStrictEqual(e[0].payload, { content: '🔐 w1 wants to run Bash command: ⛔ denied', components: [] });
  assert.deepStrictEqual(s.files(), []); assert.deepStrictEqual(s.failed(), []);
});

test('edit op with reply sends one reply on the edited message', async () => {
  const s = setup();
  s.put(prompt(['x']));
  await s.bridge.tick();
  s.put({ op: 'edit', key: '%3:abc', text: 'done', reply: 'parked ✓' });
  await s.bridge.tick();
  const r = s.client.callsOf('reply');
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].target, s.st().prompts['%3:abc']);
  assert.deepStrictEqual(r[0].payload, { content: 'parked ✓', allowedMentions: { parse: [] } });
  assert.deepStrictEqual(s.failed(), []);
});

test('edit op without reply sends none', async () => {
  const s = setup();
  s.put(prompt(['x']));
  await s.bridge.tick();
  s.put({ op: 'edit', key: '%3:abc', text: 'done' });
  await s.bridge.tick();
  assert.strictEqual(s.client.callsOf('reply').length, 0);
});

test('edit op whose reply fails still succeeds, with one log line', async () => {
  const s = setup();
  s.put(prompt(['x']));
  await s.bridge.tick();
  s.client.failNext('reply', { status: 403, message: 'Missing Permissions' });
  s.put({ op: 'edit', key: '%3:abc', text: 'done', reply: 'parked ✓' });
  await s.bridge.tick();
  assert.deepStrictEqual(s.files(), []); assert.deepStrictEqual(s.failed(), []);
  assert.strictEqual(s.client.callsOf('edit').length, 1);
  assert.ok(s.logs.some((l) => l.includes('edit reply failed')));
});

test('edit op with an unknown key is removed with a log line, not failed', async () => {
  const s = setup();
  s.put({ op: 'edit', key: 'nope', text: 't' });
  await s.bridge.tick();
  assert.deepStrictEqual(s.files(), []); assert.deepStrictEqual(s.failed(), []);
  assert.ok(s.logs.some((l) => l.includes('edit nope: no message')));
  assert.strictEqual(s.client.callsOf('edit').length, 0);
});

test('edit op whose message is gone (10008) is removed with a log line, not failed', async () => {
  const s = setup();
  s.put(prompt(['x']));
  await s.bridge.tick();
  s.client.messages.get('m1').deleted = true;
  s.put({ op: 'edit', key: '%3:abc', text: 't' });
  await s.bridge.tick();
  assert.deepStrictEqual(s.files(), []); assert.deepStrictEqual(s.failed(), []);
  assert.ok(s.logs.some((l) => l.includes('edit %3:abc: no message')));
});

test('prompts in state keep only the newest 200 by insertion', async () => {
  const s = setup();
  for (let i = 0; i < 202; i++) s.put(prompt(['x'], { key: `k${i}` }));
  await s.bridge.tick();
  const keys = Object.keys(s.st().prompts);
  assert.strictEqual(keys.length, 200);
  assert.ok(!keys.includes('k0') && !keys.includes('k1') && keys.includes('k201'));
});

test('state read defaults prompts to {} for old state files', () => {
  const s = setup();
  fs.writeFileSync(path.join(s.dir, 'bridge-state.json'), JSON.stringify({ card_message_id: 'm9', threads: {} }));
  const b = createBridge({ dir: s.dir, client: s.client, log: () => {} });
  return b.onReady().then(() => assert.deepStrictEqual(s.st().prompts, {}));
});

test('click by a user outside allowFrom: ephemeral reply, no defer, no event', async () => {
  // Mutation: drop the allowFrom check -> defer happens and an event is written.
  const s = setup();
  allow(s, ['U1']);
  const i = fakeInteraction({ customId: 'ab:perm:%3:abc:allow', user: 'U9' });
  await s.bridge.onInteraction(i);
  assert.deepStrictEqual(i.replies, [{ content: 'Not authorized.', flags: 64 }]);
  assert.strictEqual(i.deferred, 0);
  assert.deepStrictEqual(events(s), []);
});

test('click with a missing access.json: nobody is allowed', async () => {
  const s = setup();
  const i = fakeInteraction({ customId: 'ab:perm:k:allow', user: 'U1' });
  await s.bridge.onInteraction(i);
  assert.strictEqual(i.deferred, 0); assert.deepStrictEqual(events(s), []);
  assert.strictEqual(i.replies.length, 1);
});

test('allowlist is re-read on every click', async () => {
  const s = setup();
  allow(s, []);
  const i1 = fakeInteraction({ customId: 'ab:perm:k:allow', user: 'U1' });
  await s.bridge.onInteraction(i1);
  allow(s, ['U1']);
  const i2 = fakeInteraction({ customId: 'ab:perm:k:allow', user: 'U1' });
  await s.bridge.onInteraction(i2);
  assert.strictEqual(i1.deferred, 0); assert.strictEqual(i2.deferred, 1);
});

test('authorized perm click defers before the event file exists; event shape', async () => {
  // Mutation: write the event before deferUpdate -> events/ is not empty at defer time.
  const s = setup();
  allow(s, ['U1']);
  let atDefer;
  const i = fakeInteraction({ customId: 'ab:perm:%3:abc:allow', user: 'U1', messageId: 'm5', onDefer: () => { atDefer = events(s).length; } });
  await s.bridge.onInteraction(i);
  assert.strictEqual(atDefer, 0);
  assert.strictEqual(i.deferred, 1);
  const evs = events(s);
  assert.strictEqual(evs.length, 1); assert.match(evs[0], /^\d{13}-[0-9a-f]{8}\.json$/);
  assert.deepStrictEqual(readEv(s, evs[0]), { type: 'perm', key: '%3:abc', choice: 'allow', user: 'U1', message_id: 'm5', ts: s.clock.t });
  assert.deepStrictEqual(fs.readdirSync(path.join(s.dir, 'events')).filter((n) => n.endsWith('.tmp')), []);
});

test('deny click: choice deny', async () => {
  const s = setup();
  allow(s, ['U1']);
  await s.bridge.onInteraction(fakeInteraction({ customId: 'ab:perm:%3:abc:deny', user: 'U1' }));
  assert.strictEqual(readEv(s, events(s)[0]).choice, 'deny');
});

test('other ab: click becomes a click event', async () => {
  const s = setup();
  allow(s, ['U1']);
  const i = fakeInteraction({ customId: 'ab:approve:7', user: 'U1', messageId: 'm5', channelId: 'C1' });
  await s.bridge.onInteraction(i);
  assert.deepStrictEqual(readEv(s, events(s)[0]), { type: 'click', custom_id: 'ab:approve:7', user: 'U1', message_id: 'm5', channel_id: 'C1', ts: s.clock.t });
  assert.strictEqual(i.deferred, 1);
});

test('non-ab: id (plugin perm:x) does nothing at all', async () => {
  const s = setup();
  allow(s, ['U1']);
  const i = fakeInteraction({ customId: 'perm:x', user: 'U1' });
  await s.bridge.onInteraction(i);
  assert.strictEqual(i.deferred, 0); assert.deepStrictEqual(i.replies, []); assert.deepStrictEqual(events(s), []);
});

async function react(s, { emoji = '✅', user = { id: 'U1' }, msg = {}, reaction = {} } = {}) {
  const message = fakeMessage({ content: '  hello \n  world ', ...msg });
  const r = fakeReaction({ emoji, message, ...reaction });
  await s.bridge.onReaction(r, user);
  return message;
}

test('✅ by an allowlisted user on a bot message: react event with excerpt, bot adds 👀', async () => {
  const s = setup(); allow(s, ['U1']);
  const m = await react(s, { msg: { id: 'm7', content: 'x'.repeat(100) } });
  const evs = events(s);
  assert.strictEqual(evs.length, 1);
  assert.deepStrictEqual(readEv(s, evs[0]), { type: 'react', emoji: '✅', message_id: 'm7', excerpt: 'x'.repeat(80), user: 'U1', ts: s.clock.t });
  assert.deepStrictEqual(m.reacted, ['👀']);
});

test('excerpt collapses whitespace', async () => {
  const s = setup(); allow(s, ['U1']);
  await react(s);
  assert.strictEqual(readEv(s, events(s)[0]).excerpt, 'hello world');
});

test('▶️ and ▶ both give ▶️; ⏭ gives ⏭️; ❌ and 🛑 pass', async () => {
  const s = setup(); allow(s, ['U1']);
  for (const e of ['▶️', '▶', '⏭', '❌', '🛑']) await react(s, { emoji: e });
  const got = events(s).map((n) => readEv(s, n).emoji).sort();
  assert.deepStrictEqual(got, ['▶️', '▶️', '⏭️', '❌', '🛑'].sort());
});

for (const [name, opts] of [
  ['non-allowlisted user', { user: { id: 'U9' } }],
  ['a bot user', { user: { id: 'U1', bot: true } }],
  ['a message by another author', { msg: { authorId: 'OTHER' } }],
  ['a channel outside home', { msg: { channelId: 'C2' } }],
  ['a thread of another channel', { msg: { channelId: 'T9', parentId: 'C2' } }],
  ['an unknown emoji', { emoji: '👍' }],
]) {
  test(`reaction ignored: ${name}`, async () => {
    // Mutation (author case): drop the author check -> an event appears.
    const s = setup(); allow(s, ['U1']);
    const m = await react(s, opts);
    assert.deepStrictEqual(events(s), []); assert.deepStrictEqual(m.reacted, []);
  });
}

test('a message that already has the bot 👀 gets no second one', async () => {
  const s = setup(); allow(s, ['U1']);
  const m = await react(s, { msg: { hasEyes: true } });
  assert.strictEqual(events(s).length, 1); assert.deepStrictEqual(m.reacted, []);
});

test('a thread message whose parentId is home is accepted', async () => {
  const s = setup(); allow(s, ['U1']);
  await react(s, { msg: { channelId: 'T1', parentId: 'C1' } });
  assert.strictEqual(events(s).length, 1);
});

test('partial reaction and message are fetched before reading', async () => {
  const s = setup(); allow(s, ['U1']);
  const m = await react(s, { msg: { partial: true }, reaction: { partial: true } });
  assert.strictEqual(events(s).length, 1); assert.strictEqual(m.partial, false);
});

test('attach registers messageReactionAdd', () => {
  const s = setup();
  s.bridge.attach();
  assert.strictEqual(s.client.listenerCount('messageReactionAdd'), 1);
});

test('main builds the client with the four partials', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'bridge.js'), 'utf8');
  assert.match(src, /partials:\s*\[\s*Partials\.Message,\s*Partials\.Channel,\s*Partials\.Reaction,\s*Partials\.User\s*\]/);
});

test('runs of 4 and 6 backticks cannot close the block early', async () => {
  const s = setup();
  s.put(prompt(['a ```` b', 'c `````` d', 'e']));
  await s.bridge.tick();
  const c = s.client.callsOf('send')[0].payload.content;
  const inner = c.slice(c.indexOf('```\n') + 4, c.lastIndexOf('\n```'));
  assert.ok(!inner.includes('```'), inner);
  assert.strictEqual(c.split('```').length - 1, 2, c);
});

test('prompt without a configured user: no mention prefix and no <@undefined>', async () => {
  const s = setup();
  fs.writeFileSync(path.join(s.dir, 'bridge.json'), JSON.stringify({ channel: 'C1' }));
  s.put(prompt(['x']));
  await s.bridge.tick();
  const p = s.client.callsOf('send')[0].payload;
  assert.ok(p.content.startsWith('🔐 w1 wants to run Bash command'), p.content);
  assert.ok(!p.content.includes('undefined'));
  assert.deepStrictEqual(p.allowedMentions, { parse: [] });
});

// ---- presence op: the bot's custom status ----
const custom = (state) => ({ activities: [{ type: 4, name: 'custom', state }], status: 'online' });

for (const ops of [false, true]) {
  test(`presence op sets the custom status once, removes the file, logs it (ops: ${ops})`, async () => {
    const s = setup({ ops });
    s.put({ op: 'presence', text: 'wk 1%' });
    await s.bridge.tick();
    assert.deepStrictEqual(s.client.presences, [custom('wk 1%')]);
    assert.deepStrictEqual(s.files(), []); assert.deepStrictEqual(s.failed(), []);
    assert.ok(s.logs.includes('presence wk 1%'), s.logs.join('|'));
  });
}

test('onReady re-applies the last presence; before any presence op it does not', async () => {
  const s = setup();
  await s.bridge.onReady();
  assert.deepStrictEqual(s.client.presences, []);
  s.put({ op: 'presence', text: 'wk 2%' });
  await s.bridge.tick();
  await s.bridge.onReady();
  assert.deepStrictEqual(s.client.presences, [custom('wk 2%'), custom('wk 2%')]);
});

test('a restarted bridge re-applies the saved presence on ready; a fresh dir does not', async () => {
  const s = setup();
  s.put({ op: 'presence', text: 'wk 4%' });
  await s.bridge.tick();
  assert.strictEqual(s.st().presence, 'wk 4%');
  const client2 = new FakeClient({ guildId: 'G1' });
  const b2 = createBridge({ dir: s.dir, client: client2, log: () => {}, now: () => s.clock.t });
  await b2.onReady();
  assert.deepStrictEqual(client2.presences, [custom('wk 4%')]);
  const f = setup();
  await f.bridge.onReady();
  assert.deepStrictEqual(f.client.presences, []);
});

test('a presence op is cut to 128 characters', async () => {
  const s = setup();
  s.put({ op: 'presence', text: 'x'.repeat(200) });
  await s.bridge.tick();
  assert.strictEqual(s.client.presences[0].activities[0].state.length, 128);
});

test('setPresence throwing is logged and consumed; the next op still goes', async () => {
  const s = setup();
  s.client.presenceError = new Error('boom');
  s.put({ op: 'presence', text: 'wk 3%' });
  s.put(post('after'));
  await s.bridge.tick();
  assert.ok(s.logs.includes('presence failed: boom'), s.logs.join('|'));
  assert.deepStrictEqual(s.files(), []); assert.deepStrictEqual(s.failed(), []);
  assert.strictEqual(s.client.callsOf('send').length, 1);
});

test('a presence op without a non-empty string text goes to failed/', async () => {
  const s = setup();
  s.put({ op: 'presence', text: '' });
  s.put({ op: 'presence', text: 5 });
  s.put({ op: 'presence' });
  await s.bridge.tick();
  assert.strictEqual(s.failed().filter((n) => n.endsWith('.json')).length, 3);
  assert.deepStrictEqual(s.client.presences, []);
});

// ---- dialog op, confirm step, toggles, replies ----
const KEY = 'p12-0123456789abcdef';
const ID = (suffix) => `ab:dlg:${KEY}:${suffix}`;
test('dialog custom-id grammar: the sample ids the Python side reuses match the bridge DLG_RE', () => {
  // Mutation: let DLG_RE accept t<n>:confirm / t<n>:cancel (the two negatives) or break it (e.g. drop the `t`) -> a sample id stops matching and this test fails.
  for (const id of [ID('1'), ID('2:confirm'), ID('2:cancel'), ID('t3'), ID('submit'), ID('reply')]) assert.ok(DLG_RE.test(id), id);
  for (const id of [ID('x'), ID('t3:cancel:x'), 'ab:dlg:p12-0123456789abcde:1', 'ab:dlg:q12-0123456789abcdef:1', ID('t3:confirm'), ID('t3:cancel')]) assert.ok(!DLG_RE.test(id), id);
});
const btn = (suffix, style, label) => ({ label, style, custom_id: ID(suffix) });
const dlg = (extra = {}) => ({ op: 'dialog', key: KEY, text: 'Pick one', mention_user: false, rows: [[btn('1', 1, '1. Yes'), btn('2', 4, '2. Always')]], ...extra });
const plainRows = (rows) => rows.map((r) => ({ type: 1, components: r.map((b) => ({ type: 2, style: b.style, label: b.label, custom_id: b.custom_id })) }));

test('dialog op in project mode: sent to the home channel with the rows, id kept in dialogs', async () => {
  const s = setup();
  s.put(dlg());
  await s.bridge.tick();
  const sent = s.client.callsOf('send')[0];
  assert.strictEqual(sent.target, 'C1');
  assert.strictEqual(sent.payload.content, 'Pick one');
  assert.deepStrictEqual(sent.payload.components, plainRows(dlg().rows));
  assert.strictEqual(s.st().dialogs[KEY], 'm1');
  assert.deepStrictEqual(s.files(), []);
});

test('dialog op: mention_user prepends <@user>, text over 2000 spills to full.md, 200 newest ids kept', async () => {
  const s = setup();
  s.put(dlg({ mention_user: true, text: 'x'.repeat(3000) }));
  await s.bridge.tick();
  const p = s.client.callsOf('send')[0].payload;
  assert.ok(p.content.length <= 2000);
  assert.ok(p.content.endsWith(SPILL_LINE));
  assert.strictEqual(p.files.length, 1);
  assert.ok(p.content.startsWith('<@U1> xxx'));
  assert.deepStrictEqual(p.allowedMentions, { users: ['U1'] });
  for (let n = 0; n < 205; n++) { s.put(dlg({ key: `p${n}-0123456789abcdef`, rows: [] })); }
  await s.bridge.tick();
  assert.strictEqual(Object.keys(s.st().dialogs).length, 200);
  assert.ok(!(KEY in s.st().dialogs));
});

test('dialog op in ops mode goes to #approvals, not the command center', async () => {
  const s = setup({ ops: true });
  fs.writeFileSync(path.join(s.dir, 'bridge.json'), JSON.stringify({ command_center: 'CC', approvals: 'AP', user: 'U1' }));
  s.put(dlg());
  await s.bridge.tick();
  assert.strictEqual(s.client.callsOf('send')[0].target, 'AP');
});

test('edit finds a dialog key: with rows keeps those components, without removes them', async () => {
  const s = setup();
  s.put(dlg()); await s.bridge.tick();
  const rows = [[btn('submit', 3, 'Submit')]];
  s.put({ op: 'edit', key: KEY, text: 'Picked', rows }); await s.bridge.tick();
  let e = s.client.callsOf('edit').pop();
  assert.strictEqual(e.target, 'm1');
  assert.deepStrictEqual([e.payload.content, e.payload.components], ['Picked', plainRows(rows)]);
  s.put({ op: 'edit', key: KEY, text: 'Done' }); await s.bridge.tick();
  e = s.client.callsOf('edit').pop();
  assert.deepStrictEqual(e.payload.components, []);
});

test('an edit of a dialog disarms its reply: a later reply to the answered message sends no event', async () => {
  // Mutation: drop the reply_armed cleanup in opEdit -> the reply after the edit writes a reply event.
  const s = setup(); allow(s, ['U1']);
  s.put(dlg()); await s.bridge.tick();
  s.put(dlg({ key: 'p13-0123456789abcdef', rows: [] })); await s.bridge.tick();
  await s.bridge.onInteraction(fakeInteraction({ customId: ID('reply'), user: 'U1', messageId: 'm7' }));
  await s.bridge.onInteraction(fakeInteraction({ customId: 'ab:dlg:p13-0123456789abcdef:reply', user: 'U1', messageId: 'm8' }));
  s.put({ op: 'edit', key: KEY, text: 'answered at the terminal' }); await s.bridge.tick();
  assert.deepStrictEqual(s.st().reply_armed, { m8: 'p13-0123456789abcdef' });   // only the edited dialog's entry went
  await s.bridge.onMessage(fakeReply({ id: 'r1', content: 'too late', ref: 'm7' }));
  assert.deepStrictEqual(events(s), []);
  await s.bridge.onMessage(fakeReply({ id: 'r2', content: 'still armed', ref: 'm8' }));
  assert.strictEqual(events(s).length, 1);
});

test('click on a style-4 option: ephemeral confirm step, no event', async () => {
  // Mutation: write the click event at once for style 4 -> the "no events" assertion fails.
  const s = setup(); allow(s, ['U1']);
  const i = fakeInteraction({ customId: ID('2'), user: 'U1', component: { style: 4, label: '2. Always allow npm' } });
  await s.bridge.onInteraction(i);
  assert.deepStrictEqual(events(s), []);
  assert.strictEqual(i.replies.length, 1);
  const r = i.replies[0];
  assert.strictEqual(r.content, 'this allows Always allow npm from now on');
  assert.strictEqual(r.flags, 64);
  assert.deepStrictEqual(r.components, [{ type: 1, components: [
    { type: 2, style: 4, label: 'Confirm', custom_id: ID('2:confirm') },
    { type: 2, style: 2, label: 'Cancel', custom_id: ID('2:cancel') },
  ] }]);
});

test('click on a non-permanent option: deferred, one click event', async () => {
  const s = setup(); allow(s, ['U1']);
  const i = fakeInteraction({ customId: ID('1'), user: 'U1', messageId: 'm5', component: { style: 1, label: '1. Yes' } });
  await s.bridge.onInteraction(i);
  assert.strictEqual(i.deferred, 1);
  assert.deepStrictEqual(readEv(s, events(s)[0]), { type: 'click', custom_id: ID('1'), user: 'U1', message_id: 'm5', channel_id: 'C1', ts: s.clock.t });
});

test('confirm: ephemeral becomes Sent. and one click event with the full id; cancel: Cancelled., no event', async () => {
  const s = setup(); allow(s, ['U1']);
  const c = fakeInteraction({ customId: ID('2:confirm'), user: 'U1', ephemeral: true });
  await s.bridge.onInteraction(c);
  assert.strictEqual(c.updates[0].content, 'Sent.'); assert.deepStrictEqual(c.updates[0].components, []);
  assert.strictEqual(events(s).length, 1);
  assert.strictEqual(readEv(s, events(s)[0]).custom_id, ID('2:confirm'));
  const x = fakeInteraction({ customId: ID('2:cancel'), user: 'U1', ephemeral: true });
  await s.bridge.onInteraction(x);
  assert.strictEqual(x.updates[0].content, 'Cancelled.');
  assert.strictEqual(events(s).length, 1);
});

const toggleRows = () => plainRows([[btn('t1', 2, 'A'), btn('t2', 3, 'B'), btn('t3', 2, 'C')], [btn('submit', 1, 'Submit')]]);
test('toggle: updates in place, flips only that button 2<->3, no event', async () => {
  // Mutation: flip every button -> the "others unchanged" assertion fails.
  const s = setup(); allow(s, ['U1']);
  const i = fakeInteraction({ customId: ID('t1'), user: 'U1', component: { style: 2, label: 'A' }, components: toggleRows() });
  await s.bridge.onInteraction(i);
  assert.deepStrictEqual(events(s), []);
  const want = toggleRows(); want[0].components[0].style = 3;
  assert.deepStrictEqual(i.updates[0].components, want);
  const j = fakeInteraction({ customId: ID('t2'), user: 'U1', component: { style: 3, label: 'B' }, components: toggleRows() });
  await s.bridge.onInteraction(j);
  const want2 = toggleRows(); want2[0].components[1].style = 2;
  assert.deepStrictEqual(j.updates[0].components, want2);
});

test('toggle logs the custom id, the label and the new style', async () => {
  // Mutation: drop the say() in the toggle branch -> no log line names the button.
  const s = setup(); allow(s, ['U1']);
  const i = fakeInteraction({ customId: ID('t2'), user: 'U1', component: { style: 2, label: 'B' }, components: toggleRows() });
  await s.bridge.onInteraction(i);
  const line = s.logs.find((l) => l.startsWith('toggle '));
  assert.ok(line, s.logs.join('\n'));
  assert.ok(line.includes(ID('t2')) && line.includes('"B"') && line.endsWith('-> 2'), line);
});

test('submit logs the picks and the label and style of every t<n> button', async () => {
  // Mutation: drop the say() in the submit branch -> no line carries the button states.
  const s = setup(); allow(s, ['U1']);
  const rows = plainRows([[btn('t1', 3, '1. Apple'), btn('t2', 2, '2. Pear'), btn('t3', 3, '3. Plum')], [btn('submit', 1, 'Submit')]]);
  const i = fakeInteraction({ customId: ID('submit'), user: 'U1', messageId: 'm5', components: rows });
  await s.bridge.onInteraction(i);
  const line = s.logs.find((l) => l.startsWith('submit '));
  assert.ok(line, s.logs.join('\n'));
  assert.ok(line.includes('picks [1,3]'), line);
  assert.ok(line.includes('t1 "1. Apple" 3') && line.includes('t2 "2. Pear" 2') && line.includes('t3 "3. Plum" 3'), line);
  assert.ok(!line.includes('Submit"'), line);
});

test('click on the t3 sample id toggles button 3 in place', async () => {
  const s = setup(); allow(s, ['U1']);
  const rows = plainRows([[btn('t3', 2, 'C')]]);
  const i = fakeInteraction({ customId: ID('t3'), user: 'U1', component: { style: 2, label: 'C' }, components: rows });
  await s.bridge.onInteraction(i);
  assert.strictEqual(i.updates[0].components[0].components[0].style, 3);
  assert.deepStrictEqual(events(s), []);
});

test('submit: one click event with picks = style-3 toggles ascending', async () => {
  const s = setup(); allow(s, ['U1']);
  const rows = plainRows([[btn('t1', 3, 'A'), btn('t2', 2, 'B'), btn('t10', 3, 'C')], [btn('submit', 1, 'Submit')]]);
  const i = fakeInteraction({ customId: ID('submit'), user: 'U1', messageId: 'm5', components: rows });
  await s.bridge.onInteraction(i);
  assert.strictEqual(events(s).length, 1);
  const ev = readEv(s, events(s)[0]);
  assert.deepStrictEqual([ev.type, ev.custom_id, ev.picks], ['click', ID('submit'), [1, 10]]);
});

test('reply button arms the message; no event', async () => {
  const s = setup(); allow(s, ['U1']);
  const i = fakeInteraction({ customId: ID('reply'), user: 'U1', messageId: 'm7' });
  await s.bridge.onInteraction(i);
  assert.strictEqual(i.replies[0].content, 'Reply to that message with your answer.');
  assert.strictEqual(i.replies[0].flags, 64);
  assert.deepStrictEqual(events(s), []);
  assert.strictEqual(s.st().reply_armed.m7, KEY);
});

test('reply by an allowlisted user to an armed message: one reply event, then disarmed', async () => {
  // Mutation: skip the disarm -> the second reply writes an event.
  const s = setup(); allow(s, ['U1']);
  await s.bridge.onInteraction(fakeInteraction({ customId: ID('reply'), user: 'U1', messageId: 'm7' }));
  await s.bridge.onMessage(fakeReply({ id: 'r1', content: '  the answer  ', ref: 'm7' }));
  assert.strictEqual(events(s).length, 1);
  assert.deepStrictEqual(readEv(s, events(s)[0]), { type: 'reply', key: KEY, text: 'the answer', user: 'U1', message_id: 'm7', ts: s.clock.t });
  assert.deepStrictEqual(s.st().reply_armed, {});
  await s.bridge.onMessage(fakeReply({ id: 'r2', content: 'again', ref: 'm7' }));
  assert.strictEqual(events(s).length, 1);
});

test('reply text is cut to 1000 characters', async () => {
  const s = setup(); allow(s, ['U1']);
  await s.bridge.onInteraction(fakeInteraction({ customId: ID('reply'), user: 'U1', messageId: 'm7' }));
  await s.bridge.onMessage(fakeReply({ content: 'y'.repeat(1500), ref: 'm7' }));
  assert.strictEqual(readEv(s, events(s)[0]).text.length, 1000);
});

test('messages that write nothing: unarmed, non-allowlisted (mutation: skip the allowlist), bot, empty', async () => {
  const s = setup(); allow(s, ['U1']);
  await s.bridge.onInteraction(fakeInteraction({ customId: ID('reply'), user: 'U1', messageId: 'm7' }));
  await s.bridge.onMessage(fakeReply({ ref: 'm8' }));                       // unarmed
  await s.bridge.onMessage(fakeReply({ ref: null }));                       // no reference
  await s.bridge.onMessage(fakeReply({ authorId: 'U2', ref: 'm7' }));       // not allowlisted
  await s.bridge.onMessage(fakeReply({ bot: true, ref: 'm7' }));            // a bot
  await s.bridge.onMessage(fakeReply({ content: '   ', ref: 'm7' }));       // empty
  assert.deepStrictEqual(events(s), []);
  assert.strictEqual(s.st().reply_armed.m7, KEY);                           // still armed after all of those
});

test('dlg and gate clicks of an allowlisted user become click events in both modes; others get Not authorized.', async () => {
  for (const ops of [false, true]) {
    const s = setup({ ops }); allow(s, ['U1']);
    for (const id of [ID('submit'), 'ab:gate:p3-0123456789abcdef:ok']) {
      const i = fakeInteraction({ customId: id, user: 'U1', components: [] });
      await s.bridge.onInteraction(i);
      assert.strictEqual(i.deferred, 1, `${ops} ${id}`);
    }
    assert.strictEqual(events(s).length, 2);
    const n = fakeInteraction({ customId: ID('2:confirm'), user: 'U2', ephemeral: true });
    await s.bridge.onInteraction(n);
    assert.strictEqual(n.replies[0].content, 'Not authorized.');
    assert.strictEqual(events(s).filter((f) => readEv(s, f).user === 'U2').length, 0);
  }
});

test('permanent option: unknown style fails closed, the stored row decides over the click', async () => {
  // Mutation: decide from i.component?.style === 4 only -> the first two cases write an event / no confirm step.
  const s = setup(); allow(s, ['U1']);
  const bare = fakeInteraction({ customId: ID('2'), user: 'U1' });                 // no component, no stored row
  await s.bridge.onInteraction(bare);
  const row = plainRows([[btn('1', 1, '1. Yes'), btn('2', 4, '2. Always allow npm')]]);
  const stale = fakeInteraction({ customId: ID('2'), user: 'U1', component: { style: 1, label: 'x' }, components: row });
  await s.bridge.onInteraction(stale);
  assert.deepStrictEqual(events(s), []);
  assert.strictEqual(bare.replies[0].components[0].components[0].custom_id, ID('2:confirm'));
  assert.strictEqual(stale.replies[0].content, 'this allows Always allow npm from now on');
  const plain = fakeInteraction({ customId: ID('1'), user: 'U1', components: row });   // stored row says style 1: an event
  await s.bridge.onInteraction(plain);
  assert.strictEqual(events(s).length, 1);
});

test('a reply is disarmed only after its event is written', async () => {
  // Mutation: delete the armed entry before writeEvent -> a failed write loses the reply for good.
  const s = setup(); allow(s, ['U1']);
  await s.bridge.onInteraction(fakeInteraction({ customId: ID('reply'), user: 'U1', messageId: 'm7' }));
  fs.writeFileSync(path.join(s.dir, 'events'), 'x');                       // a file where the events dir should be: the write fails
  await assert.rejects(s.bridge.onMessage(fakeReply({ content: 'a', ref: 'm7' })));
  assert.strictEqual(s.st().reply_armed.m7, KEY);
  fs.rmSync(path.join(s.dir, 'events'));
  await s.bridge.onMessage(fakeReply({ content: 'a', ref: 'm7' }));
  assert.strictEqual(events(s).length, 1);
  assert.deepStrictEqual(s.st().reply_armed, {});
});

test('card: pin 403 on create keeps the card, logs once, and the next card op pins it', async () => {
  const s = setup({ ops: true });
  s.client.failNext('pin', { status: 403, message: 'Missing Permissions' });
  s.put({ op: 'card', text: 'v1' }); await s.bridge.tick();
  assert.ok(s.st().card_message_id);
  assert.strictEqual(s.st().card_pinned, false);
  assert.deepStrictEqual(s.files(), []);
  assert.strictEqual(s.failed().length, 0);
  assert.strictEqual(s.logs.filter((l) => l.startsWith('pin failed: grant Pin Messages (')).length, 1, s.logs.join('|'));
  s.clock.t += 31000; s.put({ op: 'card', text: 'v2' }); await s.bridge.tick();
  assert.strictEqual(s.client.callsOf('pin').length, 2);
  assert.strictEqual(s.st().card_pinned, true);
  s.clock.t += 31000; s.put({ op: 'card', text: 'v3' }); await s.bridge.tick();
  assert.strictEqual(s.client.callsOf('pin').length, 2); // pinned: no third call
});

test('card: a pinned card (card_pinned true) gets no pin call on edit', async () => {
  // Mutation: drop the card_pinned === false check in doCard -> pin called on every edit.
  const s = setup({ ops: true });
  s.put({ op: 'card', text: 'v1' }); await s.bridge.tick();
  assert.strictEqual(s.st().card_pinned, true);
  s.clock.t += 31000; s.put({ op: 'card', text: 'v2' }); await s.bridge.tick();
  assert.strictEqual(s.client.callsOf('edit').length, 1);
  assert.strictEqual(s.client.callsOf('pin').length, 1);
});

test('card: legacy state without card_pinned gets no pin call on edit', async () => {
  // Mutation: drop the card_pinned === false check in doCard -> pin called when the key is absent.
  const s = setup({ ops: true });
  s.put({ op: 'card', text: 'v1' }); await s.bridge.tick();
  const f = path.join(s.dir, 'bridge-state.json');
  const old = JSON.parse(fs.readFileSync(f, 'utf8')); delete old.card_pinned;
  fs.writeFileSync(f, JSON.stringify(old));
  const b2 = createBridge({ dir: s.dir, client: s.client, ops: true, log: () => {}, now: () => s.clock.t, sleep: async () => {} });
  s.clock.t += 31000; s.put({ op: 'card', text: 'v2' }); await b2.tick();
  assert.strictEqual(s.client.callsOf('edit').length, 1);
  assert.strictEqual(s.client.callsOf('pin').length, 1);
});

test('card: two failed pin retries log one pin failed line', async () => {
  const s = setup({ ops: true });
  s.client.failNext('pin', { status: 403, message: 'Missing Permissions' }, 3);
  s.put({ op: 'card', text: 'v1' }); await s.bridge.tick();
  s.clock.t += 31000; s.put({ op: 'card', text: 'v2' }); await s.bridge.tick();
  s.clock.t += 31000; s.put({ op: 'card', text: 'v3' }); await s.bridge.tick();
  assert.strictEqual(s.client.callsOf('pin').length, 3);
  assert.strictEqual(s.logs.filter((l) => l.startsWith('pin failed')).length, 1, s.logs.join('|'));
  assert.deepStrictEqual(s.files(), []);
  assert.strictEqual(s.failed().length, 0);
});

// ---- the pinned "Needs you" card (S4 b)
const needsYou = (text, extra = {}) => ({ op: 'needs_you', text, rows: [[{ label: '1', style: 2, custom_id: 'ab:desk:q1:opt:0' }]], ...extra });

test('a needs_you op makes and pins one message, then edits it', async () => {
  const s = setup();
  s.put(needsYou('Needs you: one'));
  await s.bridge.tick();
  const sends = s.client.callsOf('send');
  assert.strictEqual(sends.length, 1);
  assert.deepStrictEqual(sends[0].payload, { content: 'Needs you: one', allowedMentions: { parse: [] },
    components: [{ type: 1, components: [{ type: 2, style: 2, label: '1', custom_id: 'ab:desk:q1:opt:0' }] }] });
  const id = s.st().needs_you_msg;
  assert.deepStrictEqual(s.client.callsOf('pin').map((c) => c.target), [id]);
  s.put(needsYou('Needs you: two', { rows: [] }));
  await s.bridge.tick();
  assert.strictEqual(s.client.callsOf('send').length, 1);
  assert.deepStrictEqual(s.client.callsOf('edit').map((c) => [c.target, c.payload.content, c.payload.components]), [[id, 'Needs you: two', []]]);
  assert.deepStrictEqual([s.st().needs_you_msg, s.files(), s.failed()], [id, [], []]);
});

test('a deleted pinned message is made again', async () => {
  const s = setup();
  s.put(needsYou('one'));
  await s.bridge.tick();
  const first = s.st().needs_you_msg;
  s.client.failNext('fetchMessage', { status: 404, code: 10008 });
  s.put(needsYou('two'));
  await s.bridge.tick();
  const second = s.st().needs_you_msg;
  assert.notStrictEqual(second, first);
  assert.strictEqual(s.client.callsOf('send').length, 2);
  assert.deepStrictEqual(s.client.callsOf('pin').map((c) => c.target), [first, second]);
  assert.deepStrictEqual(s.failed(), []);
});

test('needs_you: a pin failure logs one pin failed line and the message stays', async () => {
  const s = setup();
  s.client.failNext('pin', { status: 403, code: 50013 });
  s.put(needsYou('one'));
  await s.bridge.tick();
  assert.strictEqual(s.logs.filter((l) => l.includes('pin failed')).length, 1);
  assert.ok(s.st().needs_you_msg);
  assert.deepStrictEqual([s.files(), s.failed()], [[], []]);
});

test('an unresolved link is drawn again after the card posts', async () => {
  const s = setup();
  const feedFile = path.join(s.dir, 'feed.jsonl');
  const bridge = createBridge({ dir: s.dir, client: s.client, log: () => {}, now: () => s.clock.t, sleep: async () => {},
    desk: { feedFile, add: async () => ({ running: true }), start: async () => {} } });
  await bridge.tick(); // first run: starts at the end of the (not yet written) feed
  const card = { id: 'c5', type: 'question', text: 'q?', buttons: [] };
  fs.writeFileSync(feedFile, `${JSON.stringify({ src: 'desk', kind: 'card', card })}\n`);
  s.put(needsYou('open {{c5}}'));
  await bridge.tick();
  const id = s.st().needs_you_msg;
  const mid = Object.keys(s.st().desk_msgs).find((k) => s.st().desk_msgs[k] === 'c5');
  assert.strictEqual(s.client.messages.get(id).content, `open <https://discord.com/channels/G1/C1/${mid}>`);
  assert.strictEqual(s.client.callsOf('edit').length, 1);
  assert.strictEqual(s.st().needs_you, null);
  await bridge.tick();
  assert.strictEqual(s.client.callsOf('edit').length, 1); // resolved: not drawn again
  });

// ---- S4 a: the sent-text log ----
const sentRows = () => { try { return fs.readFileSync(process.env.AB_SENT_LOG, 'utf8').trim().split('\n').map((l) => JSON.parse(l)); } catch { return []; } };
const freshLog = () => fs.rmSync(process.env.AB_SENT_LOG, { force: true });
const brief = (r) => [r.path, r.writer, r.passed, r.headline];

test('sent log: a post logs one board row, writer the project dir; a failed send logs none', async () => {
  const s = setup(); freshLog();
  s.put(post('✅ S2: merged'));
  s.put(post('lost')); 
  s.client.failNext('send', { status: 403 });
  await s.bridge.tick();
  assert.deepStrictEqual(sentRows().map(brief), [['board', path.basename(s.dir), true, 'lost']]);
});

test('sent log: passed is the post-caps shape check of what was sent', async () => {
  const s = setup(); freshLog();
  s.put(post(`no icon\n${'word '.repeat(100)}`));
  await s.bridge.tick();
  assert.deepStrictEqual(sentRows().map((r) => r.passed), [false]);
});

test('sent log: the mention prefix and thread link are not part of the shape check', async () => {
  const s = setup(); freshLog();
  s.put({ op: 'thread', key: 't1', title: 'S2' });
  s.put(post('⏸ S2: merge waiting\n**Merge it?**\n• tests green', { mention_user: true, link_thread_key: 't1' }));
  s.put(post('✅ S2: merged\nnothing needed', { link_thread_key: 't1' }));
  await s.bridge.tick();
  const rows = sentRows();
  assert.deepStrictEqual(rows.map((r) => r.passed), [true, true]);
  assert.ok(rows[0].headline.startsWith('<@'), rows[0].headline); // the log still records what was sent
});

test('sent log: a desk card logs an engine row', async () => {
  const s = setup(); freshLog();
  const feed = path.join(s.dir, 'feed.jsonl');
  const bridge = createBridge({ dir: s.dir, client: s.client, now: () => s.clock.t, sleep: async () => {}, desk: { feedFile: feed, add: async () => ({ running: true }), start: async () => {} } });
  await bridge.tick(); // the first pass only notes where the feed ends
  fs.appendFileSync(feed, `${JSON.stringify({ src: 'desk', kind: 'card', card: { id: 'c1', type: 'reply', text: 'ℹ️ hi', buttons: [] } })}\n`);
  await bridge.tick();
  assert.deepStrictEqual(sentRows().map(brief), [['engine', path.basename(s.dir), true, 'ℹ️ hi']]);
});

test('sent log: the ireply fallback post logs a bridge row; ops writer is _ops', async () => {
  const s = setup({ ops: true }); freshLog();
  fs.writeFileSync(path.join(s.dir, 'bridge.json'), JSON.stringify({ command_center: 'CC', approvals: 'AP', user: 'U1' }));
  s.put({ op: 'ireply', iid: 'nope', content: 'ℹ️ done' });
  await s.bridge.tick();
  assert.deepStrictEqual(sentRows().map(brief), [['bridge', '_ops', true, 'ℹ️ done']]); // the iid is unknown: the fallback post
});

test('sent log: an interaction answer logs a bridge row', async () => {
  const s = setup(); freshLog();
  await s.bridge.onInteraction(fakeInteraction({ customId: 'ab:perm:x:allow', user: 'nobody' }));
  assert.deepStrictEqual(sentRows().map((r) => [r.path, r.headline]), [['bridge', 'Not authorized.']]);
});
