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
const { FakeClient, fakeInteraction, fakeMessage, fakeReaction } = require('./fake-client');

const bases = [];
test.after(() => { for (const b of bases) fs.rmSync(b, { recursive: true, force: true }); });

// <base>/discord/p with its feed file at <base>/feed/p.jsonl, as on disk; a fake desk records the rows.
function setup({ running = true, desk = true } = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'dbdesk-'));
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

test('a hold button tap is one button row; a malformed hold id and a stranger write none', async () => {
  const s = setup();
  const ok = 'ab:desk:c7:hold:approve:0123456789ab';
  const i = fakeInteraction({ customId: ok, user: 'U1', messageId: 'm9', id: '3100001' });
  await s.bridge.onInteraction(i);
  assert.strictEqual(i.deferred, 1);
  assert.deepStrictEqual(s.rows, [{ source: 'button', source_id: '3100001', payload: { custom_id: ok, message_id: 'm9', author_id: 'U1' } }]);
  await s.bridge.onInteraction(fakeInteraction({ customId: 'ab:desk:c7:hold:deny:0123456789ab', user: 'U1', messageId: 'm9', id: '3100002' }));
  assert.strictEqual(s.rows.length, 2);
  for (const bad of ['ab:desk:c7:hold:fail:0123456789ab', 'ab:desk:c7:hold:approve:0123', 'ab:desk:c7:hold:approve:0123456789ab:x']) {
    await s.bridge.onInteraction(fakeInteraction({ customId: bad, user: 'U1', messageId: 'm9', id: `x${bad.length}` }));
  }
  assert.strictEqual(s.rows.length, 2);
  const j = fakeInteraction({ customId: ok, user: 'U9', id: '3100003' });
  await s.bridge.onInteraction(j);
  assert.strictEqual(s.rows.length, 2);
  assert.match(String(j.replies[0]?.content), /Not authorized/);
});

test('TAP_RE takes the hold shape and still takes the old ones', () => {
  assert.ok(deskLib.TAP_RE.test('ab:desk:c7:hold:approve:0123456789ab'));
  assert.ok(deskLib.TAP_RE.test('ab:desk:c7:hold:deny:0123456789ab'));
  assert.ok(!deskLib.TAP_RE.test('ab:desk:c7:hold:fail:0123456789ab'));
  assert.ok(deskLib.TAP_RE.test('ab:desk:c2:opt:1'));
  assert.ok(deskLib.TAP_RE.test('ab:desk:c2:confirm:0123456789ab'));
});

// ---- engine not running: the user confirms the start (final review I8, user decision: Start / Not now).
const PROMPT = 'engine not running; start it?';
const EXPIRED = [{ content: 'this prompt has expired', allowedMentions: { parse: [] }, flags: 64 }];
const prompts = (s) => s.sends().filter((c) => c.payload.content === PROMPT);
const idsOf = (c) => { const [start, cancel] = c.payload.components[0].components.map((b) => b.custom_id); return { start, cancel }; };
// A message with the engine down. -> the custom ids of the latest prompt's buttons
async function down(s, id = '2000001') {
  await s.bridge.onMessage(msg({ id, text: 'status' }));
  return idsOf(prompts(s).at(-1));
}
const click = (customId, o = {}) => fakeInteraction({ customId, user: 'U1', channelId: 'C1', ...o });
const press = async (bridge, customId, o) => { const i = click(customId, o); await bridge.onInteraction(i); return i; };

test('engine not running: a message posts the Start / Not now prompt and starts nothing', async () => {
  const s = setup({ running: false });
  await s.bridge.onMessage(msg({ id: '2000001', text: 'status' }));
  assert.strictEqual(s.rows.length, 1); // the row is written all the same
  assert.strictEqual(s.starts.length, 0);
  assert.strictEqual(s.sends().length, 1);
  const { nonce } = s.st().desk_start;
  assert.match(nonce, /^[0-9a-f]{12}$/);
  assert.deepStrictEqual(s.sends()[0].payload, { content: PROMPT, allowedMentions: { parse: [] }, components: [{ type: 1, components: [
    { type: 2, style: 3, label: 'Start', custom_id: `ab:deskstart:${nonce}:start` },
    { type: 2, style: 2, label: 'Not now', custom_id: `ab:deskstart:${nonce}:cancel` },
  ] }] });
  assert.ok(s.st().own_sent.length === 1, 'the prompt is the bridge\'s own message, not a lead\'s answer');
});

test('a desk tap and a queue reaction with the engine down post the prompt and start nothing', async () => {
  const tap = setup({ running: false });
  await press(tap.bridge, 'ab:desk:c2:opt:1', { id: '3000001' });
  const react = setup({ running: false });
  await react.bridge.onReaction(fakeReaction({ emoji: '🛑', message: fakeMessage({ id: '3000001', authorId: 'BOT', channelId: 'C1' }) }), { id: 'U1', bot: false });
  for (const s of [tap, react]) assert.deepStrictEqual([s.rows.length, s.starts.length, prompts(s).length, s.sends().length], [1, 0, 1, 1]);
});

test('engine not running: one prompt a minute, each with a fresh nonce', async () => {
  const s = setup({ running: false });
  const first = await down(s, '2000001');
  s.clock.t += 59999;
  await s.bridge.onMessage(msg({ id: '2000002', text: 'queue' }));
  assert.deepStrictEqual([s.rows.length, prompts(s).length], [2, 1]);
  s.clock.t += 2;
  const second = await down(s, '2000003');
  assert.strictEqual(prompts(s).length, 2);
  assert.notStrictEqual(second.start, first.start);
  assert.strictEqual(s.starts.length, 0);
});

// ---- free text is the resident lead's: only a desk command word (engine/lib/desk/match.js) or a reply to a desk card is the desk's.
const FREE = 'can you look at the plan';

// mutations: call engineDown for every message -> a prompt; let free text use up the minute -> no prompt for the command word
test('free text with the engine stopped gets no start prompt', async () => {
  const s = setup({ running: false });
  await s.bridge.onMessage(msg({ id: '2000001', text: FREE }));
  await s.bridge.onMessage(msg({ id: '2000002', text: 'status of the build?' })); // starts with a command word, is not one
  assert.deepStrictEqual([s.rows.length, s.sends(), s.st().desk_start], [2, [], undefined]); // the rows are written all the same
  await s.bridge.onMessage(msg({ id: '2000003', text: 'status' }));
  assert.strictEqual(prompts(s).length, 1);
});

// mutation: ask match() for a result with no error -> no prompt (the bridge knows no spec ids, so each of these is an error)
test('a command word whose arguments match refuses still gets the start prompt', async () => {
  for (const text of ['skip alpha', 'enqueue not/a/spec']) {
    const s = setup({ running: false });
    await s.bridge.onMessage(msg({ id: '2000001', text }));
    assert.strictEqual(prompts(s).length, 1, text);
  }
});

// mutation: decide by the text alone -> no prompt
test('a free-text reply to a desk card gets the start prompt; a reply to any other message does not', async () => {
  const s = setup({ running: false });
  await s.bridge.tick();
  s.feed({ id: 'c1', type: 'question', text: 'alpha: tests red', buttons: [] });
  await s.bridge.tick();
  const [card] = Object.keys(s.st().desk_msgs);
  await s.bridge.onMessage(msg({ id: '2000001', text: FREE, ref: 'm999' }));
  assert.strictEqual(prompts(s).length, 0);
  await s.bridge.onMessage(msg({ id: '2000002', text: FREE, ref: card }));
  assert.strictEqual(prompts(s).length, 1);
});

// mutations: start before the ack -> the ack count is 0; keep the nonce -> the later clicks start again
test('Start answers the click, then starts the engine once; later clicks on the prompt start nothing', async () => {
  const s = setup({ running: false });
  const ids = await down(s);
  const log = []; const answeredAtStart = []; let i;
  const b = rebridge(s, { log, desk: { start: async () => { answeredAtStart.push(i.updates.length); } } });
  i = click(ids.start);
  await b.onInteraction(i);
  assert.deepStrictEqual(answeredAtStart, [1]); // one start, after the ack: real().start() blocks for longer than Discord waits
  assert.deepStrictEqual(i.updates, [{ content: 'starting the engine', allowedMentions: { parse: [] }, components: [] }]);
  assert.deepStrictEqual([i.replies, i.edits, i.deferred], [[], [], 0]);
  assert.ok(log.includes('desk: engine start asked'));
  assert.strictEqual(s.st().desk_start, null);
  for (const id of [ids.start, ids.cancel]) assert.deepStrictEqual((await press(b, id)).replies, EXPIRED);
  assert.strictEqual(answeredAtStart.length, 1);
  assert.deepStrictEqual([s.rows.length, fs.existsSync(path.join(s.dir, 'events'))], [1, false]); // a click is no desk row and no event
});

test('Not now starts nothing, says the message waits, and a later Start on that prompt starts nothing', async () => {
  const s = setup({ running: false });
  const ids = await down(s);
  const i = await press(s.bridge, ids.cancel);
  assert.deepStrictEqual(i.updates, [{ content: 'left stopped; your message is queued for when it starts', allowedMentions: { parse: [] }, components: [] }]);
  assert.strictEqual(s.st().desk_start, null);
  for (const id of [ids.start, ids.cancel]) assert.deepStrictEqual((await press(s.bridge, id)).replies, EXPIRED);
  assert.deepStrictEqual([s.starts.length, s.rows.length, fs.existsSync(path.join(s.dir, 'events'))], [0, 1, false]);
});

test('a stale nonce starts nothing and leaves the latest prompt live', async () => {
  const s = setup({ running: false });
  const old = await down(s, '2000001');
  s.clock.t += 60001;
  const latest = await down(s, '2000002');
  for (const id of [old.start, old.cancel, 'ab:deskstart:0123456789ab:start']) assert.deepStrictEqual((await press(s.bridge, id)).replies, EXPIRED);
  assert.strictEqual(s.starts.length, 0);
  await press(s.bridge, latest.start);
  assert.strictEqual(s.starts.length, 1);
});

test('a prompt is good for 24 h', async () => {
  const day = 24 * 3600 * 1000;
  const late = setup({ running: false });
  const a = await down(late);
  late.clock.t += day;
  assert.deepStrictEqual((await press(late.bridge, a.start)).replies, EXPIRED);
  const intime = setup({ running: false });
  const b = await down(intime);
  intime.clock.t += day - 1;
  await press(intime.bridge, b.start);
  assert.deepStrictEqual([late.starts.length, intime.starts.length], [0, 1]);
});

test('a Start from anyone else or from outside the home channel starts nothing and leaves the prompt live', async () => {
  const s = setup({ running: false });
  const ids = await down(s);
  for (const o of [{ user: 'U9' }, { channelId: 'C7' }, { channelId: 'DM1' }]) {
    const i = await press(s.bridge, ids.start, o);
    assert.deepStrictEqual([i.replies, i.updates, i.deferred], [[{ content: 'Not authorized.', flags: 64 }], [], 0]);
  }
  assert.deepStrictEqual([s.starts.length, fs.existsSync(path.join(s.dir, 'events'))], [0, false]);
  await press(s.bridge, ids.start);
  assert.strictEqual(s.starts.length, 1);
});

// A channel whose send is replaced: the prompt payload goes to `send`, with the real send at hand.
const onSend = (s, send) => {
  const fetch = s.client.channels.fetch;
  s.client.channels.fetch = async (id) => { const ch = await fetch(id); return { ...ch, send: (p) => send(p, ch.send) }; };
};

// mutation: keep the new nonce when its send fails -> the prompt on screen is told it has expired
test('a prompt that fails to post leaves the one on screen live', async () => {
  const s = setup({ running: false });
  const shown = await down(s, '2000001');
  const saved = s.st().desk_start;
  s.clock.t += 60001;
  s.client.failNext('send', { status: 500 });
  await s.bridge.onMessage(msg({ id: '2000002', text: 'queue' }));
  assert.deepStrictEqual(s.st().desk_start, saved); // with its own time: the 24 h do not start over
  const i = await press(s.bridge, shown.start);
  assert.deepStrictEqual([s.starts.length, i.replies], [1, []]);
});

// mutation: restore without looking at the saved nonce -> the old prompt comes back and starts a second time
test('a failed prompt send brings nothing back once the new prompt has been tapped', async () => {
  const s = setup({ running: false });
  const old = await down(s, '2000001');
  s.clock.t += 60001;
  onSend(s, async (p) => { await press(s.bridge, idsOf({ payload: p }).start); throw new Error('socket hang up'); });
  await s.bridge.onMessage(msg({ id: '2000002', text: 'queue' }));
  assert.deepStrictEqual([s.starts.length, s.st().desk_start], [1, null]);
  assert.deepStrictEqual((await press(s.bridge, old.start)).replies, EXPIRED);
  assert.strictEqual(s.starts.length, 1);
});

test('a restarted bridge still takes the prompt', async () => {
  const s = setup({ running: false });
  const ids = await down(s);
  const starts = [];
  await press(rebridge(s, { desk: { start: async () => { starts.push(1); } } }), ids.start);
  assert.strictEqual(starts.length, 1);
});

test('a failed start is told on the prompt in one line', async () => {
  const s = setup({ running: false });
  const ids = await down(s);
  const log = [];
  const b = rebridge(s, { log, desk: { start: async () => { throw new Error('engine start exit 1: engine: start: nothing queued and no unfinished spec\nsecond line'); } } });
  const i = await press(b, ids.start);
  assert.deepStrictEqual(i.edits, [{ content: 'engine start failed: engine start exit 1: engine: start: nothing queued and no unfinished spec second line', allowedMentions: { parse: [] }, components: [] }]);
  assert.ok(log.some((l) => l.startsWith('desk: engine start failed: engine start exit 1')));
  assert.deepStrictEqual((await press(b, ids.start)).replies, EXPIRED);
  assert.strictEqual(s.sends().length, 1); // the prompt alone: no second line in the channel
});

test('a Start whose answer Discord refuses still starts the engine', async () => {
  const s = setup({ running: false });
  const ids = await down(s);
  const i = click(ids.start);
  i.update = async () => { throw new Error('Unknown interaction'); };
  await s.bridge.onInteraction(i);
  assert.deepStrictEqual([s.starts.length, s.sends().length], [1, 1]);
});

// mutation: only edit the reply -> nothing about the failure reaches Discord
test('a failed start whose answer Discord refused is told in the home channel', async () => {
  const s = setup({ running: false });
  const ids = await down(s);
  const b = rebridge(s, { desk: { start: async () => { throw new Error('no session p\nsecond line'); } } });
  const i = click(ids.start);
  i.update = async () => { throw new Error('Unknown interaction'); };
  i.editReply = async () => { throw new Error('InteractionNotReplied'); }; // discord.js: nothing was acknowledged
  await b.onInteraction(i);
  assert.deepStrictEqual(s.sends().slice(1).map((c) => c.payload), [{ content: 'engine start failed: no session p second line', allowedMentions: { parse: [] } }]);
  assert.strictEqual(s.st().own_sent.length, 2, 'the line is the bridge\'s own message, not a lead\'s answer');
});

// mutation: clear the nonce after the ack's await -> the second tap starts again
test('a second Start tap while the first is still being answered starts nothing more', async () => {
  const s = setup({ running: false });
  const ids = await down(s);
  const first = click(ids.start);
  let release;
  const gate = new Promise((r) => { release = r; });
  first.update = async () => { await gate; };
  const one = s.bridge.onInteraction(first);
  const two = click(ids.start);
  const other = s.bridge.onInteraction(two);
  await new Promise((r) => setImmediate(r)); // both are as far as they get while the first answer is in flight
  release();
  await Promise.all([one, other]);
  assert.deepStrictEqual([s.starts.length, two.replies, two.updates], [1, EXPIRED, []]);
});

// mutation: save the nonce only after the send -> the tap is refused as expired
test('a Start tap that lands before the prompt send resolves starts the engine', async () => {
  const s = setup({ running: false });
  let tap;
  onSend(s, async (p, send) => { const m = await send(p); tap = await press(s.bridge, idsOf({ payload: p }).start); return m; });
  await s.bridge.onMessage(msg({ id: '2000001', text: 'status' }));
  assert.deepStrictEqual([s.starts.length, tap.replies], [1, []]);
});

// mutation: drop the no-desk guard -> the saved live nonce is taken and the click gets no 'expired' reply
test('with no desk a click on a prompt whose saved nonce is still live is told it has expired', async () => {
  const s = setup({ running: false });
  const ids = await down(s);
  const off = createBridge({ dir: s.dir, client: s.client, log: () => {}, now: () => s.clock.t, sleep: async () => {}, desk: null });
  const i = await press(off, ids.start);
  assert.deepStrictEqual([i.replies, i.updates, i.edits, s.starts.length, fs.existsSync(path.join(s.dir, 'events'))], [EXPIRED, [], [], 0, false]);
});

test('with no desk a click on a leftover prompt writes no event', async () => {
  const s = setup({ desk: false });
  const i = await press(s.bridge, 'ab:deskstart:0123456789ab:start');
  assert.deepStrictEqual([i.replies, i.deferred, fs.existsSync(path.join(s.dir, 'events'))], [EXPIRED, 0, false]);
});

// ---- pings: no card calls the user; a burst of new questions is pinged by the engine's outbox post instead.
const engineCards = require('../../../engine/lib/desk/cards'); // the real producer of card objects (pure)
// A failed lead's card line as the engine wrote it to a scratch feed: a failed ask opens a wait, questionCards posts it.
const FAILED_LEAD = { id: 'c3', type: 'question', text: 'on-demand lead: on-demand lead for "write the spec" failed: start failed: boom (window claude)\nI recommend: retry (low): a retry starts a fresh lead',
  buttons: [{ label: 'retry', style: 3, custom_id: 'ab:desk:c3:opt:0' }, { label: 'drop', style: 2, custom_id: 'ab:desk:c3:opt:1' }] };
const wait = (o) => ({ spec: 'docs/superpowers/specs/alpha.md', question: 'tests are red', options: 'approve|deny', recommendation: null, step: 'integrate', ...o });
async function posted(s, cards) {
  await s.bridge.tick();
  for (const c of cards) s.feed(c);
  await s.bridge.tick();
  return s.sends().map((c) => c.payload);
}

// mutation: keep the question ping -> the question cards' content starts with <@U1>
test('no card pings the user, a question card included', async () => {
  const cards = [engineCards.question('c1', wait()), engineCards.question('c2', wait({ step: 'core:hold:h1' })), FAILED_LEAD,
    engineCards.reply('c4', 'status for <@U1> @everyone')];
  const sent = await posted(setup(), cards);
  assert.deepStrictEqual(sent.map((p) => p.content), cards.map((c) => c.text));
  assert.deepStrictEqual(sent.map((p) => p.allowedMentions), cards.map(() => ({ parse: [] })));
  assert.strictEqual(sent[2].components[0].components.length, 2); // the buttons stay
});

test('a question card over the card limit stays within one Discord message, the whole text attached, with no ping', async () => {
  const long = { id: 'c1', type: 'question', text: 'q'.repeat(5000), buttons: [] }; // an unshaped card: the last hop spills it
  const s = setup();
  fs.writeFileSync(path.join(s.dir, 'bridge.json'), JSON.stringify({ channel: 'C1', user: '12345678901234567890' }));
  const [p] = await posted(s, [long]);
  assert.ok(!p.content.startsWith('<@') && p.content.length <= 2000 && p.files.length === 1);
  assert.deepStrictEqual(p.allowedMentions, { parse: [] });
});

// ---- question-table taps (S4 b): an inbox row like a card tap, but never a reason to start the engine.
test("the bridge's q tap pattern is the engine's", () => {
  assert.strictEqual(deskLib.QTAP_RE.source, require('../../../engine/lib/desk').QTAP.source);
});

// mutations: drop qTap from deskTap -> an event file and no row; drop { prompt: !qTap } -> the Start prompt is posted
test('a q tap is one inbox row and never asks to start the engine', async () => {
  const s = setup({ running: false });
  const i = await press(s.bridge, 'ab:desk:q3:opt:1', { messageId: 'm5', id: '3200001' });
  assert.deepStrictEqual(s.rows, [{ source: 'button', source_id: '3200001', payload: { custom_id: 'ab:desk:q3:opt:1', message_id: 'm5', author_id: 'U1' } }]);
  assert.deepStrictEqual([i.deferred, s.sends().length, fs.existsSync(path.join(s.dir, 'events'))], [1, 0, false]);
  await press(s.bridge, 'ab:desk:c2:opt:1', { id: '3200002' }); // a card tap still asks
  assert.deepStrictEqual([s.rows.length, prompts(s).length], [2, 1]);
});

test('a q tap from outside the allowlist or the home channel is refused', async () => {
  const s = setup();
  for (const o of [{ user: 'U9' }, { channelId: 'C7' }]) {
    const i = await press(s.bridge, 'ab:desk:q3:opt:1', o);
    assert.deepStrictEqual([i.replies, i.deferred], [[{ content: 'Not authorized.', flags: 64 }], 0]);
  }
  assert.deepStrictEqual([s.rows, fs.existsSync(path.join(s.dir, 'events'))], [[], false]);
});

test('a card with files is posted with the file attached and the file is deleted after', async () => {
  const s = setup();
  const card = engineCards.question('c1', wait({ question: `tests are red\n${'evidence line\n'.repeat(300)}` }));
  assert.ok(card.files && card.files[0].name === 'detail.md');
  await s.bridge.tick();
  const seen = [];
  onSend(s, (p, real) => { for (const f of p.files || []) seen.push({ file: f.attachment, name: f.name, there: fs.existsSync(f.attachment), text: fs.readFileSync(f.attachment, 'utf8') }); return real(p); });
  s.feed(card);
  await s.bridge.tick();
  assert.strictEqual(seen.length, 1);
  assert.strictEqual(seen[0].name, 'detail.md');
  assert.ok(seen[0].there && seen[0].text.includes('evidence line') && seen[0].file.includes(`${path.sep}tmp${path.sep}`));
  assert.ok(!fs.existsSync(seen[0].file)); // deleted once the send settled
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

// The desk adds no pairing: pairing codes are the lead's Discord plugin's.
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

test('real().start passes --project, takes exit 4 as success, and fails on any other exit or a missing session', async (t) => {
  const had = process.env.TC_DESK; delete process.env.TC_DESK; // an ambient 1 would pass without start() setting it
  t.after(() => { if (had !== undefined) process.env.TC_DESK = had; });
  const calls = []; const desks = [];
  const mk = (ctl, pane = { status: 0, stdout: '/repo\n' }) => deskLib.real({ dir: '/s/discord/p', tmuxCtl: '/x/tmux-ctl',
    spawnSync: (cmd, args, o) => { calls.push({ cmd, args, cwd: o.cwd }); if (cmd !== 'tmux') desks.push(o.env.TC_DESK); return cmd === 'tmux' ? pane : ctl; } });
  await mk({ status: 0 }).start();
  await mk({ status: 4, stderr: 'tmux-ctl: engine start: window engine already exists in p-bg\n' }).start();
  await mk({ status: 4 }).start();
  assert.deepStrictEqual(calls[1], { cmd: '/x/tmux-ctl', args: ['engine', 'start', '--session', 'p', '--project', 'p'], cwd: '/repo' });
  assert.strictEqual(calls.filter((c) => c.cmd === '/x/tmux-ctl').length, 3); // no lock of its own: every call asks engine start
  assert.deepStrictEqual(desks, ['1', '1', '1']); // a bridge that starts an engine has the desk on, and says so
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
  // the engine's desk is on for a project only when its bridge.json names a home channel: a scratch one
  fs.mkdirSync(path.join(base, 'discord', 'deskrt'), { recursive: true });
  fs.writeFileSync(path.join(base, 'discord', 'deskrt', 'bridge.json'), JSON.stringify({ channel: '100000000000000001' }));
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

// A scratch tmux server with session `deskrt` on a scratch git checkout, TMUX set as in the bridge's own window.
// serverEnv: extra environment of the server's process. -> {lock, pid(), alive, until, stop()}
function scratchServer(e, serverEnv = {}) {
  const sock = `dbd${process.pid}`;
  const repo = path.join(e.root, 'repo');
  Object.assign(process.env, { TMUX_TMPDIR: e.root, SHELL: '/bin/sh', TC_DESK_LINGER_S: '60', TMUX_DASH_TMUX_ARGS: `-L ${sock} -f /dev/null` });
  const tmux = (env, ...a) => cp.spawnSync('tmux', ['-L', sock, '-f', '/dev/null', ...a], { encoding: 'utf8', env });
  const lock = path.join(e.root, 'engine', 'deskrt.lock');
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const until = async (f) => { for (let i = 0; i < 100; i++) { const v = f(); if (v) return v; await new Promise((r) => setTimeout(r, 100)); } return null; };
  const pid = () => { try { return parseInt(fs.readFileSync(lock, 'utf8'), 10); } catch { return 0; } };
  let seen = 0;
  return {
    alive, until,
    async engine() { seen = await until(pid); return seen; },
    open() {
      assert.strictEqual(cp.spawnSync('git', ['init', '-q', repo]).status, 0);
      assert.strictEqual(tmux({ ...process.env, ...serverEnv }, 'new-session', '-d', '-s', 'deskrt', '-c', repo).status, 0);
      process.env.TMUX = `${tmux(process.env, 'display', '-p', '-t', '=deskrt:', '#{socket_path}').stdout.trim()},${process.pid},0`;
    },
    async stop() {
      seen ||= pid();
      tmux(process.env, 'kill-server');
      if (seen && !(await until(() => !alive(seen)))) process.kill(seen, 'SIGKILL');
    },
  };
}
const needsServer = { skip: !(found('zsh') && found('tmux') && found('git') && sqlite) };
const statusRow = (id, text = 'status') => ({ source: 'user', source_id: id, payload: { text, message_id: id, author_id: '1', reply_card: null } });
// the board op a `status` wrote into the scratch project's outbox, or undefined
const repostOp = (dir) => {
  let names = [];
  try { names = fs.readdirSync(path.join(dir, 'outbox')).filter((n) => n.endsWith('.json')); } catch { /* none yet */ }
  return names.map((n) => JSON.parse(fs.readFileSync(path.join(dir, 'outbox', n), 'utf8'))).find((o) => o.op === 'needs_you' && o.repost);
};

test('real run: start opens one engine on a scratch tmux server, a second start is success (exit 4), and its board reaches the outbox', needsServer, async () => {
  const e = scratchEnv();
  const srv = scratchServer(e);
  try {
    const exits = [];
    const spawnSync = (cmd, args, o) => { const r = cp.spawnSync(cmd, args, o); if (cmd === REAL_CTL) exits.push(r.status); return r; };
    const d = deskLib.real({ dir: e.dir, tmuxCtl: REAL_CTL, spawnSync });
    await assert.rejects(d.start(), { message: 'no session deskrt' });
    srv.open();
    await d.add(statusRow('2000001'));
    await d.start();
    const pid = await srv.engine();
    assert.ok(pid && srv.alive(pid), 'the engine holds its lock');
    await d.start();
    assert.deepStrictEqual(exits, [0, 4]);
    assert.ok(await srv.until(() => repostOp(e.dir)), 'status reposted the board');
    assert.deepStrictEqual(await d.add(statusRow('2000002', 'queue')), { running: true });
  } finally { await srv.stop(); e.restore(); }
});

// mutations: drop TC_DESK=1 from real().start(), or TC_DESK from the engine window's env in bin/tmux-ctl -> the row is
// dropped 'desk off (TC_DESK=0)'
test('real run: with TC_DESK=0 in the tmux server and unset in the bridge, the started engine takes the row', needsServer, async () => {
  const e = scratchEnv();
  const srv = scratchServer(e, { TC_DESK: '0' });
  try {
    delete process.env.TC_DESK; // the bridge: desk on
    srv.open();
    const d = deskLib.real({ dir: e.dir, tmuxCtl: REAL_CTL });
    await d.add(statusRow('2000001'));
    await d.start().catch(() => {}); // an engine that drops the row ends at once; the row and the card below tell
    const board = await srv.until(() => repostOp(e.dir));
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(path.join(e.root, 'engine', 'deskrt.sqlite'));
    const row = { ...db.prepare('SELECT state, reason FROM inbox').get() };
    db.close();
    assert.notStrictEqual(row.state, 'dropped', row.reason);
    assert.ok(board, 'status reposted the board');
  } finally { await srv.stop(); e.restore(); }
});

// ---- the feed file read: only a file that was read and is shorter starts over.
const reply = (id, text) => ({ id, type: 'reply', text, buttons: [] });

// mutation: reset card_offset when the read fails -> the first cards are posted again
test('a failed read of the feed file reposts nothing and keeps the offset', async () => {
  const s = setup();
  await s.bridge.tick();
  s.feed(reply('c1', 'one')); s.feed(reply('c2', 'two'));
  await s.bridge.tick();
  const offset = s.st().card_offset;
  const file = deskLib.feedFile(s.dir);
  for (const breakIt of [() => {}, () => fs.mkdirSync(file)]) { // gone (ENOENT), then a directory in its place (EISDIR)
    fs.renameSync(file, `${file}.away`);
    breakIt();
    await s.bridge.tick();
    assert.strictEqual(s.st().card_offset, offset);
    fs.rmSync(file, { recursive: true, force: true });
    fs.renameSync(`${file}.away`, file);
    await s.bridge.tick();
    await s.bridge.tick();
    assert.deepStrictEqual(s.sends().map((c) => c.payload.content), ['one', 'two']);
  }
  s.feed(reply('c3', 'three'));
  await s.bridge.tick();
  assert.deepStrictEqual(s.sends().map((c) => c.payload.content), ['one', 'two', 'three']);
});

test('a feed file that was read and is shorter is posted from its top', async () => {
  const s = setup();
  await s.bridge.tick();
  s.feed(reply('c1', 'one')); s.feed(reply('c2', 'two'));
  await s.bridge.tick();
  fs.writeFileSync(deskLib.feedFile(s.dir), '');
  s.feed(reply('c3', 'new'));
  await s.bridge.tick();
  await s.bridge.tick();
  assert.deepStrictEqual(s.sends().map((c) => c.payload.content), ['one', 'two', 'new']);
});

// mutation: start at offset 0 when the first size check fails -> the history is posted
test('a first run whose feed file cannot be looked at starts at the end once it can', async () => {
  const s = setup();
  const feedDir = path.join(s.base, 'feed');
  fs.rmdirSync(feedDir);
  fs.writeFileSync(feedDir, ''); // ENOTDIR, not "no feed yet"
  await s.bridge.tick();
  fs.rmSync(feedDir);
  fs.mkdirSync(feedDir);
  s.feed(reply('c1', 'history'));
  await s.bridge.tick();
  s.feed(reply('c2', 'fresh'));
  await s.bridge.tick();
  assert.deepStrictEqual(s.sends().map((c) => c.payload.content), ['fresh']);
});

// ---- lead liveness: a command word is the desk's, so no lead holding the bot is no fault for it; free text is the lead's.
// lead-state.json as board/lead_state.py compute() writes it when no lead holds the bot.
const NO_HOLDER = { at: '2026-11-24T21:00:00Z', state: 'down', since: '2026-11-24T21:00:00Z', tool: null, queued: 0, last_read_text: null, last_read_message_id: null, holder: false, reason: 'bot not held', window: 'claude' };
// One home-channel message, then two liveness evaluations (the first tick enqueues the reaction, the next one runs it).
// -> the reactions the bot added to it
async function reactions(s, { text = 'status', state = NO_HOLDER, armed = false, card = false } = {}) {
  s.clock.t = Date.parse(NO_HOLDER.at);
  fs.writeFileSync(path.join(s.dir, 'lead-state.json'), JSON.stringify(state));
  if (armed) fs.writeFileSync(path.join(s.dir, 'bridge-state.json'), JSON.stringify({ reply_armed: { m77: 'p1-0123456789abcdef' } }));
  if (card) fs.writeFileSync(path.join(s.dir, 'bridge-state.json'), JSON.stringify({ desk_msgs: { m88: 'c1' } }));
  const b = armed || card ? createBridge({ dir: s.dir, client: s.client, log: () => {}, now: () => s.clock.t, sleep: async () => {}, desk: { feedFile: deskLib.feedFile(s.dir), add: async () => ({ running: true }), start: async () => {} } }) : s.bridge;
  const m = fakeMessage({ id: '2000001', authorId: 'U1', content: text, channelId: 'C1', createdTimestamp: s.clock.t });
  if (armed) m.reference = { messageId: 'm77' };
  if (card) m.reference = { messageId: 'm88' };
  s.client.messages.set(m.id, m);
  await b.onMessage(m);
  for (let i = 0; i < 2; i++) { await b.tick(); await b.tick(); s.clock.t += 10000; }
  return m.reacted;
}

const STALE = { ...NO_HOLDER, at: '2026-11-24T20:00:00Z' };

// mutations: drop the desk check in liveTick -> ⚠️ on every message the desk answers; check E.down alone -> ❔ on STALE; ask match() for a result with no
// error -> ⚠️ on 'skip alpha'; decide by the text alone -> ⚠️ on the reply to a card
test('a command word gets no lead-down or cannot-tell mark, whether no lead holds the bot or the state is stale', async () => {
  assert.deepStrictEqual(await reactions(setup()), []);
  assert.deepStrictEqual(await reactions(setup(), { state: STALE }), []);
  assert.deepStrictEqual(await reactions(setup(), { text: 'skip alpha' }), []);
  assert.deepStrictEqual(await reactions(setup(), { text: FREE, card: true }), []); // a reply to a desk card
});

// mutation: keep L.target.desk = true for every message -> no ⚠️
test('free text gets the lead-down mark when the state says down, ❔ when it is stale, with the desk on', async () => {
  assert.deepStrictEqual(await reactions(setup(), { text: FREE }), ['⚠️']);
  assert.deepStrictEqual(await reactions(setup(), { text: FREE, state: STALE }), ['❔']);
  assert.deepStrictEqual(await reactions(setup(), { text: 'status of the build?' }), ['⚠️']);
});

test('with the desk on a lead that holds the bot still shows its state on a desk message', async () => {
  assert.deepStrictEqual(await reactions(setup(), { state: { ...NO_HOLDER, state: 'busy', holder: true, reason: null } }), ['⏳']);
});

// mutations: suppress for every message with the desk on -> the first two fail; suppress with no desk -> the last fails
test('a message the desk does not take, and every message with TC_DESK=0, keeps the lead-down warning', async () => {
  assert.deepStrictEqual(await reactions(setup(), { text: '' }), ['⚠️']); // no text: the desk writes no row
  assert.deepStrictEqual(await reactions(setup(), { armed: true }), ['⚠️']); // a reply to an armed dialog goes to its lead
  assert.deepStrictEqual(await reactions(setup({ desk: false })), ['⚠️']);
});

// ---- no home channel yet: a card waits, it is never dropped or skipped.
// A bridge on s.dir with its own client and log lines.
function rebridge(s, { client = s.client, desk = {}, log = [] } = {}) {
  const fake = { feedFile: deskLib.feedFile(s.dir), add: async () => ({ running: true }), start: async () => {}, ...desk };
  return createBridge({ dir: s.dir, client, log: (l) => log.push(l), now: () => s.clock.t, sleep: async () => {}, desk: fake });
}
const waiting = [reply('c1', 'one'), { id: 'c2', type: 'reply', text: 'filed', buttons: [], react: '💡', react_to: 'm900' }];

// mutations: resolve the channel inside the per-card try -> both cards dropped; log on every tick -> three lines
test('while the home channel resolves to null the cards wait: nothing dropped, offset unchanged, posted on a later tick', async () => {
  const s = setup();
  await s.bridge.tick();
  const offset = s.st().card_offset;
  for (const c of waiting) s.feed(c);
  const log = [];
  const b = rebridge(s, { log });
  const fetch = s.client.channels.fetch;
  s.client.channels.fetch = async () => null; // discord.js while the guild is not cached
  for (let i = 0; i < 3; i++) await b.tick();
  assert.strictEqual(s.st().card_offset, offset);
  assert.deepStrictEqual(log.filter((l) => /desk card/.test(l)), ['desk cards wait: no home channel yet']);
  s.client.channels.fetch = fetch;
  const idea = s.client._makeMessage('C1', { content: 'idea x' });
  idea.id = 'm900'; s.client.messages.set('m900', idea);
  await b.tick();
  assert.deepStrictEqual(s.sends().map((c) => c.payload.content), ['one']);
  assert.deepStrictEqual(s.client.callsOf('react').map((c) => [c.target, c.payload]), [['m900', '💡']]);
  assert.strictEqual(s.st().card_offset, fs.statSync(deskLib.feedFile(s.dir)).size);
});

test('with no channel in bridge.json the cards wait and post once it has one', async () => {
  const s = setup();
  await s.bridge.tick();
  const offset = s.st().card_offset;
  s.feed(reply('c1', 'one'));
  const conf = path.join(s.dir, 'bridge.json');
  fs.writeFileSync(conf, JSON.stringify({ user: 'U1' }));
  await s.bridge.tick();
  assert.strictEqual(s.st().card_offset, offset);
  assert.strictEqual(s.client.callsOf('send').length, 0);
  fs.writeFileSync(conf, JSON.stringify({ channel: 'C1', user: 'U1' }));
  await s.bridge.tick();
  assert.deepStrictEqual(s.sends().map((c) => c.payload.content), ['one']);
});

// The platform call the wait rests on, unpatched: discord.js's own Client, only its network read (rest.get) replaced.
const djs = (() => { try { return require('discord.js'); } catch { return null; } })();
test('real run: a discord.js client that has not cached the guild keeps the cards', { skip: !djs }, async () => {
  const s = setup();
  await s.bridge.tick();
  const offset = s.st().card_offset;
  s.feed(reply('c1', 'one')); s.feed(reply('c2', 'two'));
  const client = new djs.Client({ intents: [djs.GatewayIntentBits.Guilds] }); // never logged in
  const routes = [];
  client.rest.get = async (route) => { routes.push(route); return { id: '1000', type: 0, guild_id: '2000', name: 'home' }; };
  client.rest.post = async () => { throw new Error('no network in tests'); };
  fs.writeFileSync(path.join(s.dir, 'bridge.json'), JSON.stringify({ channel: '1000', user: 'U1' }));
  try {
    assert.strictEqual(await client.channels.fetch('1000'), null);
    await rebridge(s, { client }).tick();
    assert.deepStrictEqual([s.st().card_offset, routes], [offset, ['/channels/1000', '/channels/1000']]);
  } finally { await client.destroy(); }
});

// A never-logged-in discord.js client whose network calls all fail until a test replaces one, and a Start click on it.
function realClick(customId) {
  const client = new djs.Client({ intents: [djs.GatewayIntentBits.Guilds] });
  for (const m of ['get', 'post', 'put', 'patch', 'delete']) client.rest[m] = async () => { throw new Error('no network in tests'); };
  const i = new djs.ButtonInteraction(client, { id: '4000', application_id: '3000', type: 3, token: 'tok', version: 1, channel: { id: 'C1', type: 0 }, channel_id: 'C1',
    user: { id: 'U1', username: 'u', discriminator: '0' }, data: { custom_id: customId, component_type: 2 }, entitlements: [], authorizing_integration_owners: {}, app_permissions: '0', locale: 'en-US',
    message: { id: '5000', channel_id: 'C1', content: PROMPT, flags: 0, author: { id: '6000', username: 'bot', discriminator: '0' } } });
  return { client, i };
}

// The platform calls Start rests on, unpatched: discord.js's own ButtonInteraction, only its network writes replaced.
// editReply() after update() must edit the prompt itself.
test('real run: a discord.js button click is answered by editing the prompt, and a failed start edits it again', { skip: !djs }, async () => {
  const s = setup({ running: false });
  const ids = await down(s);
  const b = rebridge(s, { desk: { start: async () => { throw new Error('no session p'); } } });
  const { client, i } = realClick(ids.start);
  const calls = [];
  client.rest.post = async (route, o) => { calls.push(['post', route, o.body]); return {}; };
  client.rest.patch = async (route, o) => { calls.push(['patch', route, o.body]); return { id: '5000', channel_id: 'C1' }; };
  try {
    await b.onInteraction(i);
    assert.deepStrictEqual(calls.map((c) => [c[0], c[1]]), [['post', '/interactions/4000/tok/callback'], ['patch', '/webhooks/3000/tok/messages/%40original']]);
    assert.deepStrictEqual([calls[0][2].type, calls[0][2].data.content, calls[0][2].data.components], [7, 'starting the engine', []]); // 7: update the message
    assert.deepStrictEqual([calls[1][2].content, calls[1][2].components], ['engine start failed: no session p', []]);
  } finally { await client.destroy(); }
});

test('real run: a discord.js button click Discord refuses leaves a failed start to the home channel', { skip: !djs }, async () => {
  const s = setup({ running: false });
  const ids = await down(s);
  const b = rebridge(s, { desk: { start: async () => { throw new Error('no session p'); } } });
  const { client, i } = realClick(ids.start); // every network write fails
  try {
    await b.onInteraction(i);
    assert.strictEqual(i.replied, false);
    assert.deepStrictEqual(s.sends().slice(1).map((c) => c.payload.content), ['engine start failed: no session p']);
  } finally { await client.destroy(); }
});

// ---- a failed inbox-add is told to the user.
const REFUSED = "couldn't take that; try again";
const failingAdd = async () => { throw new Error('inbox-add exit 2: engine: boom'); };
const refusals = (s) => s.sends().filter((c) => c.payload.content === REFUSED);

// mutation: only log the failure -> no post
test('a message whose inbox-add fails gets one line in the home channel and keeps the lead-down warning', async () => {
  const s = setup();
  s.bridge = rebridge(s, { desk: { add: failingAdd } });
  assert.deepStrictEqual(await reactions(s), ['⚠️']);
  assert.deepStrictEqual(s.sends().map((c) => [c.payload.content, c.payload.allowedMentions]), [[REFUSED, { parse: [] }]]);
  assert.strictEqual(s.st().liveness.target.desk, undefined);
});

test('a tap whose inbox-add fails is deferred and gets the same line', async () => {
  const s = setup();
  const b = rebridge(s, { desk: { add: failingAdd } });
  const i = fakeInteraction({ customId: 'ab:desk:c2:opt:1', user: 'U1', channelId: 'C1', id: '3000001' });
  await b.onInteraction(i);
  assert.strictEqual(i.deferred, 1);
  assert.strictEqual(refusals(s).length, 1);
  assert.strictEqual(s.sends().length, 1);
});

// mutation: clear the desk mark of whatever message is the target -> c2's mark is lost and it gets ⚠️
test('a failed add unmarks its own message only, not a newer one the desk took meanwhile', async () => {
  const s = setup();
  let fail;
  const b = rebridge(s, { desk: { add: (row) => (row.source_id === '2000001' ? new Promise((_, no) => { fail = no; }) : Promise.resolve({ running: true })) } });
  const first = b.onMessage(msg({ id: '2000001', text: 'status' }));
  await b.onMessage(msg({ id: '2000002', text: 'queue' }));
  fail(new Error('boom'));
  await first;
  assert.deepStrictEqual([s.st().liveness.target.id, s.st().liveness.target.desk], ['2000002', true]);
});

// ---- only a person's message is a row: types 0 (default) and 19 (reply). 18 is "thread created", its content the name.
test('a system message writes no row; a default message and a reply do', async () => {
  const s = setup();
  await s.bridge.onMessage({ ...msg({ id: '2000001', text: 'pause' }), type: 18, system: false });
  await s.bridge.onMessage({ ...msg({ id: '2000002', text: 'pause' }), type: 6, system: true });
  await s.bridge.onMessage({ ...msg({ id: '2000003', text: 'pause' }), system: true });
  assert.deepStrictEqual([s.rows, s.sends()], [[], []]);
  await s.bridge.onMessage({ ...msg({ id: '2000004', text: 'status' }), type: 0, system: false });
  await s.bridge.onMessage({ ...msg({ id: '2000005', text: 'queue' }), type: 19, system: false });
  assert.deepStrictEqual(s.rows.map((r) => r.source_id), ['2000004', '2000005']);
});

// ---- a desk tap counts from the home channel only.
test('a desk tap from a DM or another channel writes no row and is refused like any other', async () => {
  const s = setup();
  for (const [id, channelId] of [['3000001', 'DM1'], ['3000002', 'C7']]) {
    const i = fakeInteraction({ customId: 'ab:desk:c2:opt:1', user: 'U1', channelId, id });
    await s.bridge.onInteraction(i);
    assert.deepStrictEqual([i.replies, i.deferred], [[{ content: 'Not authorized.', flags: 64 }], 0]);
  }
  assert.deepStrictEqual([s.rows, fs.existsSync(path.join(s.dir, 'events'))], [[], false]);
});

// ---- final review I3: with the desk on, the queue reactions are desk rows, each with its Confirm card from the engine
const homeReaction = async (s, emoji, { user = 'U1', message = fakeMessage({ id: '3000001', authorId: 'BOT', channelId: 'C1' }) } = {}) => {
  await s.bridge.onReaction(fakeReaction({ emoji, message }), { id: user, bot: false });
  return message;
};
const eventFiles = (s) => { try { return fs.readdirSync(path.join(s.dir, 'events')).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(s.dir, 'events', f), 'utf8'))); } catch { return []; } };

test('with the desk on, 🛑 ▶️ ⏭️ are one desk row each, never a lead line', async () => {
  const s = setup();
  const message = fakeMessage({ id: '3000001', authorId: 'BOT', channelId: 'C1' });
  for (const emoji of ['🛑', '▶️', '⏭️']) { s.clock.t += 1; await homeReaction(s, emoji, { message }); }
  await homeReaction(s, '🛑', { user: 'U9' }); // not allowlisted
  assert.deepStrictEqual(s.rows.map((r) => [r.source, r.payload]), ['pause', 'resume', 'skip'].map((text) => ['user', { text, reaction: true, message_id: '3000001', author_id: 'U1' }]));
  assert.ok(s.rows.every((r) => /^[0-9]{5,25}$/.test(r.source_id)));
  assert.strictEqual(new Set(s.rows.map((r) => r.source_id)).size, 3);
  assert.deepStrictEqual(eventFiles(s), []);
  assert.deepStrictEqual(message.reacted, ['👀']);
});

// mutation: pass deskAdd a bare function instead of { failed } -> 👀 on a request that was not taken
test('🛑 with a failing add gets no 👀 and one refusal line', async () => {
  const s = setup();
  s.bridge = rebridge(s, { desk: { add: failingAdd } });
  const message = await homeReaction(s, '🛑');
  assert.deepStrictEqual(message.reacted, []);
  assert.deepStrictEqual(s.sends().map((c) => c.payload.content), [REFUSED]);
});

test('✅ stays an event for the board, and with no desk so does 🛑', async () => {
  const on = setup();
  await homeReaction(on, '✅');
  const off = setup({ desk: false });
  await homeReaction(off, '🛑');
  assert.deepStrictEqual([on.rows, off.rows], [[], []]);
  assert.deepStrictEqual([eventFiles(on).map((e) => e.emoji), eventFiles(off).map((e) => e.emoji)], [['✅'], ['🛑']]);
});

const EDITED = 'alpha: tests red\nanswered approve at 15:53Z; resumes when beta is done';
const question = () => ({ id: 'c2', type: 'question', text: 'alpha: tests red', buttons: [{ label: 'approve', style: 3, custom_id: 'ab:desk:c2:opt:0' }] });
const editOf = () => ({ id: 'c2', type: 'question', edit: true, text: EDITED, buttons: [] });

test('an edit card edits the message that showed the card: text replaced, buttons gone, nothing sent', async () => {
  const s = setup();
  await s.bridge.tick();
  s.feed(question());
  await s.bridge.tick();
  const shown = Object.entries(s.st().desk_msgs).find(([, c]) => c === 'c2')[0];
  s.feed(editOf());
  await s.bridge.tick();
  assert.strictEqual(s.sends().length, 1); // the first post only
  const edits = s.client.callsOf('edit');
  assert.deepStrictEqual(edits.map((c) => c.target), [shown]);
  assert.strictEqual(edits[0].payload.content, EDITED); // an edit pings nobody either
  assert.deepStrictEqual(edits[0].payload.components, []);
  assert.deepStrictEqual(edits[0].payload.allowedMentions, { parse: [] });
});

test('an edit for a card with no known message is posted once', async () => {
  const s = setup();
  await s.bridge.tick();
  s.feed(editOf());
  await s.bridge.tick();
  await s.bridge.tick();
  assert.deepStrictEqual(s.sends().map((c) => c.payload.content), [EDITED]); // a new post renders as any card does
  assert.strictEqual(s.client.callsOf('edit').length, 0);
});

test('a retryable edit failure is tried again and applied once; a restart does not apply it twice', async () => {
  const s = setup();
  await s.bridge.tick();
  s.feed(question());
  await s.bridge.tick();
  const shown = Object.entries(s.st().desk_msgs).find(([, c]) => c === 'c2')[0];
  s.client.failNext('edit', { status: 500 });
  s.feed(editOf());
  await s.bridge.tick();
  await s.bridge.tick();
  assert.strictEqual(s.client.messages.get(shown).content, EDITED);
  assert.strictEqual(s.sends().length, 1);
  const done = s.client.callsOf('edit').length;
  const again = createBridge({ dir: s.dir, client: s.client, log: () => {}, now: () => s.clock.t, sleep: async () => {}, desk: { feedFile: deskLib.feedFile(s.dir), add: async () => ({ running: true }), start: async () => {} } });
  await again.tick();
  assert.strictEqual(s.client.callsOf('edit').length, done);
});

test('an edit that keeps failing retryably leaves the offset and sends nothing; a later tick applies it once', async () => {
  const s = setup();
  await s.bridge.tick();
  s.feed(question());
  await s.bridge.tick();
  const shown = Object.entries(s.st().desk_msgs).find(([, c]) => c === 'c2')[0];
  const before = s.st().card_offset;
  // withRetry only gives up when the bridge is closing: close it on the first back-off, as a shutdown mid-retry does
  let first;
  first = createBridge({ dir: s.dir, client: s.client, log: () => {}, now: () => s.clock.t, sleep: async () => { first.close(); }, desk: { feedFile: deskLib.feedFile(s.dir), add: async () => ({ running: true }), start: async () => {} } });
  s.client.failNext('edit', { status: 500 }, 2); // the second failure, after the close, is the one that gives up
  s.feed(editOf());
  await first.tick();
  assert.strictEqual(s.st().card_offset, before); // the offset stays before the line
  assert.strictEqual(s.sends().length, 1); // nothing posted in its place
  assert.notStrictEqual(s.client.messages.get(shown).content, EDITED);
  await s.bridge.tick(); // a later tick (a restarted bridge)
  assert.strictEqual(s.client.messages.get(shown).content, EDITED);
  assert.ok(s.st().card_offset > before);
  assert.strictEqual(s.client.callsOf('edit').length, 3); // two failed, one applied
  await s.bridge.tick();
  assert.strictEqual(s.client.callsOf('edit').length, 3); // nothing more
  assert.strictEqual(s.sends().length, 1);
});

// ---- the pinned "Needs you" text (S4 b): {{c<n>}} becomes a jump link to that card's newest message.
test('needsYouText links a known card to its newest message', () => {
  const r = deskLib.needsYouText('1. a {{c5}}\n2. b {{c6}}', { 11: 'c5', 12: 'c6', 13: 'c5' }, 'G1', 'C1');
  assert.deepStrictEqual(r, { content: '1. a <https://discord.com/channels/G1/C1/13>\n2. b <https://discord.com/channels/G1/C1/12>', unresolved: false });
});

test('needsYouText drops the token of an unknown card and says so', () => {
  assert.deepStrictEqual(deskLib.needsYouText('a {{c5}} b {{c6}}', { 12: 'c6' }, 'G1', 'C1'), { content: 'a b <https://discord.com/channels/G1/C1/12>', unresolved: true });
});

test('needsYouText without a guild or a channel links nothing', () => {
  assert.deepStrictEqual(deskLib.needsYouText('a {{c5}}', { 11: 'c5' }, undefined, 'C1'), { content: 'a', unresolved: true });
  assert.deepStrictEqual(deskLib.needsYouText('a {{c5}}', { 11: 'c5' }, 'G1', undefined), { content: 'a', unresolved: true });
});
