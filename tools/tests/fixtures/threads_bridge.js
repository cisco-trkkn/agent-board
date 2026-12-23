'use strict';
// The real bridge code on the fake Discord client, as one long-running process for test_threads_e2e.zsh.
//   node threads_bridge.js <project>      (TC_STATE names the state dir; E2E_REPO the checkout under test)
// It reads one command file at a time from $TC_STATE/bridge-cmd/ and appends every send and edit to
// $TC_STATE/calls.jsonl as {method, chan: 'home'|<thread key>|<channel id>, text, buttons}. It also runs the board's
// feed pass (discord_feed.tick) each second, which is what turns engine lines into outbox posts.
// Commands: {do:'msg', chan, text, id?, files?: [name]}, {do:'tap', chan, label}, {do:'delete', key},
// {do:'archive', key}, {do:'restart', missed: [{text}]}, {do:'engine-down'} is not one: the engine is a real process.
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');

const R = process.env.E2E_REPO;
const project = process.argv[2];
const base = process.env.TC_STATE;
const dir = path.join(base, 'discord', project);
const cmds = path.join(base, 'bridge-cmd');
const out = path.join(base, 'calls.jsonl');
const { createBridge } = require(path.join(R, 'tools/discord-bridge/bridge'));
const deskLib = require(path.join(R, 'tools/discord-bridge/lib/desk'));
const { FakeClient, fakeMessage, fakeInteraction } = require(path.join(R, 'tools/discord-bridge/test/fake-client'));

fs.mkdirSync(path.join(dir, 'outbox'), { recursive: true });
fs.mkdirSync(cmds, { recursive: true });
fs.writeFileSync(path.join(dir, 'bridge.json'), JSON.stringify({ channel: '100000000000000001', user: '200000000000000001' }));
fs.writeFileSync(path.join(dir, 'access.json'), JSON.stringify({ allowFrom: ['200000000000000001'] }));
// no .env: with a token on disk and no process holding it, watchdog rule 9 restarts the lead
const HOME_CHAN = '100000000000000001';
const USER = '200000000000000001';
const EPOCH = 1420070400000n;
let last = 0n;
const snowflake = () => { let id = (BigInt(Date.now()) - EPOCH) << 22n; if (id <= last) id = last + 1n; last = id; return String(id); };

const client = new FakeClient({ guildId: '300000000000000001' });
client._newId = () => snowflake();
const real = deskLib.real({ dir, tmuxCtl: path.join(R, 'bin/tmux-ctl') });
const log = (l) => fs.appendFileSync(path.join(base, 'bridge.log'), `${l}\n`);
let bridge;
function startBridge() {
  client.removeAllListeners();
  bridge = createBridge({ dir, client, log, desk: real, download: async (url) => Buffer.from(`bytes of ${url}`) });
  bridge.attach();
}

const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const threadId = (key) => readJson(path.join(dir, 'bridge-state.json'))?.threads?.[key];
const chanOf = (chan) => (chan === 'home' ? HOME_CHAN : threadId(chan));
const nameOf = (id) => (id === HOME_CHAN ? 'home' : Object.entries(readJson(path.join(dir, 'bridge-state.json'))?.threads || {}).find(([, t]) => t === id)?.[0] || id);
const buttonsOf = (p) => (p?.components || []).flatMap((r) => r.components || []).map((c) => c.label);

let seen = 0;
function flushCalls() {
  for (; seen < client.calls.length; seen++) {
    const c = client.calls[seen];
    if (c.method !== 'send' && c.method !== 'edit' && c.method !== 'reply') continue;
    const chan = c.method === 'send' ? c.target : client.messages.get(c.target)?.channelId;
    fs.appendFileSync(out, `${JSON.stringify({ method: c.method, chan: nameOf(chan), text: c.payload?.content ?? '', buttons: buttonsOf(c.payload) })}\n`);
  }
}

const userMessage = (chanId, c) => fakeMessage({
  id: c.id || snowflake(), authorId: USER, content: c.text || '', channelId: chanId,
  parentId: chanId === HOME_CHAN ? null : HOME_CHAN, createdTimestamp: Date.now(),
  attachments: c.files?.map((name) => ({ name, size: 10, url: `https://cdn.invalid/${name}` })),
});

async function run(c) {
  if (c.do === 'msg') {
    const m = userMessage(chanOf(c.chan), c);
    await client.channels.fetch(m.channel.id);
    client.emit('messageCreate', m);
  } else if (c.do === 'tap') {
    const chanId = chanOf(c.chan);
    const msg = [...client.messages.values()].reverse().find((m) => m.channelId === chanId && !m.deleted && buttonsOf(m.payload).includes(c.label));
    if (!msg) throw new Error(`no button ${c.label} in ${c.chan}`);
    const button = msg.payload.components.flatMap((r) => r.components).find((b) => b.label === c.label);
    client.emit('interactionCreate', fakeInteraction({ customId: button.custom_id, user: USER, messageId: msg.id, channelId: chanId,
      component: { style: button.style, label: button.label }, components: msg.payload.components, id: snowflake() }));
  } else if (c.do === 'delete') {
    client.deleteThread(threadId(c.key));
  } else if (c.do === 'archive') {
    client.chans.get(threadId(c.key)).archived = true;
  } else if (c.do === 'restart') {
    // the bridge is gone while the user writes: the thread's history holds the message, no event arrives
    bridge.close();
    await bridge.tick().catch(() => {});
    for (const m of c.missed) {
      const chan = client.chans.get(chanOf(m.chan));
      (chan.history ||= []).push(userMessage(chan.id, m));
    }
    startBridge();
    client.emit('ready');
  }
}

let busy = false;
let feedAt = 0;
async function loop() {
  if (busy) return;
  busy = true;
  try {
    for (const f of fs.readdirSync(cmds).filter((n) => n.endsWith('.json')).sort()) {
      const c = readJson(path.join(cmds, f));
      try { await run(c); fs.renameSync(path.join(cmds, f), path.join(cmds, `${f}.done`)); }
      catch (e) { log(`cmd ${JSON.stringify(c)}: ${e.message}`); fs.renameSync(path.join(cmds, f), path.join(cmds, `${f}.failed`)); }
    }
    if (Date.now() - feedAt > 1000) {
      feedAt = Date.now();
      const r = cp.spawnSync('python3', ['-c', 'import sys,time; sys.path.insert(0, sys.argv[1]); import discord_feed; discord_feed.tick(sys.argv[2], {}, sys.argv[3], time.time())',
        path.join(R, 'board'), project, process.env.E2E_GIT], { encoding: 'utf8' });
      if (r.status !== 0) log(`feed: ${r.stderr}`);
    }
    await bridge.tick();
    flushCalls();
  } catch (e) { log(`loop: ${e.stack}`); } finally { busy = false; }
}

startBridge();
setInterval(loop, 200);
fs.writeFileSync(path.join(base, 'bridge.up'), '');
