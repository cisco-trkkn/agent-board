'use strict';
// /new-project on the agent-board project's bridge (spec 2026-11-23-new-project-remote): registration, the two forms, the token
// file, the create_channel and channel_overwrite outbox ops against the fake REST client, the home channel and the allowlist on
// every new interaction, and that no other bridge does any of it.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createBridge } = require('../bridge');
const commands = require('../lib/commands');
const { FakeClient, fakeCommand, fakeModal, fakeInteraction } = require('./fake-client');

const TOKEN = 'NEWBOT.tok3n.SECRETSECRETSECRETSECRETSECRET';

// discord.js's REST resends a request itself (retries, 3 by default) on a 5xx, a timeout or a reset, a POST too.
const resends = (e) => e.status >= 500 || e.name === 'AbortError' || e.code === 'ECONNRESET';
const restOver = (client) => class {
  constructor(options) { this.retries = options.retries ?? 3; }
  setToken() { return this; }
  async post(route, o) {
    for (let n = 0; ; n++) {
      try { return await client.rest.post(route, o); } catch (e) { if (!resends(e) || n >= this.retries) throw e; }
    }
  }
};

function setup({ project = 'agent-board', Rest } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dbnp-'));
  const dir = path.join(root, project);
  const tdir = path.join(root, '_shared', 'np-token');
  fs.mkdirSync(path.join(dir, 'outbox'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'bridge.json'), JSON.stringify({ channel: 'C1', user: 'U1' }));
  fs.writeFileSync(path.join(dir, '.env'), 'DISCORD_BOT_TOKEN=HOST.abc.SECRETSECRETSECRET\n');
  fs.writeFileSync(path.join(dir, 'access.json'), JSON.stringify({ allowFrom: ['U1'] }));
  const client = new FakeClient({ guildId: 'G1' });
  const logs = []; let t = 0;
  const bridge = createBridge({ dir, client, log: (l) => logs.push(l), now: () => 1700000000000 + (t += 1), sleep: async () => {}, Rest: Rest ? Rest(client) : restOver(client) });
  const events = () => { try { return fs.readdirSync(path.join(dir, 'events')).filter((n) => n.endsWith('.json')).sort().map((n) => JSON.parse(fs.readFileSync(path.join(dir, 'events', n), 'utf8'))); } catch { return []; } };
  const tokFiles = () => { try { return fs.readdirSync(tdir); } catch { return []; } };
  const op = (o) => fs.writeFileSync(path.join(dir, 'outbox', `${String(Date.now()).padStart(13, '0')}-${Math.random().toString(16).slice(2, 10)}.json`), JSON.stringify(o));
  const failed = () => { try { return fs.readdirSync(path.join(dir, 'outbox', 'failed')).filter((n) => n.endsWith('.json')); } catch { return []; } };
  return { root, dir, tdir, client, logs, bridge, events, tokFiles, op, failed, run: async (i) => { await bridge.onInteraction(i); return i; } };
}
const shape = (evs) => evs.map(({ ts, ...r }) => r);

test('payload: /new-project on the agent-board bridge only, with one optional name option', async () => {
  const s = setup();
  await s.bridge.onReady();
  const o = s.client.callsOf('setCommands')[0].payload.find((c) => c.name === 'new-project');
  assert.deepStrictEqual(o.options, [{ name: 'name', description: 'Resume the unfinished setup of this project', type: 3, max_length: 60, required: false }]);
  const p = setup({ project: 'myproj' });
  await p.bridge.onReady();
  assert.strictEqual(p.client.callsOf('setCommands')[0].payload.find((c) => c.name === 'new-project'), undefined);
});

test('/new-project in the home channel opens the form with name, source and target', async () => {
  const s = setup();
  const i = await s.run(fakeCommand({ name: 'new-project', channelId: 'C1' }));
  assert.strictEqual(i.modals.length, 1);
  assert.strictEqual(i.modals[0].custom_id, 'ab:modal:new-project');
  assert.deepStrictEqual(i.modals[0].components.map((r) => r.components[0].custom_id), ['name', 'source', 'target']);
  assert.deepStrictEqual(i.modals[0].components.map((r) => r.components[0].required), [true, true, false]);
  assert.deepStrictEqual(s.events(), []);
});

test('/new-project outside the home channel is refused with one line and audited as rejected', async () => {
  // mutation: drop the home-channel check -> the form opens and modals.length is 1
  const s = setup();
  const i = await s.run(fakeCommand({ name: 'new-project', channelId: 'C9' }));
  assert.strictEqual(i.modals.length, 0);
  assert.strictEqual(i.replies[0].content, 'Use /new-project in #agent-board.');
  assert.deepStrictEqual(shape(s.events()), [{ type: 'rejected', what: '/new-project', project: null, user: 'U1' }]);
});

test('/new-project in a thread of the home channel is refused like any other channel', async () => {
  // mutation: take a thread of home as home (channel.parentId) -> the form opens and modals.length is 1
  const s = setup();
  const i = await s.run(fakeCommand({ name: 'new-project', channelId: 'T9', channel: { id: 'T9', parentId: 'C1' } }));
  assert.deepStrictEqual([i.replies.map((r) => r.content), i.modals.length], [['Use /new-project in #agent-board.'], 0]);
  assert.deepStrictEqual(shape(s.events()), [{ type: 'rejected', what: '/new-project', project: null, user: 'U1' }]);
});

test('/new-project <name> defers privately and hands the resume to the board', async () => {
  const s = setup();
  const i = await s.run(fakeCommand({ name: 'new-project', channelId: 'C1', options: { name: 'np1' }, id: 'I7' }));
  assert.deepStrictEqual(i.deferredReplies, [{ flags: 64 }]);
  assert.deepStrictEqual(shape(s.events()), [{ type: 'slash', command: 'new-project', name: 'np1', channel_id: 'C1', iid: 'I7', user: 'U1' }]);
});

test('/new-project <name> with a bad name answers one line and writes nothing', async () => {
  const s = setup();
  for (const nm of ['bad.name', '-x', 'a'.repeat(61)]) {
    const i = await s.run(fakeCommand({ name: 'new-project', channelId: 'C1', options: { name: nm } }));
    assert.match(i.replies[0].content, /^Bad name/);
  }
  assert.deepStrictEqual(s.events(), []);
});

test('the new-project form: a valid submit defers and writes one modal event; target is dropped for new', async () => {
  const s = setup();
  const i = await s.run(fakeModal({ customId: 'ab:modal:new-project', channelId: 'C1', id: 'I8', fields: { name: 'np1', source: 'New', target: 'ignored' } }));
  assert.deepStrictEqual(i.deferredReplies, [{ flags: 64 }]);
  assert.deepStrictEqual(shape(s.events()), [{ type: 'modal', form: 'new-project', fields: { name: 'np1', source: 'new', target: '' }, user: 'U1', channel_id: 'C1', iid: 'I8' }]);
});

test('the new-project form refuses up front with one line: bad name, bad source, missing url or path, outside the home channel', async () => {
  const s = setup();
  const cases = [
    [{ name: 'a.b', source: 'new' }, 'C1', /^Bad name/],
    [{ name: 'np1', source: 'zip' }, 'C1', /^Source must be new, clone or folder\.$/],
    [{ name: 'np1', source: 'clone' }, 'C1', /^Source clone needs a git URL\.$/],
    [{ name: 'np1', source: 'folder' }, 'C1', /^Source folder needs a path\.$/],
    [{ name: 'np1', source: 'new' }, 'C9', /^Use \/new-project in #agent-board\.$/],
  ];
  for (const [fields, channelId, re] of cases) {
    const i = await s.run(fakeModal({ customId: 'ab:modal:new-project', channelId, fields }));
    assert.match(i.replies[0].content, re);
    assert.deepStrictEqual(i.deferredReplies, []);
  }
  assert.deepStrictEqual(shape(s.events()), [{ type: 'rejected', what: 'ab:modal:new-project', user: 'U1' }]);
});

test('Paste token opens the one-field private form', async () => {
  const s = setup();
  const i = await s.run(fakeInteraction({ customId: 'ab:np:token:np1', user: 'U1', channelId: 'C1' }));
  assert.strictEqual(i.modals[0].custom_id, 'ab:modal:np-token:np1');
  assert.deepStrictEqual(i.modals[0].components.map((r) => r.components[0].custom_id), ['token']);
  assert.deepStrictEqual(s.events(), []);
});

test('the token form writes a mode-600 one-shot file and an event naming it; the token is in no event and no log line', async () => {
  // mutation: put the token into the event (text: tok) -> the leak assertion on events fails
  const s = setup();
  const i = await s.run(fakeModal({ customId: 'ab:modal:np-token:np1', channelId: 'C1', id: 'I9', fields: { token: ` ${TOKEN} ` } }));
  assert.deepStrictEqual(i.deferredReplies, [{ flags: 64 }]);
  const files = s.tokFiles();
  assert.strictEqual(files.length, 1);
  assert.match(files[0], /^[0-9]+-[0-9a-f]{8}\.tok$/);
  const f = path.join(s.tdir, files[0]);
  assert.strictEqual(fs.readFileSync(f, 'utf8'), TOKEN);
  assert.strictEqual(fs.statSync(f).mode & 0o777, 0o600);
  assert.strictEqual(fs.statSync(path.dirname(f)).mode & 0o777, 0o700);
  assert.deepStrictEqual(shape(s.events()), [{ type: 'np_token', name: 'np1', file: files[0], user: 'U1', iid: 'I9' }]);
  const evText = fs.readdirSync(path.join(s.dir, 'events')).map((n) => fs.readFileSync(path.join(s.dir, 'events', n), 'utf8')).join('\n');
  assert.ok(!evText.includes(TOKEN));
  assert.ok(!s.logs.join('\n').includes(TOKEN));
});

test('the token form refuses an empty or spaced token and writes no file', async () => {
  const s = setup();
  for (const token of ['', 'a b']) {
    const i = await s.run(fakeModal({ customId: 'ab:modal:np-token:np1', fields: { token } }));
    assert.match(i.replies[0].content, /does not look like a bot token/);
  }
  assert.deepStrictEqual(s.tokFiles(), []);
  assert.deepStrictEqual(s.events(), []);
});

test('every new interaction is refused for a non-allowlisted user: nothing opens, no file, a rejected event', async () => {
  // mutation: skip the allowlist check in commands.handle -> the form opens or the token file is written
  const s = setup();
  const a = await s.run(fakeCommand({ name: 'new-project', channelId: 'C1', user: 'EVIL' }));
  const b = await s.run(fakeCommand({ name: 'new-project', channelId: 'C1', user: 'EVIL', options: { name: 'np1' } }));
  const c = await s.run(fakeModal({ customId: 'ab:modal:new-project', channelId: 'C1', user: 'EVIL', fields: { name: 'np1', source: 'new' } }));
  const d = await s.run(fakeInteraction({ customId: 'ab:np:token:np1', user: 'EVIL' }));
  const e = await s.run(fakeModal({ customId: 'ab:modal:np-token:np1', user: 'EVIL', fields: { token: TOKEN } }));
  const f = await s.run(fakeInteraction({ customId: 'ab:np:retry:np1:disk', user: 'EVIL' }));
  for (const i of [a, b, c, d, e, f]) {
    assert.strictEqual(i.replies[0].content, 'Not authorized.');
    assert.strictEqual((i.modals || []).length, 0);
  }
  assert.deepStrictEqual(s.tokFiles(), []);
  assert.deepStrictEqual(shape(s.events()).map((x) => [x.type, x.what]), [
    ['rejected', '/new-project'], ['rejected', '/new-project'], ['rejected', 'ab:modal:new-project'],
    ['rejected', 'ab:np:token:np1'], ['rejected', 'ab:modal:np-token:np1'],
  ]); // the Retry click is refused by onInteraction, which writes no rejected event for a button
});

test('Retry is a click event for the board', async () => {
  const s = setup();
  await s.run(fakeInteraction({ customId: 'ab:np:retry:np1:disk', user: 'U1', messageId: 'm5', channelId: 'C1' }));
  assert.deepStrictEqual(shape(s.events()), [{ type: 'click', custom_id: 'ab:np:retry:np1:disk', user: 'U1', message_id: 'm5', channel_id: 'C1' }]);
});

const CREATE = { op: 'create_channel', guild: '999', name: 'Np1', user: '42', bot: '777', allow: '2252109051432000', req: 'r1' };
const VIEW = '1024';
const BODY = { name: 'np1', type: 0, permission_overwrites: [
  { id: '999', type: 0, allow: '0', deny: VIEW },
  { id: '42', type: 1, allow: VIEW, deny: '0' },
  { id: '777', type: 1, allow: '2252109051432000', deny: '0' },
  { id: 'BOT', type: 1, allow: VIEW, deny: '0' },
] };

// Discord lists a private channel only to a bot that has an overwrite in it: the creator gets none by itself.
function hideChannels(client) {
  const made = [];
  client.rest.get = async (route) => { client._record('restGet', route); return made.filter((c) => c.permission_overwrites.some((o) => o.id === client.user.id && o.allow !== '0')).map((c) => ({ ...c })); };
  const post = client.rest.post;
  client.rest.post = async (route, o) => { const c = await post(route, o); made.push({ ...c, permission_overwrites: o.body.permission_overwrites }); return c; };
  return made;
}

test('create_channel sends one POST that makes #<name> private, and answers with the channel id', async () => {
  const s = setup();
  s.op(CREATE);
  await s.bridge.tick();
  assert.deepStrictEqual(s.client.callsOf('restPost').map((c) => [c.target, c.payload]), [['/guilds/999/channels', BODY]]);
  assert.deepStrictEqual(s.client.callsOf('restPut'), []);
  assert.deepStrictEqual(shape(s.events()), [{ type: 'np_result', action: 'create_channel', name: 'Np1', req: 'r1', ok: true, channel_id: 'ch1' }]);
});

test('a channel of that name, in any case, is reported and not touched', async () => {
  const s = setup();
  s.client.guildChannels.push({ id: 'cat', type: 4, name: 'np1' }, { id: 'voice', type: 2, name: 'np1' }, { id: '555', type: 0, name: 'NP1' });
  s.op(CREATE);
  await s.bridge.tick();
  assert.deepStrictEqual(['restPost', 'restPut'].map((m) => s.client.callsOf(m).length), [0, 0]);
  assert.deepStrictEqual(shape(s.events()), [{ type: 'np_result', action: 'create_channel', name: 'Np1', req: 'r1', ok: false, error: 'channel exists', channel_id: '555', channel_type: 0 }]);
});

test('a channel of any type but a category counts as existing', async () => {
  for (const type of [2, 5, 13, 15, 16]) {
    const s = setup();
    s.client.guildChannels.push({ id: '555', type, name: 'np1' });
    s.op(CREATE);
    await s.bridge.tick();
    assert.strictEqual(s.client.callsOf('restPost').length, 0, `type ${type}`);
    assert.deepStrictEqual(shape(s.events()).map((e) => [e.error, e.channel_type]), [['channel exists', type]]);
  }
  const s = setup();
  s.client.guildChannels.push({ id: 'cat', type: 4, name: 'np1' });
  s.op(CREATE);
  await s.bridge.tick();
  assert.strictEqual(s.client.callsOf('restPost').length, 1);
});

test('a channel list that is not a list creates nothing', async () => {
  const s = setup();
  s.client.rest.get = async () => ({ message: 'odd' });
  s.op(CREATE);
  await s.bridge.tick();
  assert.strictEqual(s.client.callsOf('restPost').length, 0);
  assert.deepStrictEqual(shape(s.events()).map((e) => [e.ok, e.error]), [[false, 'could not list channels']]);
});

// mutation: drop `retries: 0` -> the library sends the POST again without the list look-up
const LOST = [['a 502', { status: 502 }], ['a timeout', { name: 'AbortError' }], ['a reset', { code: 'ECONNRESET' }]];
for (const [label, fail] of LOST) {
  test(`${label} on the create POST: one POST per attempt of the op, the list first`, async () => {
    const s = setup();
    s.client.failNext('restPost', fail);
    s.op(CREATE);
    await s.bridge.tick();
    assert.deepStrictEqual(s.client.calls.filter((c) => c.method.startsWith('rest')).map((c) => c.method), ['restGet', 'restPost', 'restGet', 'restPost']);
    assert.deepStrictEqual(shape(s.events()).map((e) => e.ok), [true]);
  });
}

test('a create whose answer is lost ends in channel exists, never in a second channel', async () => {
  const s = setup();
  const made = hideChannels(s.client);
  const post = s.client.rest.post;
  s.client.rest.post = async (route, o) => { const c = await post(route, o); if (made.length === 1) throw Object.assign(new Error('lost'), { status: 502 }); return c; };
  s.op(CREATE);
  await s.bridge.tick();
  assert.strictEqual(made.length, 1);
  assert.deepStrictEqual(shape(s.events()).map((e) => [e.ok, e.error]), [[false, 'channel exists']]);
});

const discordjs = (() => { try { return require('discord.js'); } catch { return null; } })();
test('the real discord.js REST sends the create POST once per attempt', { skip: !discordjs && 'needs node_modules' }, async () => {
  const sent = [];
  const answers = [502, 'AbortError', 'ECONNRESET'];
  const makeRequest = async (url, init) => {
    sent.push(init.method);
    const how = answers.shift();
    if (how === 'AbortError') throw Object.assign(new Error('aborted'), { name: how });
    if (how === 'ECONNRESET') throw Object.assign(new Error('read ECONNRESET'), { code: how });
    return new Response(JSON.stringify(how ? {} : { id: '555' }), { status: how || 200, headers: { 'content-type': 'application/json' } });
  };
  const s = setup({ Rest: () => class extends discordjs.REST { constructor(o) { super({ ...o, makeRequest }); } } });
  s.op(CREATE);
  await s.bridge.tick();
  assert.deepStrictEqual(sent, ['POST', 'POST', 'POST', 'POST']); // 4 attempts of the op
  assert.strictEqual(s.client.callsOf('restGet').length, 4);
  assert.deepStrictEqual(shape(s.events()).map((e) => [e.ok, e.channel_id]), [[true, '555']]);
});

test('an op repeated after a lost answer finds its own hidden channel: never a second one', async () => {
  // mutation: drop the agent-board bot's overwrite -> it can't see the channel and creates a second one
  const s = setup();
  const made = hideChannels(s.client);
  s.op(CREATE);
  await s.bridge.tick();
  s.op({ ...CREATE, req: 'r2' });
  await s.bridge.tick();
  assert.strictEqual(made.length, 1);
  assert.deepStrictEqual(shape(s.events()).map((e) => [e.req, e.ok, e.error, e.channel_id]), [['r1', true, undefined, 'ch1'], ['r2', false, 'channel exists', 'ch1']]);
});

test('create_channel without Manage Channels answers ok false, missing permissions; the op is not retried or failed', async () => {
  const s = setup();
  s.client.failNext('restPost', { status: 403, code: 50013, message: 'Missing Permissions' });
  s.op(CREATE);
  await s.bridge.tick();
  assert.deepStrictEqual(shape(s.events()), [{ type: 'np_result', action: 'create_channel', name: 'Np1', req: 'r1', ok: false, error: 'missing permissions' }]);
  assert.deepStrictEqual(s.failed(), []);
  assert.strictEqual(s.client.callsOf('restPost').length, 1);
});

// The category (a new channel goes into "Bots"): C1 is the bridge's home channel.
const HOME_IN_60 = { id: 'C1', type: 0, name: 'agent-board', parent_id: '60' };
const BOTS = { id: '50', type: 4, name: 'bOtS' };
const posted = (s) => s.client.callsOf('restPost').map((c) => c.payload);
const createWith = async (channels, fail) => {
  const s = setup();
  s.client.guildChannels.push(...channels);
  if (fail) s.client.failNext('restPost', ...fail);
  s.op(CREATE);
  await s.bridge.tick();
  return s;
};

test('create_channel puts the channel into the category named Bots, in any case', async () => {
  // mutation: drop parent_id from the body -> the body equals BODY
  const s = await createWith([{ id: '40', type: 0, name: 'bots', parent_id: '60' }, HOME_IN_60, BOTS]);
  assert.deepStrictEqual(posted(s), [{ ...BODY, parent_id: '50' }]);
});

test('without a Bots category the channel goes where the home channel is', async () => {
  const s = await createWith([{ id: '40', type: 0, name: 'bots', parent_id: '70' }, HOME_IN_60]);
  assert.deepStrictEqual(posted(s), [{ ...BODY, parent_id: '60' }]);
});

test('without a Bots category and with a home channel outside any category, the body has no parent_id', async () => {
  const s = await createWith([{ ...HOME_IN_60, parent_id: null }]);
  assert.deepStrictEqual(posted(s), [BODY]);
});

const REFUSALS = [['code 50013', { status: 403, code: 50013 }], ['a bare 403', { status: 403 }]];
for (const [label, fail] of REFUSALS) {
  test(`${label} for a create with a category: one more POST without parent_id, same overwrites`, async () => {
    const s = await createWith([BOTS], [fail]);
    assert.deepStrictEqual(posted(s), [{ ...BODY, parent_id: '50' }, BODY]);
    assert.deepStrictEqual(shape(s.events()).map((e) => [e.ok, e.channel_id]), [[true, 'ch1']]);
  });
}

test('refused with and without the category: two POSTs, then missing permissions', async () => {
  const s = await createWith([BOTS], [{ status: 403, code: 50013 }, 2]);
  assert.strictEqual(posted(s).length, 2);
  assert.deepStrictEqual(shape(s.events()).map((e) => [e.ok, e.error]), [[false, 'missing permissions']]);
  assert.deepStrictEqual(s.failed(), []);
});

test('the create is not retried for another error, nor for missing permissions when no parent_id was sent', async () => {
  // mutation: drop the retry's parent_id condition -> the second case POSTs twice
  for (const [channels, fail, error] of [
    [[BOTS], { status: 400, message: 'Invalid Form Body' }, 'status 400: Invalid Form Body'],
    [[], { status: 403, code: 50013 }, 'missing permissions'],
  ]) {
    const s = await createWith(channels, [fail]);
    assert.strictEqual(posted(s).length, 1, error);
    assert.deepStrictEqual(shape(s.events()).map((e) => [e.ok, e.error]), [[false, error]]);
  }
});

test('create_channel retries a 500 and then answers once', async () => {
  const s = setup();
  s.client.failNext('restPost', { status: 500 });
  s.op(CREATE);
  await s.bridge.tick();
  assert.strictEqual(s.client.callsOf('restPost').length, 2);
  assert.deepStrictEqual(shape(s.events()).map((e) => e.ok), [true]);
});

test('channel_overwrite puts a member overwrite with exactly the allow bits', async () => {
  const s = setup();
  s.op({ op: 'channel_overwrite', channel: '555', user: '777', allow: '2252109051432000', name: 'np1', req: 'r3' });
  await s.bridge.tick();
  assert.deepStrictEqual(s.client.callsOf('restPut').map((c) => [c.target, c.payload]), [['/channels/555/permissions/777', { type: 1, allow: '2252109051432000', deny: '0' }]]);
  assert.deepStrictEqual(shape(s.events()), [{ type: 'np_result', action: 'channel_overwrite', name: 'np1', req: 'r3', ok: true }]);
});

test('channel_overwrite refused by Discord answers ok false', async () => {
  const s = setup();
  s.client.failNext('restPut', { status: 403, code: 50013 });
  s.op({ op: 'channel_overwrite', channel: '555', user: '777', allow: '1024', name: 'np1', req: 'r3' });
  await s.bridge.tick();
  assert.deepStrictEqual(shape(s.events()).map((e) => [e.ok, e.error]), [[false, 'missing permissions']]);
});

test('malformed channel ops go to failed/ and answer nothing', async () => {
  const s = setup();
  const bad = [{ guild: 'abc' }, { user: 'U1' }, { bot: undefined }, { allow: '1e3' }];
  for (const b of bad) s.op({ ...CREATE, ...b });
  s.op({ op: 'channel_overwrite', channel: '555', user: '777', allow: '1e3', name: 'np1', req: 'r2' });
  await s.bridge.tick();
  assert.strictEqual(s.failed().length, bad.length + 1);
  assert.deepStrictEqual(s.client.callsOf('restPost'), []);
  assert.deepStrictEqual(s.events(), []);
});

test('another bridge refuses both channel ops and calls nothing', async () => {
  const p = setup({ project: 'myproj' });
  p.op(CREATE);
  p.op({ op: 'channel_overwrite', channel: '555', user: '777', allow: '1024', name: 'np1', req: 'r2' });
  await p.bridge.tick();
  assert.strictEqual(p.failed().length, 2);
  assert.deepStrictEqual(['restGet', 'restPost', 'restPut'].map((m) => p.client.callsOf(m).length), [0, 0, 0]);
  assert.deepStrictEqual(p.events(), []);
});

const newProjectInteractions = () => [
  fakeCommand({ name: 'new-project' }),
  fakeCommand({ name: 'new-project', options: { name: 'np1' } }),
  fakeModal({ customId: 'ab:modal:new-project', fields: { name: 'np1', source: 'new' } }),
  fakeInteraction({ customId: 'ab:np:token:np1', user: 'U1' }),
  fakeModal({ customId: 'ab:modal:np-token:np1', fields: { token: TOKEN } }),
];
const nothingLeaked = (s) => {
  assert.deepStrictEqual(s.tokFiles(), []);
  assert.strictEqual(JSON.stringify(s.events()).includes(TOKEN), false);
  assert.strictEqual(s.logs.join('\n').includes(TOKEN), false);
};

test('on another bridge every /new-project interaction answers Not available here.: no modal, event or file', async () => {
  const p = setup({ project: 'myproj' });
  for (const i of newProjectInteractions()) {
    await p.run(i);
    assert.deepStrictEqual([i.replies.map((r) => r.content), (i.modals || []).length, (i.deferredReplies || []).length], [['Not available here.'], 0, 0]);
  }
  assert.deepStrictEqual(p.events(), []);
  assert.strictEqual(fs.existsSync(path.join(p.root, '_shared')), false);
  nothingLeaked(p);
});

test('outside the home channel the Paste token button and both forms are refused too', async () => {
  const s = setup();
  for (const i of newProjectInteractions()) {
    i.channelId = 'C9';
    await s.run(i);
    assert.deepStrictEqual([i.replies.map((r) => r.content), (i.modals || []).length, (i.deferredReplies || []).length], [['Use /new-project in #agent-board.'], 0, 0]);
  }
  assert.deepStrictEqual(shape(s.events()).map((e) => [e.type, e.what]), [
    ['rejected', '/new-project'], ['rejected', '/new-project'], ['rejected', 'ab:modal:new-project'],
    ['rejected', 'ab:np:token:np1'], ['rejected', 'ab:modal:np-token:np1'],
  ]);
  nothingLeaked(s);
});

test('a bridge with no home channel accepts /new-project nowhere', async () => {
  const s = setup();
  fs.writeFileSync(path.join(s.dir, 'bridge.json'), JSON.stringify({ user: 'U1' }));
  const i = await s.run(fakeCommand({ name: 'new-project' }));
  assert.deepStrictEqual([i.replies[0].content, i.modals.length], ['Use /new-project in #agent-board.', 0]);
});

test('an open token folder is closed to mode 700 before the token is written', async () => {
  const s = setup();
  fs.mkdirSync(s.tdir, { recursive: true });
  fs.chmodSync(s.tdir, 0o755);
  await s.run(fakeModal({ customId: 'ab:modal:np-token:np1', fields: { token: TOKEN } }));
  assert.strictEqual(fs.statSync(s.tdir).mode & 0o777, 0o700);
});

test('a token file that is already there is not overwritten, and the failed form leaks nothing', async (t) => {
  const s = setup();
  t.mock.method(require('node:crypto'), 'randomBytes', () => Buffer.from('00000000', 'hex'));
  fs.mkdirSync(s.tdir, { recursive: true });
  const taken = path.join(s.tdir, '1700000000001-00000000.tok'); // the bridge's first now()
  fs.writeFileSync(taken, 'earlier');
  const i = await s.run(fakeModal({ customId: 'ab:modal:np-token:np1', fields: { token: TOKEN } }));
  assert.strictEqual(i.replies[0].content, 'Could not take the token; Paste token again.');
  assert.strictEqual(fs.readFileSync(taken, 'utf8'), 'earlier');
  assert.deepStrictEqual(s.events(), []);
  assert.strictEqual(s.logs.join('\n').includes(TOKEN), false);
});

test('a token form that fails after the file was written removes the file and leaks nothing', async () => {
  const s = setup();
  const i = fakeModal({ customId: 'ab:modal:np-token:np1', fields: { token: TOKEN } });
  i.deferReply = async () => { throw new Error('interaction gone'); };
  await s.run(i);
  assert.deepStrictEqual(s.events(), []);
  nothingLeaked(s);
});

// ---- round trip: the real step machine (board/newproject.py) and the real bridge ----
const BOARD = path.join(__dirname, '..', '..', '..', 'board');
// `start` runs /new-project up to the channel step, which leaves its op in the host outbox; `result` hands the bridge's
// event files (named in argv) to on_result; `use` clicks Use #np1. Discord, tmux-ctl, tmux and the worker threads are fakes.
const DRIVER = `
import json, os, sys
from pathlib import Path
sys.path.insert(0, sys.argv[1])
import newproject as np
import tc_env
TOKEN = "NEWBOT.tok3n.SECRETSECRETSECRETSECRETSECRET"
def http(method, path, token, body=None):
    answers = {"/users/@me": (200, {"id": "777", "username": "np1-bot"}), "/applications/@me": (200, {"id": "777", "flags": 1 << 18}),
               "/users/@me/guilds": (200, [{"id": "999"}]), "/guilds/999/channels": (200, [])}
    return answers.get(path, (403, None))   # GET /channels/<id>: the new bot does not see the channel yet
def run(argv, stdin=None, timeout=180):
    args = [str(a) for a in argv[1:]]
    if args[:2] == ["discord", "token"]:
        d = tc_env.discord_dir(args[3])
        d.mkdir(parents=True, exist_ok=True)
        (d / ".env").write_text("DISCORD_BOT_TOKEN=" + stdin.strip())
    return 0, "ok"
np._http, np._run, np._spawn, np._session_exists = http, run, lambda fn: fn(), lambda name: False
host, step = tc_env.discord_dir("agent-board"), sys.argv[2]
if step == "start":
    np.on_modal(host, {"fields": {"name": "np1", "source": "new"}, "user": "42", "channel_id": "C1", "iid": "I1"})
    tc_env.ensure_shared_dir()
    np.token_dir().mkdir(exist_ok=True)
    (np.token_dir() / "1700000000001-0a1b2c3d.tok").write_text(TOKEN)
    np.on_token(host, {"name": "np1", "file": "1700000000001-0a1b2c3d.tok", "iid": "I2"})
    np.tick(host, np._clock())
elif step == "result":
    for f in sys.argv[3:]:
        np.on_result(host, json.loads((host / "events" / f).read_text()))
elif step == "use":
    np.on_click(host, "42", "ab:np:use:np1")
st = np.load("np1")
channel = st["steps"]["channel"]
print(json.dumps({"state": channel["state"], "error": channel["error"], "channel_id": st["channel_id"]}))
`;

function machine() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dbnprt-'));
  const dir = path.join(root, 'discord', 'agent-board');
  fs.mkdirSync(path.join(root, 'home'));
  fs.mkdirSync(path.join(dir, 'outbox'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'events')); // so a refused op reads as "no event", not as a missing folder
  fs.writeFileSync(path.join(dir, 'bridge.json'), JSON.stringify({ channel: 'C1', user: 'U1' }));
  fs.writeFileSync(path.join(dir, 'bridge-state.json'), JSON.stringify({ guild_id: '999' }));
  fs.writeFileSync(path.join(dir, '.env'), 'DISCORD_BOT_TOKEN=HOST.abc.SECRETSECRETSECRET\n');
  const client = new FakeClient({ guildId: '999' });
  const post = client.rest.post;
  client.rest.post = async (route, o) => ({ ...(await post(route, o)), id: '888' }); // on_result takes only a numeric id
  const bridge = createBridge({ dir, client, sleep: async () => {}, Rest: restOver(client) });
  const py = (...args) => JSON.parse(execFileSync('python3', ['-I', '-B', '-c', DRIVER, BOARD, ...args], {
    env: { PATH: process.env.PATH, HOME: path.join(root, 'home'), TC_STATE: root }, encoding: 'utf8', timeout: 10000,
    stdio: 'pipe', // keeps the child's progress lines out of the suite; a failing child's stderr is in the thrown message
  }));
  const seen = new Set();
  // one bridge tick on the outbox, then on_result with the event file(s) it wrote
  const answer = async () => {
    await bridge.tick();
    const names = fs.readdirSync(path.join(dir, 'events')).filter((n) => n.endsWith('.json') && !seen.has(n)).sort();
    names.forEach((n) => seen.add(n));
    const types = names.map((n) => JSON.parse(fs.readFileSync(path.join(dir, 'events', n), 'utf8')).type);
    assert.deepStrictEqual(types, ['np_result']); // discord_controls routes on the type
    return py('result', ...names);
  };
  return { client, py, answer };
}

test('round trip: the step machine\'s create_channel op, run by the bridge, marks the channel step done', async () => {
  const m = machine();
  assert.strictEqual(m.py('start').state, 'running');
  assert.deepStrictEqual(await m.answer(), { state: 'done', error: '', channel_id: '888' });
  assert.strictEqual(m.client.callsOf('restPost').length, 1);
});

test('round trip: an existing channel, then Use: the channel_overwrite op marks the channel step done', async () => {
  const m = machine();
  m.client.guildChannels.push({ id: '555', type: 0, name: 'np1' });
  m.py('start');
  assert.deepStrictEqual(await m.answer(), { state: 'failed', error: 'channel exists', channel_id: null });
  assert.strictEqual(m.py('use').state, 'running');
  assert.deepStrictEqual(await m.answer(), { state: 'done', error: '', channel_id: '555' });
  assert.deepStrictEqual(m.client.callsOf('restPut').map((c) => c.target), ['/channels/555/permissions/777']);
});
