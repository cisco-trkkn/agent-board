'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createBridge } = require('../bridge');
const commands = require('../lib/commands');
const { FakeClient, fakeCommand, fakeModal, fakeInteraction } = require('./fake-client');

const VIEWS = {
  ts: 1, projects: ['alpha', 'beta'],
  status: { _all: 'ALL CARD', alpha: 'alpha block' }, queue: { alpha: 'running x (1/2)' },
  approvals: {
    alpha: { desk: true, read: true, items: [{ title: 'spec-x: merge it?', link: 'https://d/1' }, { title: 'alpha · user gate: check', link: '' }] },
    beta: { desk: true, read: true, items: [{ title: 'beta: other question', link: 'https://d/2' }] },
  },
  tasks: { alpha: 'T1 do it\nT2 done' },
  leads: {
    alpha: { window: 'claude', pane: '%3', pid: 4242, state: 'idle', holds_bot: true, context_pct: 41, session_id: 'sess-abc', doc: '/h/2026-handoff-a.md', doc_age_s: 540 },
    beta: { window: null, pane: null, pid: null, state: null, holds_bot: false, context_pct: null, session_id: null, doc: null, doc_age_s: null },
  },
};

// dir is <root>/<project>, its home channel `channel`; views.json lies in the sibling folder the bridge reads.
function setup({ project = 'alpha', views = VIEWS, channel = 'C1', clock } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dbc-'));
  const dir = path.join(root, project);
  fs.mkdirSync(path.join(dir, 'outbox'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'bridge.json'), JSON.stringify({ ...(channel ? { channel } : {}), user: 'U1' }));
  fs.writeFileSync(path.join(dir, '.env'), 'DISCORD_BOT_TOKEN=TOK.abc.SECRETSECRETSECRET\n');
  fs.writeFileSync(path.join(dir, 'access.json'), JSON.stringify({ allowFrom: ['U1'] }));
  if (views) { fs.mkdirSync(path.join(root, '_shared'), { recursive: true }); fs.writeFileSync(path.join(root, '_shared', 'views.json'), JSON.stringify(views)); }
  const client = new FakeClient({ guildId: 'G1' });
  const logs = []; let tick = 0;
  const bridge = createBridge({ dir, client, log: (l) => logs.push(l), now: clock || (() => 1700000000000 + (tick += 1)), sleep: async () => {} });
  const events = () => { try { return fs.readdirSync(path.join(dir, 'events')).filter((n) => n.endsWith('.json')).sort().map((n) => JSON.parse(fs.readFileSync(path.join(dir, 'events', n), 'utf8'))); } catch { return []; } };
  const run = async (i) => { await bridge.onInteraction(i); return i; };
  return { dir, client, logs, bridge, events, run };
}
const evShape = (s) => s.events().map((e) => { const { ts, ...r } = e; return r; });

test('payload: chat-input commands; none has a project option', () => {
  const names = ['status', 'queue', 'pause', 'resume', 'idea', 'new-spec', 'ideas', 'approvals', 'tasks', 'lead', 'gauth'];
  const o = commands.payload('myproj');
  assert.deepStrictEqual(o.map((c) => c.name), names);
  // /new-project, /source and /sources: the agent-board project bot only, never another project's bot
  assert.deepStrictEqual(commands.payload('agent-board').map((c) => c.name), [...names, 'new-project', 'source', 'sources']);
  assert.ok(o.every((c) => c.type === 1));
  for (const c of commands.payload('agent-board')) assert.ok(!(c.options || []).some((x) => x.name === 'project'), c.name);
  const act = o.find((c) => c.name === 'lead').options.find((x) => x.name === 'action');
  assert.deepStrictEqual([act.type, act.required, act.choices.map((c) => c.value)], [3, true, ['status', 'restart', 'handoff']]);
  assert.ok(o.every((c) => (c.options || []).every((x) => x.type === 3)));
});

test('ready registers the commands once for the guild; a resume after disconnect registers again', async () => {
  const s = setup();
  await s.bridge.onReady(); await s.bridge.onReady();
  const c = s.client.callsOf('setCommands');
  assert.strictEqual(c.length, 1);
  assert.strictEqual(c[0].target, 'G1');
  assert.strictEqual(c[0].payload.length, 11);
  s.bridge.onDisconnect();
  await s.bridge.onReady();
  assert.strictEqual(s.client.callsOf('setCommands').length, 2);
  const p = setup({ project: 'myproj' }); // a project bot that is not agent-board: 11 commands, no /source
  await p.bridge.onReady();
  assert.deepStrictEqual([p.client.callsOf('setCommands')[0].payload.length, p.client.callsOf('setCommands')[0].payload.some((x) => x.name === 'source')], [11, false]);
});

test('registration failure is logged and onReady still completes', async () => {
  const s = setup();
  s.client.failNext('setCommands', { status: 403, message: 'Missing Access' });
  await s.bridge.onReady();
  assert.ok(s.logs.some((l) => /commands/.test(l) && /Missing Access/.test(l)));
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(s.dir, 'bridge-state.json'), 'utf8')).connected, true);
});

test('non-allowlisted command: ephemeral Not authorized. and a rejected event, nothing else', async () => {
  const s = setup();
  const i = await s.run(fakeCommand({ name: 'pause', options: { project: 'alpha' }, user: 'U7' }));
  assert.deepStrictEqual(i.replies.map((r) => [r.content, r.flags]), [['Not authorized.', 64]]);
  assert.deepStrictEqual(evShape(s), [{ type: 'rejected', what: '/pause', user: 'U7' }]);
});

test('non-allowlisted modal submit is rejected too', async () => {
  const s = setup();
  const i = await s.run(fakeModal({ customId: 'ab:modal:idea:alpha', fields: { title: 't', text: 'x' }, user: 'U7' }));
  assert.strictEqual(i.replies[0].content, 'Not authorized.');
  assert.deepStrictEqual(evShape(s), [{ type: 'rejected', what: 'ab:modal:idea:alpha', user: 'U7' }]);
});

test('/status is the own block in any channel, with or without the own project named', async () => {
  const s = setup();
  const a = await s.run(fakeCommand({ name: 'status', channelId: 'CC' }));
  const b = await s.run(fakeCommand({ name: 'status', options: { project: 'alpha' } }));
  const c = await s.run(fakeCommand({ name: 'status' }));
  assert.deepStrictEqual([a.replies[0].content, a.replies[0].flags], ['ℹ️ alpha block', 64]);
  assert.deepStrictEqual([b.replies[0].content, c.replies[0].content], ['ℹ️ alpha block', 'ℹ️ alpha block']);
  assert.deepStrictEqual(a.replies[0].allowedMentions, { parse: [] });
  assert.deepStrictEqual(evShape(s), Array(3).fill({ type: 'read', what: '/status', user: 'U1' }));
});

test('/queue answers as bullets; a project with none says so', async () => {
  const s = setup();
  const a = await s.run(fakeCommand({ name: 'queue' }));
  assert.strictEqual(a.replies[0].content, 'ℹ️ alpha queue: 1 lines\n• running x (1/2)');
  const n = setup({ project: 'nope' });
  const b = await n.run(fakeCommand({ name: 'queue' }));
  assert.deepStrictEqual([b.replies[0].content, b.replies[0].flags], ['No queue for nope.', 64]);
  assert.deepStrictEqual([...evShape(s), ...evShape(n)].map((e) => e.type), ['read', 'read']);
});

const answer = async (views, project = 'alpha') => {
  const s = setup({ views, project });
  const i = await s.run(fakeCommand({ name: 'approvals' }));
  assert.deepStrictEqual(evShape(s), [{ type: 'read', what: '/approvals', user: 'U1' }]);
  return i.replies[0].content;
};
const entry = (e) => ({ ...VIEWS, approvals: { alpha: e, beta: VIEWS.approvals.beta } });
const ITEM = { title: 'alpha · user gate: check', link: '' };
const DESK_OFF = "The desk is off: open decisions are in this channel's messages.";
const UNREAD = 'The question table could not be read; open the board.';

test('approvals: own project only', async () => {
  assert.strictEqual(await answer(VIEWS), 'ℹ️ open decisions: 2\n• spec-x: merge it? https://d/1\n• alpha · user gate: check');
  assert.strictEqual(await answer(VIEWS, 'beta'), 'ℹ️ open decisions: 1\n• beta: other question https://d/2');
  assert.strictEqual(await answer(entry({ desk: true, read: true, items: [] })), 'No open decisions.');
});

test('approvals: desk off and unreadable', async () => {
  const list = '\nℹ️ open decisions: 1\n• alpha · user gate: check';
  assert.strictEqual(await answer(entry({ desk: false, read: true, items: [ITEM] })), DESK_OFF + list);
  assert.strictEqual(await answer(entry({ desk: false, read: true, items: [] })), DESK_OFF);
  assert.strictEqual(await answer(entry({ desk: true, read: false, items: [ITEM] })), UNREAD + list);
  assert.strictEqual(await answer(entry({ desk: true, read: false, items: [] })), UNREAD);
  assert.strictEqual(await answer(entry({ desk: false, read: false, items: [] })), DESK_OFF);
});

test('approvals: a closed session says so first and never only that nothing is open', async () => {
  const views = (e) => ({ ...VIEWS, approvals: { 'agent-board': { closed: true, ...e } } });
  const ask = (e) => answer(views(e), 'agent-board');
  const CLOSED = 'The agent-board session is closed.';
  const list = '\nℹ️ open decisions: 1\n• alpha · user gate: check';
  assert.strictEqual(await ask({ desk: true, read: true, items: [ITEM] }), CLOSED + list);
  assert.strictEqual(await ask({ desk: true, read: true, items: [] }), CLOSED);
  assert.strictEqual(await ask({ desk: false, read: true, items: [ITEM] }), `${CLOSED}\n${DESK_OFF}${list}`);
  assert.strictEqual(await ask({ desk: true, read: false, items: [] }), `${CLOSED}\n${UNREAD}`);
});

test('approvals: no entry for the own project is not an empty list', async () => {
  assert.strictEqual(await answer({ ...VIEWS, approvals: {} }), 'Board data not available yet.');
});

test('/pause and /resume reply Sent to <project>. and write a slash event', async () => {
  const s = setup();
  const a = await s.run(fakeCommand({ name: 'pause', options: { project: 'alpha' } }));
  const b = await s.run(fakeCommand({ name: 'resume', options: { project: 'alpha' } }));
  assert.deepStrictEqual([a.replies[0].content, a.replies[0].flags], ['Sent to alpha.', 64]);
  assert.strictEqual(b.replies[0].content, 'Sent to alpha.');
  assert.deepStrictEqual(evShape(s), [
    { type: 'slash', command: 'pause', project: 'alpha', user: 'U1' },
    { type: 'slash', command: 'resume', project: 'alpha', user: 'U1' },
  ]);
});

test('/idea and /new-spec open the modals with the field limits', async () => {
  const s = setup();
  const a = await s.run(fakeCommand({ name: 'idea', options: { project: 'alpha' } }));
  const m = a.modals[0];
  assert.strictEqual(m.custom_id, 'ab:modal:idea:alpha');
  const inputs = m.components.map((r) => r.components[0]);
  assert.deepStrictEqual(inputs.map((x) => [x.custom_id, x.style, x.max_length, x.type]), [['title', 1, 100, 4], ['text', 2, 1000, 4]]);
  const b = await s.run(fakeCommand({ name: 'new-spec', options: { project: 'alpha' } }));
  assert.strictEqual(b.modals[0].custom_id, 'ab:modal:new-spec:alpha');
  assert.deepStrictEqual(b.modals[0].components.map((r) => [r.components[0].custom_id, r.components[0].style, r.components[0].max_length]), [['what', 1, 100], ['why', 2, 1000]]);
  assert.deepStrictEqual(s.events(), []);
});

test('idea submit: modal event with trimmed fields and the ephemeral ack', async () => {
  const s = setup();
  const i = await s.run(fakeModal({ customId: 'ab:modal:idea:alpha', fields: { title: '  A title ', text: ' body\n' } }));
  assert.deepStrictEqual([i.replies[0].content, i.replies[0].flags], ['💡 noted for alpha', 64]);
  assert.deepStrictEqual(evShape(s), [{ type: 'modal', form: 'idea', project: 'alpha', fields: { title: 'A title', text: 'body' }, user: 'U1' }]);
});

test('new-spec submit: modal event and Sent to <project>\'s lead.', async () => {
  const s = setup({ project: 'my.proj-1' });
  const i = await s.run(fakeModal({ customId: 'ab:modal:new-spec:my.proj-1', fields: { what: ' W ', why: ' Y ' } }));
  assert.strictEqual(i.replies[0].content, "Sent to my.proj-1's lead.");
  assert.deepStrictEqual(evShape(s)[0].fields, { what: 'W', why: 'Y' });
  assert.strictEqual(evShape(s)[0].project, 'my.proj-1');
});

test('project mode: project defaults to the dir name; actions go to its own events dir', async () => {
  const s = setup({ project: 'myproj' });
  const i = await s.run(fakeCommand({ name: 'pause' }));
  assert.strictEqual(i.replies[0].content, 'Sent to myproj.');
  assert.deepStrictEqual(evShape(s), [{ type: 'slash', command: 'pause', project: 'myproj', user: 'U1' }]);
  const m = await s.run(fakeCommand({ name: 'idea' }));
  assert.strictEqual(m.modals[0].custom_id, 'ab:modal:idea:myproj');
});

test('no views.json: every command that reads it says so; actions still work', async () => {
  const none = setup({ project: 'myproj', views: null });
  for (const [name, options] of [['status'], ['queue'], ['tasks'], ['approvals'], ['lead', { action: 'status' }], ['lead', { action: 'restart' }], ['lead', { action: 'handoff' }]]) {
    const i = await none.run(fakeCommand({ name, options }));
    assert.deepStrictEqual([i.replies[0].content, i.replies[0].flags], ['Board data not available yet.', 64], name);
  }
  assert.ok(evShape(none).every((e) => e.type === 'read'));
  const c = await none.run(fakeCommand({ name: 'resume' }));
  assert.strictEqual(c.replies[0].content, 'Sent to myproj.');
});

test('/queue over 900: a detail.md file, nothing cut', async () => {
  const s = setup({ views: { ...VIEWS, queue: { alpha: 'q'.repeat(5000) } } });
  const i = fakeCommand({ name: 'queue', options: { project: 'alpha' } });
  const seen = [];
  const orig = i.reply;
  i.reply = async (x) => { seen.push((x.files || []).map((f) => ({ name: f.name, text: fs.readFileSync(f.attachment, 'utf8') }))); return orig(x); };
  await s.run(i);
  assert.ok(Array.from(i.replies[0].content).length <= 900);
  assert.strictEqual(seen[0][0].name, 'detail.md');
  assert.ok(seen[0][0].text.includes('q'.repeat(5000)));
  assert.deepStrictEqual(fs.readdirSync(path.join(s.dir, 'tmp')), []); // deleted after the reply
});

test('attach wires command and modal interactions through the same handler', async () => {
  const s = setup();
  s.bridge.attach();
  const i = fakeCommand({ name: 'status' });
  s.client.emit('interactionCreate', i);
  await new Promise((r) => setTimeout(r, 20));
  assert.strictEqual(i.replies[0].content, 'ℹ️ alpha block');
});

test('option lengths keep the custom_ids under 100 chars', () => {
  const np = commands.payload('agent-board').find((c) => c.name === 'new-project');
  assert.strictEqual(np.options.find((x) => x.name === 'name').max_length, 60);
  assert.ok(`ab:modal:new-spec:${'p'.repeat(60)}`.length <= 100);
  // /source has its own options, each with a max_length: the URL, then the optional name (scout_sources.NAME_RE allows 40)
  const src = commands.payload('agent-board').find((c) => c.name === 'source');
  assert.deepStrictEqual(src.options.map((x) => [x.name, x.required, x.max_length]), [['url', true, 500], ['name', false, 40]]);
});

test('a whitespace-only required modal field: Empty <field>. and no event', async () => {
  const s = setup();
  const a = await s.run(fakeModal({ customId: 'ab:modal:idea:alpha', fields: { title: '   ', text: 'x' } }));
  assert.deepStrictEqual([a.replies[0].content, a.replies[0].flags], ['Empty title.', 64]);
  const b = await s.run(fakeModal({ customId: 'ab:modal:new-spec:alpha', fields: { what: 'w', why: ' \n ' } }));
  assert.strictEqual(b.replies[0].content, 'Empty why.');
  assert.deepStrictEqual(s.events(), []);
});

test('ctx.views is the one reader of views.json', () => {
  const s = setup();
  assert.strictEqual(s.bridge.ctx.views().status.alpha, 'alpha block');
});

const ACK = (p) => `asked the ${p} lead, about 1 min`;
// <root>/<project>/lead-state.json, the file the liveness rule reads; `ageMs` before the bridge's clock
function leadState(s, project, ageMs = 0, state = 'ready') {
  const d = path.join(s.dir, '..', project);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'lead-state.json'), JSON.stringify({ state, at: new Date(1700000000000 - ageMs).toISOString() }));
}

test('/ideas on a project bot covers its own project in any channel', async () => {
  const s = setup({ project: 'myproj' });
  leadState(s, 'myproj');
  const i = await s.run(fakeCommand({ name: 'ideas' }));
  assert.deepStrictEqual([i.replies[0].content, i.replies[0].flags], [ACK('myproj'), 64]);
  assert.deepStrictEqual(evShape(s), [{ type: 'slash', command: 'ideas', project: 'myproj', bridge: 'myproj', user: 'U1' }]);
});

test('ideas: no live lead answers and writes no event', async () => {
  // mutation: skip the liveness check -> the ack is "asked the … lead" and an event is written
  const s = setup();
  leadState(s, 'alpha', 181 * 1000); // stale; beta has no lead-state.json
  const b = setup({ project: 'beta' });
  for (const [bot, project] of [[s, 'alpha'], [b, 'beta']]) {
    const i = await bot.run(fakeCommand({ name: 'ideas', options: { project } }));
    assert.deepStrictEqual([i.replies[0].content, i.replies[0].flags], [`no lead running for ${project}`, 64]);
  }
  assert.deepStrictEqual([...s.events(), ...b.events()], []);
});

test('ideas: a fresh lead-state saying down is no live lead', async () => {
  // mutation: check only stale() -> the ack is "asked the … lead" and an event is written
  const s = setup();
  leadState(s, 'alpha', 0, 'down'); // the engine writes a fresh `at` with state down when there is no lead
  const i = await s.run(fakeCommand({ name: 'ideas', options: { project: 'alpha' } }));
  assert.deepStrictEqual([i.replies[0].content, i.replies[0].flags], ['no lead running for alpha', 64]);
  assert.deepStrictEqual(s.events(), []);
});

test('/ideas <own project> writes it', async () => {
  const s = setup();
  leadState(s, 'alpha');
  const a = await s.run(fakeCommand({ name: 'ideas', options: { project: 'alpha' } }));
  assert.strictEqual(a.replies[0].content, ACK('alpha'));
  assert.deepStrictEqual(evShape(s), [{ type: 'slash', command: 'ideas', project: 'alpha', bridge: 'alpha', user: 'U1' }]);
});

// ---- /tasks, /lead, /gauth, ireply (lead recovery) ----
const reply0 = (i) => i.replies[0];
const btns = (r) => r.components.flatMap((row) => row.components);

test('strangers are refused for every new command, button, select and modal', async () => {
  const s = setup();
  const items = [
    fakeCommand({ name: 'tasks', options: { project: 'alpha' }, user: 'U7' }),
    fakeCommand({ name: 'lead', options: { action: 'status', project: 'alpha' }, user: 'U7' }),
    fakeCommand({ name: 'gauth', options: { project: 'alpha' }, user: 'U7' }),
    fakeInteraction({ customId: 'ab:lead:restart:alpha:1700000000000', user: 'U7' }),
    fakeInteraction({ customId: 'ab:lead:cancel:alpha:1700000000000', user: 'U7' }),
    fakeInteraction({ customId: 'ab:gauth:code:alpha', user: 'U7' }),
    fakeModal({ customId: 'ab:modal:gauth:alpha', fields: { code: 'x' }, user: 'U7' }),
  ];
  for (const i of items) {
    await s.run(i);
    assert.deepStrictEqual(i.replies.map((r) => [r.content, r.flags]), [['Not authorized.', 64]]);
  }
  const ev = evShape(s);
  assert.strictEqual(ev.length, 7);
  assert.ok(ev.every((e) => e.type === 'rejected' && e.user === 'U7'));
  assert.deepStrictEqual(items.map((i) => (i.deferredReplies?.length || 0) + (i.modals?.length || 0) + (i.edits?.length || 0) + (i.updates?.length || 0)), items.map(() => 0));
});

test('/tasks <p>: private bulleted reply from views.tasks, or no task list', async () => {
  const s = setup();
  const a = await s.run(fakeCommand({ name: 'tasks', options: { project: 'alpha' } }));
  assert.deepStrictEqual([reply0(a).content, reply0(a).flags], ['ℹ️ alpha tasks: 2 lines\n• T1 do it\n• T2 done', 64]);
  const b = await setup({ project: 'beta' }).run(fakeCommand({ name: 'tasks', options: { project: 'beta' } }));
  assert.strictEqual(reply0(b).content, 'no task list for beta');
});

test('/tasks alone outside the home channel: the own list, no menu', async () => {
  const s = setup({ views: { ...VIEWS, tasks: { alpha: 'M1', beta: 'T1' } } });
  const a = await s.run(fakeCommand({ name: 'tasks', channelId: 'CC' }));
  assert.strictEqual(reply0(a).content, 'ℹ️ alpha tasks: 1 lines\n• M1');
  assert.ok(!reply0(a).components);
});

test('/lead status: private bulleted reply from views.leads', async () => {
  const s = setup();
  const a = await s.run(fakeCommand({ name: 'lead', options: { action: 'status', project: 'alpha' } }));
  assert.strictEqual(reply0(a).flags, 64);
  assert.strictEqual(reply0(a).content, 'ℹ️ alpha lead: status\n• window claude · pane %3 · pid 4242\n• state idle · bot held\n• context 41%\n• newest handoff 2026-handoff-a.md (9m ago)');
  const b = await setup({ project: 'beta' }).run(fakeCommand({ name: 'lead', options: { action: 'status', project: 'beta' } }));
  assert.match(reply0(b).content, /context unknown\n• newest handoff none/);
  assert.match(reply0(b).content, /bot not held/);
});

test('/lead restart: preview with Confirm and Cancel; busy suffix; no events yet', async () => {
  const s = setup();
  const a = await s.run(fakeCommand({ name: 'lead', options: { action: 'restart', project: 'alpha' } }));
  assert.strictEqual(reply0(a).content, 'restart the alpha lead in window claude with --resume sess-abc');
  const [c, x] = btns(reply0(a));
  assert.match(c.custom_id, /^ab:lead:restart:alpha:17000000000\d+$/);
  assert.match(x.custom_id, /^ab:lead:cancel:alpha:17000000000\d+$/);
  assert.deepStrictEqual([c.label, x.label], ['Confirm', 'Cancel']);
  assert.strictEqual(evShape(s).length, 0);
  const views = { ...VIEWS, leads: { alpha: { ...VIEWS.leads.alpha, state: 'working' } } };
  const s2 = setup({ views });
  const b = await s2.run(fakeCommand({ name: 'lead', options: { action: 'restart', project: 'alpha' } }));
  assert.strictEqual(reply0(b).content, 'restart the alpha lead in window claude with --resume sess-abc; it is working right now');
  const v3 = { ...VIEWS, leads: { alpha: { ...VIEWS.leads.alpha, state: 'waiting' } } };
  const c3 = await setup({ views: v3 }).run(fakeCommand({ name: 'lead', options: { action: 'restart', project: 'alpha' } }));
  assert.strictEqual(reply0(c3).content, 'restart the alpha lead in window claude with --resume sess-abc; it is waiting right now');
});

test('/lead handoff: preview names the doc and its age', async () => {
  const s = setup();
  const a = await s.run(fakeCommand({ name: 'lead', options: { action: 'handoff', project: 'alpha' } }));
  assert.strictEqual(reply0(a).content, 'start a fresh lead from 2026-handoff-a.md, written 9 min ago');
  assert.match(btns(reply0(a))[0].custom_id, /^ab:lead:handoff:alpha:/);
});

test('/lead restart|handoff with a missing field: cannot <action> <p>, no buttons', async () => {
  const s = setup({ project: 'beta' });
  const noSess = setup({ views: { ...VIEWS, leads: { alpha: { ...VIEWS.leads.alpha, session_id: null } } } });
  const b = await noSess.run(fakeCommand({ name: 'lead', options: { action: 'restart', project: 'alpha' } }));
  assert.strictEqual(reply0(b).content, 'cannot restart alpha: no session id');
  const c = await s.run(fakeCommand({ name: 'lead', options: { action: 'handoff', project: 'beta' } }));
  assert.strictEqual(reply0(c).content, 'cannot handoff beta: no handoff doc');
  assert.ok(!reply0(c).components);
});

test('/lead restart with the session open and no lead pane offers a start; Confirm writes the restart event once', async () => {
  // mutation: keep the "no lead pane" refusal -> no buttons
  for (const leads of [VIEWS.leads, {}]) { // an entry without a pane, and no entry at all
    const s = setup({ project: 'beta', views: { ...VIEWS, leads } });
    const a = await s.run(fakeCommand({ name: 'lead', options: { action: 'restart' } }));
    assert.deepStrictEqual([reply0(a).content, reply0(a).flags], ['beta has no lead; start a new one in its session', 64]);
    assert.deepStrictEqual(btns(reply0(a)).map((b) => b.label), ['Confirm', 'Cancel']);
    assert.deepStrictEqual(s.events(), []);
    for (const id of ['iid-a', 'iid-b']) await s.run(fakeInteraction({ customId: btns(reply0(a))[0].custom_id, user: 'U1', ephemeral: true, id }));
    assert.deepStrictEqual(evShape(s), [{ type: 'slash', command: 'lead', action: 'restart', project: 'beta', user: 'U1', iid: 'iid-a' }]);
  }
});

test('/lead Cancel answers cancelled and writes no event', async () => {
  const s = setup();
  const i = await s.run(fakeInteraction({ customId: 'ab:lead:cancel:alpha:1700000000000', user: 'U1', ephemeral: true }));
  assert.strictEqual(i.updates[0].content, 'cancelled');
  assert.deepStrictEqual(i.updates[0].components, []);
  assert.strictEqual(evShape(s).length, 0);
});

test('/lead Confirm older than 5 minutes: expired, no event', async () => {
  const t0 = 1700000000000;
  const s = setup({ clock: () => t0 + 5 * 60 * 1000 + 1 });
  const i = await s.run(fakeInteraction({ customId: `ab:lead:restart:alpha:${t0}`, user: 'U1', ephemeral: true }));
  assert.strictEqual(i.updates[0].content, 'expired; run /lead again');
  assert.strictEqual(i.deferred, 0);
  assert.strictEqual(evShape(s).length, 0);
});

test('/lead Confirm in time: deferUpdate, event with iid, the interaction is kept for ireply', async () => {
  const t0 = 1700000000000;
  const s = setup({ clock: () => t0 + 1000 });
  const i = await s.run(fakeInteraction({ customId: `ab:lead:restart:alpha:${t0}`, user: 'U1', ephemeral: true, id: 'iid-77' }));
  assert.deepStrictEqual(i.updates.map((u) => [u.content, u.components]), [['running…', []]]);
  assert.deepStrictEqual(evShape(s), [{ type: 'slash', command: 'lead', action: 'restart', project: 'alpha', user: 'U1', iid: 'iid-77' }]);
  fs.writeFileSync(path.join(s.dir, 'outbox', '1.json'), JSON.stringify({ op: 'ireply', iid: 'iid-77', content: 'restarted' }));
  await s.bridge.tick();
  assert.strictEqual(i.edits[0].content, 'restarted');
  assert.strictEqual(s.client.callsOf('send').length, 0);
});

test('/gauth: deferReply private, kept, event; Enter code button opens the modal; submit sends the event', async () => {
  const s = setup();
  const g = await s.run(fakeCommand({ name: 'gauth', options: { project: 'alpha' }, id: 'iid-g' }));
  assert.deepStrictEqual(g.deferredReplies.map((d) => d.flags), [64]);
  assert.deepStrictEqual(evShape(s), [{ type: 'slash', command: 'gauth', project: 'alpha', user: 'U1', iid: 'iid-g' }]);
  const b = await s.run(fakeInteraction({ customId: 'ab:gauth:code:alpha', user: 'U1' }));
  const m = b.modals[0];
  assert.strictEqual(m.custom_id, 'ab:modal:gauth:alpha');
  const inputs = m.components.flatMap((r) => r.components);
  assert.deepStrictEqual(inputs.map((x) => [x.type, x.custom_id, x.style]), [[4, 'code', 1]]);
  const sub = await s.run(fakeModal({ customId: 'ab:modal:gauth:alpha', fields: { code: '  4/0AbC-secret ' }, user: 'U1' }));
  assert.strictEqual(sub.replies[0].content, 'Code sent.');
  assert.strictEqual(sub.replies[0].flags, 64);
  assert.deepStrictEqual(evShape(s)[1], { type: 'modal', form: 'gauth', project: 'alpha', user: 'U1', text: '4/0AbC-secret' });
  assert.ok(s.logs.some((l) => l.includes('modal gauth alpha from U1')));
  assert.ok(!s.logs.some((l) => l.includes('4/0AbC')));
});

test('/gauth modal with an empty code sends no event', async () => {
  const s = setup();
  const sub = await s.run(fakeModal({ customId: 'ab:modal:gauth:alpha', fields: { code: '  ' }, user: 'U1' }));
  assert.strictEqual(sub.replies[0].content, 'Empty code.');
  assert.strictEqual(evShape(s).length, 0);
});

test('ireply: components become rows; unknown iid falls back to a channel post and logs it', async () => {
  const s = setup();
  const g = await s.run(fakeCommand({ name: 'gauth', options: { project: 'alpha' }, id: 'iid-g' }));
  const put = (n, op) => fs.writeFileSync(path.join(s.dir, 'outbox', `${n}.json`), JSON.stringify(op));
  put(1, { op: 'ireply', iid: 'iid-g', content: 'open the link', components: [[{ label: 'Enter code', style: 1, custom_id: 'ab:gauth:code:alpha' }]] });
  put(2, { op: 'ireply', iid: 'nope', content: 'lost reply' });
  await s.bridge.tick();
  assert.strictEqual(g.edits[0].content, 'open the link');
  assert.deepStrictEqual(g.edits[0].components[0].components.map((b) => [b.label, b.custom_id]), [['Enter code', 'ab:gauth:code:alpha']]);
  const sent = s.client.callsOf('send');
  assert.deepStrictEqual(sent.map((c) => [c.target, c.payload.content]), [['C1', 'lost reply']]);
  assert.ok(s.logs.some((l) => l.includes('ireply nope fell back to post')));
});

test('ireply: an interaction kept more than 14 minutes is expired and falls back', async () => {
  let t = 1700000000000;
  const s = setup({ clock: () => t });
  const g = await s.run(fakeCommand({ name: 'gauth', options: { project: 'alpha' }, id: 'iid-old' }));
  t += 840 * 1000 + 1;
  fs.writeFileSync(path.join(s.dir, 'outbox', '1.json'), JSON.stringify({ op: 'ireply', iid: 'iid-old', content: 'late' }));
  await s.bridge.tick();
  assert.strictEqual(g.edits.length, 0);
  assert.deepStrictEqual(s.client.callsOf('send').map((c) => c.payload.content), ['late']);
  assert.ok(s.logs.some((l) => l.includes('ireply iid-old fell back to post')));
});

test('/lead Confirm twice on the same custom id: one event, the second says already confirmed; the first click is kept', async () => {
  const t0 = 1700000000000;
  const s = setup({ clock: () => t0 + 1000 });
  const cid = `ab:lead:restart:alpha:${t0}`;
  const a = await s.run(fakeInteraction({ customId: cid, user: 'U1', ephemeral: true, id: 'iid-a' }));
  const b = await s.run(fakeInteraction({ customId: cid, user: 'U1', ephemeral: true, id: 'iid-b' }));
  assert.strictEqual(evShape(s).length, 1);
  assert.strictEqual(b.updates[0].content, 'already confirmed');
  assert.deepStrictEqual(b.updates[0].components, []);
  fs.writeFileSync(path.join(s.dir, 'outbox', '1.json'), JSON.stringify({ op: 'ireply', iid: 'iid-a', content: 'restarted' }));
  await s.bridge.tick();
  assert.strictEqual(a.edits[0].content, 'restarted');
  assert.strictEqual(b.edits.length, 0);
});

test('/lead Cancel consumes the id: a later Confirm on it writes no event', async () => {
  const t0 = 1700000000000;
  const s = setup({ clock: () => t0 + 1000 });
  await s.run(fakeInteraction({ customId: `ab:lead:cancel:alpha:${t0}`, user: 'U1', ephemeral: true }));
  const c = await s.run(fakeInteraction({ customId: `ab:lead:restart:alpha:${t0}`, user: 'U1', ephemeral: true }));
  assert.strictEqual(c.updates[0].content, 'already confirmed');
  assert.strictEqual(evShape(s).length, 0);
});

test('ireply with private: true and an unknown iid posts nothing and logs dropped (private)', async () => {
  const s = setup();
  fs.writeFileSync(path.join(s.dir, 'outbox', '1.json'), JSON.stringify({ op: 'ireply', iid: 'nope', content: 'secret link', private: true }));
  await s.bridge.tick();
  assert.strictEqual(s.client.callsOf('send').length, 0);
  assert.ok(s.logs.some((l) => l.includes('ireply nope dropped (private)')));
});

test('ireply: editReply throws -> no channel post, logs the failure', async () => {
  const s = setup();
  const g = await s.run(fakeCommand({ name: 'gauth', options: { project: 'alpha' }, id: 'iid-t' }));
  g.editReply = async () => { throw new Error('boom 503'); };
  fs.writeFileSync(path.join(s.dir, 'outbox', '1.json'), JSON.stringify({ op: 'ireply', iid: 'iid-t', content: 'x' }));
  await s.bridge.tick();
  assert.strictEqual(s.client.callsOf('send').length, 0);
  assert.ok(s.logs.some((l) => l.includes('ireply iid-t failed: boom 503')));
});

test('/gauth modal: the answer follows the write; a failed write answers could not send', async () => {
  const s = setup();
  const sub = await s.run(fakeModal({ customId: 'ab:modal:gauth:alpha', fields: { code: 'abc' }, user: 'U1' }));
  assert.strictEqual(sub.replies[0].content, 'Code sent.');
  const s2 = setup();
  fs.rmSync(path.join(s2.dir, 'events'), { recursive: true, force: true });
  fs.writeFileSync(path.join(s2.dir, 'events'), 'not a dir');
  const bad = await s2.run(fakeModal({ customId: 'ab:modal:gauth:alpha', fields: { code: 'abc' }, user: 'U1' }));
  assert.strictEqual(bad.replies[0].content, 'could not send the code; run /gauth again');
});

test('outside the home channel, in a DM and with no channel in bridge.json a command acts on the own project', async () => {
  for (const [channel, extra] of [['C1', { channelId: 'CC' }], ['C1', { channelId: 'D1', channel: { id: 'D1', parentId: null } }], [null, {}]]) {
    const s = setup({ project: 'myproj', channel });
    const p = await s.run(fakeCommand({ name: 'pause', ...extra }));
    assert.strictEqual(p.replies[0].content, 'Sent to myproj.');
    const m = await s.run(fakeCommand({ name: 'idea', ...extra }));
    assert.strictEqual(m.modals[0].custom_id, 'ab:modal:idea:myproj');
    await s.run(fakeCommand({ name: 'gauth', ...extra }));
    assert.deepStrictEqual(evShape(s).map((e) => [e.command, e.project]), [['pause', 'myproj'], ['gauth', 'myproj']]);
  }
});

test('a named other project is refused', async () => {
  const s = setup({ project: 'myproj', views: { ...VIEWS, projects: ['beta', 'myproj'] } });
  leadState(s, 'beta');
  const asks = [['status'], ['queue'], ['tasks'], ['pause'], ['resume'], ['idea'], ['new-spec'], ['ideas'], ['approvals'],
    ['lead', { action: 'status' }], ['lead', { action: 'restart' }], ['lead', { action: 'handoff' }], ['gauth']];
  for (const channelId of ['C1', 'CC']) {
    for (const [name, options] of asks) {
      const i = await s.run(fakeCommand({ name, options: { ...options, project: 'beta' }, channelId }));
      assert.deepStrictEqual(i.replies.map((r) => [r.content, r.flags]), [['This bot covers only myproj.', 64]], name);
      assert.deepStrictEqual([i.deferredReplies.length, i.modals.length], [0, 0], name);
    }
  }
  assert.deepStrictEqual(evShape(s), [...asks, ...asks].map(([name]) => ({ type: 'rejected', what: `/${name}`, project: 'beta', user: 'U1' })));
});

// The board drops an event that names another project without answering, so a deferred reply would never complete.
for (const [name, options] of [['lead', { action: 'restart' }], ['gauth', {}]]) {
  test(`/${name} naming another project is answered before any defer`, async () => {
    const s = setup({ project: 'myproj' });
    const i = await s.run(fakeCommand({ name, options: { ...options, project: 'beta' } }));
    assert.deepStrictEqual([i.replies[0].content, i.deferred, i.deferredReplies.length], ['This bot covers only myproj.', 0, 0]);
    assert.deepStrictEqual(evShape(s).map((e) => e.type), ['rejected']);
  });
}

test('the own project named is a normal answer, also when views.json does not list it', async () => {
  const s = setup({ project: 'nope' });
  const a = await s.run(fakeCommand({ name: 'pause', options: { project: 'nope' } }));
  assert.strictEqual(a.replies[0].content, 'Sent to nope.');
  const b = await s.run(fakeCommand({ name: 'status', options: { project: 'nope' } }));
  assert.strictEqual(b.replies[0].content, 'ℹ️ No status for nope.');
  assert.deepStrictEqual(evShape(s).map((e) => e.type), ['slash', 'read']);
});

// ---- round trip: the real board/discord_views.write feeds the real commands.handle ----
const BOARD = path.join(__dirname, '..', '..', '..', 'board');
// alpha has a session; agent-board is the closed host. Lead pids, holder lookup, tap and handoff doc are all scratch.
const WRITE_VIEWS = `
import json, os, sys
from pathlib import Path
sys.path.insert(0, sys.argv[1])
import discord_dialogs, discord_views
root = Path(os.environ["TC_STATE"])
NOW = 1800000000.0
def put(p, v):
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(v if isinstance(v, str) else json.dumps(v))
put(root / "handoffs" / "h.md", "Project: /scratch/alpha\\nFocus\\n")
os.utime(root / "handoffs" / "h.md", (NOW - 540, NOW - 540))
put(root / "statusline" / "s.json", {"session_id": "sess-abc", "received_at": NOW - 5, "context_window": {"used_percentage": 41}})
dialog = lambda p, head: {"project": p, "dir": str(root / "discord" / p), "header": head}
put(root / "discord" / "alpha" / "feed-state.json", {"spec_floor": {"k": 0}, "running_thread_key": "k"})
put(discord_dialogs.state_path(), {"dialogs": {"k1": dialog("alpha", "alpha: merge it?"), "k2": dialog("agent-board", "host: still open?")}})
records = [{"project": "alpha", "needs_you": [], "alerts": []}]
tasks = {"alpha": [{"id": "1", "subject": "Plan & run: docs/superpowers/specs/y.md", "status": "in_progress"},
                   {"id": "2", "subject": "do it", "status": "pending"}]}
lead = {"alpha": {"window": "claude", "pane": "%3", "pane_pid": 100, "pid": 4242, "session_id": "sess-abc", "state": "idle", "root": "/scratch/alpha"}}
assert discord_views.write(records, tasks, NOW, lead_info=lead, holder_panes=lambda panes: {"%3"},
                           handoffs=str(root / "handoffs"), closed=("agent-board",))
`;

test('round trip: views.json as the board writes it answers /status, /queue, /tasks, /approvals and /lead', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dbrt-'));
  const dirOf = (p) => path.join(root, 'discord', p);
  for (const [project, channel, dialogs] of [['alpha', 'C1', { k1: 'm1' }], ['agent-board', 'C2', { k2: 'm2' }]]) {
    fs.mkdirSync(path.join(dirOf(project), 'outbox'), { recursive: true });
    fs.writeFileSync(path.join(dirOf(project), 'bridge.json'), JSON.stringify({ channel, user: 'U1' }));
    fs.writeFileSync(path.join(dirOf(project), 'bridge-state.json'), JSON.stringify({ guild_id: 'G1', dialogs }));
    fs.writeFileSync(path.join(dirOf(project), '.env'), 'DISCORD_BOT_TOKEN=TOK.abc.SECRETSECRETSECRET\n');
    fs.writeFileSync(path.join(dirOf(project), 'access.json'), JSON.stringify({ allowFrom: ['U1'] }));
  }
  fs.mkdirSync(path.join(root, 'home'));
  execFileSync('python3', ['-I', '-B', '-c', WRITE_VIEWS, BOARD], {
    env: { PATH: process.env.PATH, HOME: path.join(root, 'home'), TC_STATE: root, TC_ENGINE_DIR: path.join(root, 'engine') },
    timeout: 10000,
  });
  const asker = (project) => {
    const bridge = createBridge({ dir: dirOf(project), client: new FakeClient({ guildId: 'G1' }), now: () => 1800000000000 });
    return async (name, options) => { const i = fakeCommand({ name, options }); await bridge.onInteraction(i); return i.replies[0].content; };
  };
  return (async () => {
    const open = asker('alpha');
    assert.strictEqual(await open('status'), 'ℹ️ **alpha** · queue: running y (tasks 0/1 · spec 1 of 1) · blockers: none · waiting on you: 0 · <https://discord.com/channels/G1/C1>');
    assert.strictEqual(await open('queue'), 'ℹ️ alpha queue: 2 lines\n• queue: running y (tasks 0/1 · spec 1 of 1)\n• ▶ y');
    assert.strictEqual(await open('tasks'), 'ℹ️ alpha tasks: 1 lines\n• #2 pending - - do it');
    assert.strictEqual(await open('approvals'), 'ℹ️ open decisions: 1\n• alpha: merge it? https://discord.com/channels/G1/C1/m1');
    assert.strictEqual(await open('lead', { action: 'status' }), 'ℹ️ alpha lead: status\n• window claude · pane %3 · pid 4242\n• state idle · bot held\n• context 41%\n• newest handoff h.md (9m ago)');
    assert.strictEqual(await open('lead', { action: 'restart' }), 'restart the alpha lead in window claude with --resume sess-abc');

    const closed = asker('agent-board');
    assert.strictEqual(await closed('status'), 'ℹ️ **agent-board** · session closed');
    assert.strictEqual(await closed('queue'), 'No queue for agent-board.');
    assert.strictEqual(await closed('tasks'), 'no task list for agent-board');
    assert.strictEqual(await closed('approvals'), 'The agent-board session is closed.\nℹ️ open decisions: 1\n• host: still open? https://discord.com/channels/G1/C2/m2');
    assert.strictEqual(await closed('lead', { action: 'status' }), 'no lead info for agent-board');
    // the board's own text (board/discord_commands.py _lead_event), as its reply is posted
    assert.strictEqual(await closed('lead', { action: 'restart' }), 'ℹ️ the agent-board session is closed; open it with `agent-board dev` and retry');
  })();
});
