'use strict';
const test = require('node:test');
const assert = require('node:assert');
const cp = require('node:child_process');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createBridge } = require('../bridge');
const deskLib = require('../lib/desk');
const { FakeClient, fakeInteraction } = require('./fake-client');

// <base>/discord/p with its feed file at <base>/feed/p.jsonl, as on disk; a fake desk records the rows.
function setup({ running = true, desk = true } = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'dbdesk-'));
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
  const feed = (card) => fs.appendFileSync(fake.feedFile, JSON.stringify({ ts: 1, src: 'desk', project: 'p', spec: '', kind: 'card', tier: 'routine', text: card.text, refs: {}, card }) + '\n');
  const st = () => JSON.parse(fs.readFileSync(path.join(dir, 'bridge-state.json'), 'utf8'));
  return { base, dir, client, clock, bridge, rows, starts, feed, st, sends: () => client.callsOf('send').filter((c) => c.target === 'C1') };
}
const msg = (o) => ({ id: o.id || '1111111', author: { id: o.user || 'U1', bot: false }, content: o.text, channelId: o.channel || 'C1', channel: { id: o.channel || 'C1' }, reference: o.ref ? { messageId: o.ref } : null });

test('feedFile sits beside the discord dir under the same base', () => {
  assert.strictEqual(deskLib.feedFile('/s/discord/agent-board'), '/s/feed/agent-board.jsonl');
});

test('a home-channel message from an allowlisted user is one user row; others write nothing', async () => {
  const s = setup();
  await s.bridge.onMessage(msg({ id: '2000001', text: ' status ' }));
  await s.bridge.onMessage(msg({ id: '2000002', text: 'hi', user: 'U9' })); // not allowlisted
  await s.bridge.onMessage(msg({ id: '2000003', text: 'hi', channel: 'C7' })); // another channel
  await s.bridge.onMessage({ ...msg({ id: '2000004', text: 'bot' }), author: { id: 'U1', bot: true } });
  assert.deepStrictEqual(s.rows, [{ source: 'user', source_id: '2000001', payload: { text: 'status', message_id: '2000001', author_id: 'U1', reply_card: null } }]);
});

test('with no desk (TC_DESK=0) a home-channel message writes nothing', async () => {
  const s = setup({ desk: false });
  await s.bridge.onMessage(msg({ id: '2000001', text: 'status' }));
  assert.deepStrictEqual(s.rows, []);
});

test('cards post oldest first, once each, with their buttons; a reply to a card names it', async () => {
  const s = setup();
  await s.bridge.tick(); // first run: starts at the end of the (empty) feed
  s.feed({ id: 'c1', type: 'reply', text: 'paused · 1 spec', buttons: [] });
  s.feed({ id: 'c2', type: 'question', text: 'alpha: tests red', buttons: [{ label: 'approve', style: 3, custom_id: 'ab:desk:c2:opt:0' }, { label: 'deny', style: 2, custom_id: 'ab:desk:c2:opt:1' }] });
  await s.bridge.tick();
  await s.bridge.tick();
  const sends = s.sends();
  assert.strictEqual(sends.length, 2);
  assert.strictEqual(sends[0].payload.content, 'paused · 1 spec');
  assert.deepStrictEqual(sends[1].payload.components[0].components.map((b) => [b.label, b.style, b.custom_id]), [['approve', 3, 'ab:desk:c2:opt:0'], ['deny', 2, 'ab:desk:c2:opt:1']]);
  const posted = Object.entries(s.st().desk_msgs).find(([, c]) => c === 'c2')[0];
  await s.bridge.onMessage(msg({ id: '2000009', text: 'deny', ref: posted }));
  assert.strictEqual(s.rows.at(-1).payload.reply_card, 'c2');
});

test('a restarted bridge posts only the cards it has not posted', async () => {
  const s = setup();
  await s.bridge.tick();
  s.feed({ id: 'c1', type: 'reply', text: 'one', buttons: [] });
  await s.bridge.tick();
  s.feed({ id: 'c2', type: 'reply', text: 'two', buttons: [] });
  const again = createBridge({ dir: s.dir, client: s.client, log: () => {}, now: () => s.clock.t, sleep: async () => {}, desk: { feedFile: deskLib.feedFile(s.dir), add: async () => ({ running: true }), start: async () => {} } });
  await again.tick();
  assert.deepStrictEqual(s.sends().map((c) => c.payload.content), ['one', 'two']);
});

test('a desk tap from an allowlisted user is one button row; from anyone else Not authorized and no row', async () => {
  const s = setup();
  const i = fakeInteraction({ customId: 'ab:desk:c2:opt:1', user: 'U1', messageId: 'm5', id: '3000001' });
  await s.bridge.onInteraction(i);
  assert.strictEqual(i.deferred, 1);
  assert.deepStrictEqual(s.rows, [{ source: 'button', source_id: '3000001', payload: { custom_id: 'ab:desk:c2:opt:1', message_id: 'm5', author_id: 'U1' } }]);
  const j = fakeInteraction({ customId: 'ab:desk:c2:opt:1', user: 'U9', id: '3000002' });
  await s.bridge.onInteraction(j);
  assert.strictEqual(s.rows.length, 1);
  assert.match(String(j.replies[0]?.content), /Not authorized/);
});

test('engine not running: one notice and one start a minute', async () => {
  const s = setup({ running: false });
  await s.bridge.onMessage(msg({ id: '2000001', text: 'status' }));
  await s.bridge.onMessage(msg({ id: '2000002', text: 'queue' }));
  assert.strictEqual(s.rows.length, 2); // rows are written all the same
  assert.strictEqual(s.starts.length, 1);
  assert.deepStrictEqual(s.sends().map((c) => c.payload.content), ['engine not running; starting it']);
  s.clock.t += 60001;
  await s.bridge.onMessage(msg({ id: '2000003', text: 'queue' }));
  assert.strictEqual(s.starts.length, 2);
});

// ---- pings: a question card (a parked wait, or the failed on-demand lead's retry|drop) calls the user; no other card does.
const engineCards = require('../../../engine/lib/desk/cards'); // the real producer of card objects (pure)
// A failed lead's card line as the engine wrote it to a scratch feed: lifecycle failAsk opens a wait, questionCards posts it.
const FAILED_LEAD = { id: 'c3', type: 'question', text: 'on-demand lead: on-demand lead for "write the spec" failed: start failed: boom (window claude)\nI recommend: retry (low): a retry starts a fresh lead',
  buttons: [{ label: 'retry', style: 3, custom_id: 'ab:desk:c3:opt:0' }, { label: 'drop', style: 2, custom_id: 'ab:desk:c3:opt:1' }] };
const wait = (o) => ({ spec: 'docs/superpowers/specs/alpha.md', question: 'tests are red', options: 'approve|deny', recommendation: null, step: 'integrate', ...o });
async function posted(s, cards) {
  await s.bridge.tick();
  for (const c of cards) s.feed(c);
  await s.bridge.tick();
  return s.sends().map((c) => c.payload);
}

// mutations: drop the question check -> no ping; ping every card -> the second half fails
test('a question card and a failed-lead card ping the user, and only the user', async () => {
  const cards = [engineCards.question('c1', wait()), engineCards.question('c2', wait({ step: 'core:hold:h1' })), FAILED_LEAD];
  const sent = await posted(setup(), cards);
  assert.deepStrictEqual(sent.map((p) => p.content), cards.map((c) => `<@U1> ${c.text}`));
  assert.deepStrictEqual(sent.map((p) => p.allowedMentions), cards.map(() => ({ users: ['U1'] })));
  assert.strictEqual(sent[2].components[0].components.length, 2); // the buttons stay
});

test('no other card pings, whatever its text holds', async () => {
  const cards = [engineCards.reply('c1', 'status for <@U1> @everyone'), engineCards.confirm('c2', 'skip alpha', '0123456789ab'),
    engineCards.lead('c3', 'started', 'write the spec'), engineCards.lead('c4', 'waiting', 'x'), engineCards.lead('c5', 'done', 'x')];
  const sent = await posted(setup(), cards);
  assert.deepStrictEqual(sent.map((p) => p.content), cards.map((c) => c.text));
  assert.deepStrictEqual(sent.map((p) => p.allowedMentions), cards.map(() => ({ parse: [] })));
});

test('a question card at the card limit keeps its ping within one Discord message; with no user there is no ping', async () => {
  const long = engineCards.question('c1', wait({ question: 'q'.repeat(5000) }));
  const s = setup();
  fs.writeFileSync(path.join(s.dir, 'bridge.json'), JSON.stringify({ channel: 'C1', user: '12345678901234567890' }));
  const [p] = await posted(s, [long]);
  assert.ok(p.content.startsWith('<@12345678901234567890> ') && p.content.endsWith('…') && p.content.length <= 2000);
  const n = setup();
  fs.writeFileSync(path.join(n.dir, 'bridge.json'), JSON.stringify({ channel: 'C1' }));
  const [q] = await posted(n, [engineCards.question('c1', wait())]);
  assert.deepStrictEqual([q.content.startsWith('<@'), q.allowedMentions], [false, { parse: [] }]);
});

test('a reaction card reacts to the named message and posts nothing; a card Discord refuses is dropped and the next posts', async () => {
  const s = setup();
  await s.bridge.tick();
  const idea = s.client._makeMessage('C1', { content: 'idea x' });
  s.feed({ id: 'c1', type: 'reply', text: 'filed', buttons: [], react: '💡', react_to: idea.id });
  await s.bridge.tick();
  assert.deepStrictEqual(s.client.callsOf('react').map((c) => [c.target, c.payload]), [[idea.id, '💡']]);
  assert.strictEqual(s.sends().length, 0);
  s.client.failNext('send', { status: 403 });
  s.feed({ id: 'c2', type: 'reply', text: 'refused', buttons: [] });
  s.feed({ id: 'c3', type: 'reply', text: 'next', buttons: [] });
  await s.bridge.tick();
  await s.bridge.tick();
  assert.deepStrictEqual(s.sends().map((c) => c.payload.content), ['refused', 'next']); // one attempt each
  assert.deepStrictEqual(Object.values(s.st().desk_msgs), ['c3']);
});

test('with no desk a card line in the feed file is not posted', async () => {
  const s = setup({ desk: false });
  assert.deepStrictEqual(await posted(s, [engineCards.reply('c1', 'x')]), []);
});

// mutation: return from onMessage before track() when the desk takes the message -> no file, and the remote-ask guard is blind
test('with the desk on a home-channel message still writes last-user-message.json', async () => {
  const s = setup();
  await s.bridge.onMessage({ ...msg({ id: '2000001', text: 'status' }), createdTimestamp: Date.parse('2026-11-24T21:00:00Z') });
  assert.strictEqual(s.rows.length, 1);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(s.dir, 'last-user-message.json'), 'utf8')), { ts: '2026-11-24T21:00:00.000Z', message_id: '2000001' });
});

// The desk adds no pairing: pairing codes are the Discord plugin's, and no lead takes it with the desk on.
test('a direct message or an unknown user gets no answer, no row and no event', async () => {
  const s = setup();
  await s.bridge.onMessage(msg({ id: '2000001', text: 'hello', user: 'U9', channel: 'DM9' }));
  await s.bridge.onMessage(msg({ id: '2000002', text: 'pair me', user: 'U9' }));
  await s.bridge.onMessage(msg({ id: '2000003', text: 'status', user: 'U1', channel: 'DM1' }));
  await s.bridge.tick();
  assert.deepStrictEqual([s.rows, s.client.callsOf('send'), s.client.callsOf('reply'), fs.existsSync(path.join(s.dir, 'events'))], [[], [], [], false]);
});

// ---- real(): the argv, what it reads from the engine's output, and exit codes.
// the order a real run writes them in: the engine's own line first, node's SQLite warning after it
const WARNING = '(node:123) ExperimentalWarning: SQLite is an experimental feature and might change at any time\n(Use `node --trace-warnings ...` to show where the warning was created)\n';
function fakeSpawn(calls, { rc = 0, out = '', err = '' }) {
  return (cmd, args, o) => {
    const ch = new EventEmitter();
    ch.stdout = new EventEmitter(); ch.stderr = new EventEmitter();
    ch.stdin = { end: (input) => { calls.push({ cmd, args, env: o.env, input }); setImmediate(() => { ch.stderr.emit('data', err); ch.stdout.emit('data', out); ch.emit('close', rc); }); } };
    return ch;
  };
}

test('real().add passes --project and reads stdout only; its error is the engine\'s own line', async () => {
  const calls = [];
  const mk = (r) => deskLib.real({ dir: '/s/discord/p', tmuxCtl: '/x/tmux-ctl', spawn: fakeSpawn(calls, r) });
  const row = { source: 'user', source_id: '2000001', payload: { text: 'status' } };
  assert.deepStrictEqual(await mk({ out: 'added\n', err: `engine not running\n${WARNING}` }).add(row), { running: true });
  assert.deepStrictEqual(await mk({ out: 'added\nengine not running\n', err: WARNING }).add(row), { running: false });
  assert.deepStrictEqual(calls[0].args, ['engine', 'inbox-add', '--project', 'p', '--source', 'user', '--source-id', '2000001']);
  assert.strictEqual(calls[0].input, JSON.stringify(row.payload));
  assert.deepStrictEqual([calls[0].env.TMUX, calls[0].env.TMUX_PANE], [undefined, undefined]);
  await assert.rejects(mk({ rc: 2, err: `engine: inbox-add: bad\n${WARNING}` }).add(row), { message: 'inbox-add exit 2: engine: inbox-add: bad' });
});

test('real().start passes --project, takes exit 4 as success, and fails on any other exit or a missing session', async () => {
  const calls = [];
  const mk = (ctl, pane = { status: 0, stdout: '/repo\n' }) => deskLib.real({ dir: '/s/discord/p', tmuxCtl: '/x/tmux-ctl',
    spawnSync: (cmd, args, o) => { calls.push({ cmd, args, cwd: o.cwd }); return cmd === 'tmux' ? pane : ctl; } });
  await mk({ status: 0 }).start();
  await mk({ status: 4, stderr: 'tmux-ctl: engine start: window engine already exists in p-bg\n' }).start();
  await mk({ status: 4 }).start();
  assert.deepStrictEqual(calls[1], { cmd: '/x/tmux-ctl', args: ['engine', 'start', '--session', 'p', '--project', 'p'], cwd: '/repo' });
  assert.strictEqual(calls.filter((c) => c.cmd === '/x/tmux-ctl').length, 3); // no lock of its own: every call asks engine start
  await assert.rejects(mk({ status: 1, stderr: `engine: start: nothing queued and no unfinished spec\n${WARNING}` }).start(),
    { message: 'engine start exit 1: engine: start: nothing queued and no unfinished spec' });
  await assert.rejects(mk({ status: 0 }, { status: 1, stdout: '' }).start(), { message: 'no session p' });
});

// ---- one real run of each deciding command: this checkout's tmux-ctl and engine on scratch state (and a scratch tmux server).
const REAL_CTL = path.resolve(__dirname, '../../../bin/tmux-ctl');
const found = (bin) => cp.spawnSync('sh', ['-c', `command -v ${bin}`]).status === 0;
const sqlite = (() => { try { require.resolve('node:sqlite'); return require('node:module').isBuiltin('node:sqlite'); } catch { return false; } })();

// process.env replaced by one that cannot reach the real state, engine or tmux server; -> {base, dir, restore}
function scratchEnv() {
  const root = fs.realpathSync(fs.mkdtempSync('/tmp/dbd-'));
  const old = { ...process.env };
  const swap = (next) => { for (const k of Object.keys(process.env)) delete process.env[k]; Object.assign(process.env, next); };
  const base = path.join(root, 'state');
  fs.mkdirSync(path.join(root, 'home'), { recursive: true });
  const kept = Object.fromEntries(Object.entries(old).filter(([k]) => !/^(TC_|TMUX|AGENT_BOARD|CLAUDE)/.test(k)));
  swap({ ...kept, HOME: path.join(root, 'home'), TC_STATE: base, TC_ENGINE_DIR: path.join(root, 'engine'), TC_DESK: '1', TC_IMPROVE_TICK: '0' });
  return { root, base, dir: path.join(base, 'discord', 'deskrt'), restore() { swap(old); fs.rmSync(root, { recursive: true, force: true }); } };
}
const dbRows = (root) => {
  const { DatabaseSync } = require('node:sqlite');
  const d = new DatabaseSync(path.join(root, 'engine', 'deskrt.sqlite'));
  try { return d.prepare('SELECT source, source_id, kind FROM inbox ORDER BY id').all().map((r) => ({ ...r })); } finally { d.close(); }
};

test('real run: tmux-ctl engine inbox-add writes the row, says no engine runs, and its refusal is readable', { skip: !(found('zsh') && sqlite) }, async () => {
  const e = scratchEnv();
  try {
    const d = deskLib.real({ dir: e.dir, tmuxCtl: REAL_CTL });
    const row = { source: 'user', source_id: '2000001', payload: { text: 'status', message_id: '2000001', author_id: '1', reply_card: null } };
    assert.deepStrictEqual(await d.add(row), { running: false });
    assert.deepStrictEqual(await d.add(row), { running: false }); // a repeated delivery is one row
    assert.deepStrictEqual(dbRows(e.root), [{ source: 'user', source_id: '2000001', kind: 'message' }]);
    await assert.rejects(d.add({ ...row, source_id: 'x' }), /^Error: inbox-add exit 2: engine: inbox-add: usage: /);
  } finally { e.restore(); }
});

test('real run: start opens one engine on a scratch tmux server, a second start is success (exit 4), and its card reaches the feed', { skip: !(found('zsh') && found('tmux') && found('git') && sqlite) }, async () => {
  const e = scratchEnv();
  const sock = `dbd${process.pid}`;
  const repo = path.join(e.root, 'repo');
  Object.assign(process.env, { TMUX_TMPDIR: e.root, SHELL: '/bin/sh', TC_DESK_LINGER_S: '60', TMUX_DASH_TMUX_ARGS: `-L ${sock} -f /dev/null` });
  const tmux = (...a) => cp.spawnSync('tmux', ['-L', sock, '-f', '/dev/null', ...a], { encoding: 'utf8' });
  const lock = path.join(e.root, 'engine', 'deskrt.lock');
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const until = async (f) => { for (let i = 0; i < 100; i++) { const v = f(); if (v) return v; await new Promise((r) => setTimeout(r, 100)); } return null; };
  let pid = 0;
  try {
    assert.strictEqual(cp.spawnSync('git', ['init', '-q', repo]).status, 0);
    const exits = [];
    const spawnSync = (cmd, args, o) => { const r = cp.spawnSync(cmd, args, o); if (cmd === REAL_CTL) exits.push(r.status); return r; };
    const d = deskLib.real({ dir: e.dir, tmuxCtl: REAL_CTL, spawnSync });
    await assert.rejects(d.start(), { message: 'no session deskrt' });
    assert.strictEqual(tmux('new-session', '-d', '-s', 'deskrt', '-c', repo).status, 0);
    process.env.TMUX = `${tmux('display', '-p', '-t', '=deskrt:', '#{socket_path}').stdout.trim()},${process.pid},0`; // the bridge runs in a window of this server
    await d.add({ source: 'user', source_id: '2000001', payload: { text: 'status', message_id: '2000001', author_id: '1', reply_card: null } });
    await d.start();
    pid = await until(() => { try { return parseInt(fs.readFileSync(lock, 'utf8'), 10); } catch { return 0; } });
    assert.ok(pid && alive(pid), 'the engine holds its lock');
    await d.start();
    assert.deepStrictEqual(exits, [0, 4]);
    const card = await until(() => deskLib.readCards(deskLib.feedFile(e.dir), 0).cards[0]);
    assert.strictEqual(card?.card.type, 'reply');
    assert.deepStrictEqual(await d.add({ source: 'user', source_id: '2000002', payload: { text: 'queue', message_id: '2000002', author_id: '1', reply_card: null } }), { running: true });
  } finally {
    tmux('kill-server');
    if (pid) { if (!(await until(() => !alive(pid)))) process.kill(pid, 'SIGKILL'); }
    e.restore();
  }
});
