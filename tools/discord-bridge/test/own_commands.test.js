'use strict';
// What the agent-board bot answers to every command typed in the channel of another project (alpha), and the event each one
// writes into that project's folder. Nothing goes to the agent-board folder's events. Every expected text, form and event is a literal. /approvals is not here.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createBridge } = require('../bridge');
const { FakeClient, fakeCommand, fakeModal, fakeInteraction } = require('./fake-client');

const NOW = 1700000000000;
const DOC = '/h/2026-handoff-a.md';
const VIEWS = {
  ts: 1, projects: ['alpha'],
  status: { alpha: 'alpha block' }, queue: { alpha: 'running x (1/2)' }, tasks: { alpha: 'T1 do it\nT2 done' },
  leads: { alpha: { window: 'claude', pane: '%3', pid: 4242, state: 'idle', holds_bot: true, context_pct: 41, session_id: 'sess-abc', doc: DOC, doc_age_s: 540 } },
};

// <root>/alpha is the channel's project, <root>/agent-board the bridge's own folder; views.json is in the shared one.
function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dbo-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, 'alpha');
  const host = path.join(root, 'agent-board');
  for (const d of [dir, host, path.join(root, '_shared')]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(root, '_shared', 'views.json'), JSON.stringify(VIEWS));
  fs.writeFileSync(path.join(dir, 'bridge.json'), JSON.stringify({ channel: 'C1', user: 'U1' }));
  fs.writeFileSync(path.join(host, 'bridge.json'), JSON.stringify({ channel: 'H1', user: 'U1' }));
  fs.writeFileSync(path.join(host, 'access.json'), JSON.stringify({ allowFrom: ['U1', 'U7'] })); // U7: the host's allowlist is not alpha's
  fs.writeFileSync(path.join(host, '.env'), 'DISCORD_BOT_TOKEN=TOK.abc.SECRETSECRETSECRET\n');
  fs.writeFileSync(path.join(dir, 'access.json'), JSON.stringify({ allowFrom: ['U1'] }));
  fs.writeFileSync(path.join(dir, 'lead-state.json'), JSON.stringify({ at: '2023-11-14T22:13:20.000Z', state: 'ready' })); // NOW
  const bridge = createBridge({ dir: host, client: new FakeClient({ guildId: 'G1' }), now: () => NOW, sleep: async () => {} });
  const events = () => {
    try { return fs.readdirSync(path.join(dir, 'events')).sort().map((n) => JSON.parse(fs.readFileSync(path.join(dir, 'events', n), 'utf8'))); } catch { return []; }
  };
  t.after(() => assert.ok(!fs.existsSync(path.join(host, 'events')), 'an event in the agent-board folder'));
  const run = async (i) => { await bridge.onInteraction(i); return i; };
  return { events, run };
}

// A private reply, whole.
const said = (content, extra = {}) => ({ content, allowedMentions: { parse: [] }, ...extra, flags: 64 });
const command = (name, options) => fakeCommand({ name, options });

async function answers(t, name, content, event, options) {
  const s = setup(t);
  const i = await s.run(command(name, options));
  assert.deepStrictEqual(i.replies, [said(content)]);
  assert.deepStrictEqual(s.events(), [event]);
}

test('/status', (t) => answers(t, 'status', 'ℹ️ alpha block', { type: 'read', what: '/status', user: 'U1', ts: 1700000000000 }));

test('/queue', (t) => answers(t, 'queue', 'ℹ️ alpha queue: 1 lines\n• running x (1/2)', { type: 'read', what: '/queue', user: 'U1', ts: 1700000000000 }));

test('/tasks', (t) => answers(t, 'tasks', 'ℹ️ alpha tasks: 2 lines\n• T1 do it\n• T2 done', { type: 'read', what: '/tasks', user: 'U1', ts: 1700000000000 }));

test('/pause', (t) => answers(t, 'pause', 'Sent to alpha.', { type: 'slash', command: 'pause', project: 'alpha', user: 'U1', ts: 1700000000000 }));

test('/resume', (t) => answers(t, 'resume', 'Sent to alpha.', { type: 'slash', command: 'resume', project: 'alpha', user: 'U1', ts: 1700000000000 }));

test('/ideas', (t) => answers(t, 'ideas', 'asked the alpha lead, about 1 min', { type: 'slash', command: 'ideas', project: 'alpha', bridge: 'alpha', user: 'U1', ts: 1700000000000 }));

test('/lead status', (t) => answers(t, 'lead',
  'ℹ️ alpha lead: status\n• window claude · pane %3 · pid 4242\n• state idle · bot held\n• context 41%\n• newest handoff 2026-handoff-a.md (9m ago)',
  { type: 'read', what: '/lead status', user: 'U1', ts: 1700000000000 }, { action: 'status' }));

const rows = (confirm, cancel) => [{ type: 1, components: [
  { type: 2, style: 3, label: 'Confirm', custom_id: confirm },
  { type: 2, style: 2, label: 'Cancel', custom_id: cancel },
] }];

async function leadAction(t, action, preview, confirmId, cancelId) {
  const s = setup(t);
  const a = await s.run(command('lead', { action }));
  assert.deepStrictEqual(a.replies, [said(preview, { components: rows(confirmId, cancelId) })]);
  assert.deepStrictEqual(s.events(), []);
  const b = await s.run(fakeInteraction({ customId: confirmId, user: 'U1', ephemeral: true }));
  assert.deepStrictEqual(b.updates, [{ content: 'running…', allowedMentions: { parse: [] }, components: [] }]);
  assert.deepStrictEqual(s.events(), [{ type: 'slash', command: 'lead', action, project: 'alpha', user: 'U1', iid: 'iid-c', ts: 1700000000000 }]);
}

test('/lead restart: preview, then Confirm', (t) => leadAction(t, 'restart', 'restart the alpha lead in window claude with --resume sess-abc',
  'ab:lead:restart:alpha:1700000000000', 'ab:lead:cancel:alpha:1700000000000'));

test('/lead handoff: preview, then Confirm', (t) => leadAction(t, 'handoff', 'start a fresh lead from 2026-handoff-a.md, written 9 min ago',
  'ab:lead:handoff:alpha:1700000000000', 'ab:lead:cancel:alpha:1700000000000'));

const field = (custom_id, label, style, max_length) => ({ type: 1, components: [{ type: 4, custom_id, label, style, max_length, required: true }] });

async function form(t, name, shown, fields, ack, event) {
  const s = setup(t);
  const a = await s.run(command(name));
  assert.deepStrictEqual(a.modals, [shown]);
  assert.deepStrictEqual(a.replies, []);
  assert.deepStrictEqual(s.events(), []);
  const b = await s.run(fakeModal({ customId: shown.custom_id, fields }));
  assert.deepStrictEqual(b.replies, [said(ack)]);
  assert.deepStrictEqual(s.events(), [event]);
}

test('/idea: form, then submit', (t) => form(t, 'idea',
  { custom_id: 'ab:modal:idea:alpha', title: 'New idea', components: [field('title', 'Title', 1, 100), field('text', 'Text', 2, 1000)] },
  { title: 'A title', text: 'a body' }, '💡 noted for alpha',
  { type: 'modal', form: 'idea', project: 'alpha', fields: { title: 'A title', text: 'a body' }, user: 'U1', ts: 1700000000000 }));

test('/new-spec: form, then submit', (t) => form(t, 'new-spec',
  { custom_id: 'ab:modal:new-spec:alpha', title: 'New spec request', components: [field('what', 'What', 1, 100), field('why', 'Why', 2, 1000)] },
  { what: 'a thing', why: 'a reason' }, "Sent to alpha's lead.",
  { type: 'modal', form: 'new-spec', project: 'alpha', fields: { what: 'a thing', why: 'a reason' }, user: 'U1', ts: 1700000000000 }));

test('/gauth: command, then the code form', async (t) => {
  const s = setup(t);
  const a = await s.run(command('gauth'));
  assert.deepStrictEqual(a.deferredReplies, [{ flags: 64 }]);
  assert.deepStrictEqual(a.replies, []);
  assert.deepStrictEqual(s.events(), [{ type: 'slash', command: 'gauth', project: 'alpha', iid: 'iid-1', user: 'U1', ts: 1700000000000 }]);
  const b = await s.run(fakeInteraction({ customId: 'ab:gauth:code:alpha', user: 'U1' }));
  assert.deepStrictEqual(b.modals, [{ custom_id: 'ab:modal:gauth:alpha', title: 'Google auth code', components: [field('code', 'Code', 1, 400)] }]);
  const c = await s.run(fakeModal({ customId: 'ab:modal:gauth:alpha', fields: { code: 'abc-123' } }));
  assert.deepStrictEqual(c.replies, [said('Code sent.')]);
  assert.deepStrictEqual(s.events().filter((e) => e.type === 'modal'), [{ type: 'modal', form: 'gauth', project: 'alpha', user: 'U1', text: 'abc-123', ts: 1700000000000 }]);
  assert.strictEqual(s.events().length, 2);
});

const click = (customId) => fakeInteraction({ customId, user: 'U7' });
const submit = (customId) => fakeModal({ customId, user: 'U7' });
const stranger = (name, options) => fakeCommand({ name, options, user: 'U7' });
for (const [label, what, make] of [
  ['/status', '/status', () => stranger('status')],
  ['/queue', '/queue', () => stranger('queue')],
  ['/tasks', '/tasks', () => stranger('tasks')],
  ['/lead status', '/lead', () => stranger('lead', { action: 'status' })],
  ['/lead restart', '/lead', () => stranger('lead', { action: 'restart' })],
  ['/lead handoff', '/lead', () => stranger('lead', { action: 'handoff' })],
  ['/lead restart Confirm', 'ab:lead:restart:alpha:1700000000000', () => click('ab:lead:restart:alpha:1700000000000')],
  ['/lead handoff Confirm', 'ab:lead:handoff:alpha:1700000000000', () => click('ab:lead:handoff:alpha:1700000000000')],
  ['/pause', '/pause', () => stranger('pause')],
  ['/resume', '/resume', () => stranger('resume')],
  ['/idea', '/idea', () => stranger('idea')],
  ['/idea submit', 'ab:modal:idea:alpha', () => submit('ab:modal:idea:alpha')],
  ['/new-spec', '/new-spec', () => stranger('new-spec')],
  ['/new-spec submit', 'ab:modal:new-spec:alpha', () => submit('ab:modal:new-spec:alpha')],
  ['/ideas', '/ideas', () => stranger('ideas')],
  ['/gauth', '/gauth', () => stranger('gauth')],
  ['/gauth Enter code', 'ab:gauth:code:alpha', () => click('ab:gauth:code:alpha')],
  ['/gauth code submit', 'ab:modal:gauth:alpha', () => submit('ab:modal:gauth:alpha')],
]) {
  test(`outside the allowlist: ${label}`, async (t) => {
    const s = setup(t);
    const i = await s.run(make());
    assert.deepStrictEqual(i.replies, [{ content: 'Not authorized.', flags: 64 }]);
    assert.deepStrictEqual(i.modals ?? [], []);
    assert.deepStrictEqual(s.events(), [{ type: 'rejected', what, user: 'U7', ts: 1700000000000 }]);
  });
}
