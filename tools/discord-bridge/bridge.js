'use strict';
// Agent Board discord bridge: consumes <dir>/outbox, keeps the pinned board (reposted on `status`; ops mode: the status
// card) and threads, writes <dir>/bridge-state.json, turns ab: component clicks into <dir>/events/*.json.
// The bot needs Manage Messages and Pin Messages.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const threadStore = require('../../engine/lib/threads/store'); // dirOf: where a thread's files/ is
const outbox = require('./lib/outbox');
const stateLib = require('./lib/state');
const commands = require('./lib/commands');
const watch = require('./lib/watch');
const liveness = require('./lib/liveness');
const deskLib = require('./lib/desk');
const idea = require('./lib/idea');
const shape = require('../../engine/lib/discord/shape');
const sentLog = require('../../engine/lib/discord/sent_log');
const deskMatch = require('../../engine/lib/desk/match'); // the engine's own command words: the bridge keeps no list

const CARD_MIN_MS = 30000;
const BACKOFF_START = 1000;
const BACKOFF_CAP = 60000;
const TICK_MS = 2000;
const BODY_MAX = 80;
const UNKNOWN_MESSAGE = 10008;
const UNKNOWN_CHANNEL = 10003;
const ARCHIVED = 50083;
const ROW_LOG_MS = 10 * 60 * 1000; // a row that waits is logged again this often
const DELETED_KEEP = 200;
const IDEA_START = 'ab:ideastart'; // the Start button under "The engine is stopped" in an idea thread: no nonce, no expiry
const ATT_MAX = 10; // files of one thread message (the engine's own limit)
const ATT_BYTES = 25 * 1024 * 1024;
const TOO_BIG = 'larger than 25 MB';
const THREAD_TEXT_MAX = 4000; // inbox-add counts UTF-16 units, as String.length does
const CUT_NOTE = '\n[message cut: it was longer than 4000 characters]';
const CATCH_PAGE = 50;
const OFFLINE_NOTE = 'Messages from the time I was offline may be missing.';
const ENGINE_STOPPED = 'The engine is stopped: your message is waiting.';
const DAY_MS = 24 * 3600 * 1000;
const PIN_NOTICE_TYPE = 6; // discord.js MessageType.ChannelPinnedMessage
const PIN_NOTICE_WAIT_MS = 1000;
const PIN_FAILED_LINE = "couldn't pin the board; the old one stays";
const HELD = Symbol('held');
const PROMPT_MAX = 1500;
const PROMPTS_KEEP = 200;
const APPROVALS_KEEP = 500;
const FILES_PAGE = 10;
const SELECT_MAX = 25;
const REPLY_MAX = 2000;
const REPLY_TEXT_MAX = 1000;
const DIALOGS_KEEP = 200;
// The dialog custom-id grammar: ab:dlg:<key>:<n>, :<n>:confirm|cancel, :t<n>, :submit, :reply.
const DLG_RE = /^ab:dlg:(p[0-9]+-[0-9a-f]{16}):(?:t([0-9]{1,2})|([0-9]{1,2})(?::(confirm|cancel))?|(submit|reply))$/;
const LIVE_MS = 10000;
const START_TTL_MS = 24 * 3600 * 1000; // how long a Start / Not now prompt for a stopped engine is good
const OWN_KEEP = 200;
const BOT_AFTER_KEEP = 50;
const REACT_EMOJI = new Set(['✅', '❌', '🛑', '▶', '⏭']);
const DESK_REACT = { '🛑': 'pause', '▶': 'resume', '⏭': 'skip' }; // with the desk on these go to the engine, not to a lead
// Scout source requests (the agent-board project bot): `source: <url> [name]` typed outside the home channel becomes a
// source event; the board decides whether that channel is #scout and answers. <dir>/scout-prompts.json is the board's list
// of pending source prompts ({message id: channel id}): a ✅ on one of them is forwarded from any channel.
const SOURCE_RE = /^source:\s+\S/;
const SOURCE_TEXT_MAX = 600;
const SCOUT_PROMPTS = 'scout-prompts.json';
// Desk commands that only read: typing one is not "writing", or the board's repost would empty the list it shows.
const READ_ONLY = new Set(['status', 'queue', 'why', 'events']);

// An attachment's name is display text only: the file on disk gets this one (letters, digits, . _ -, no leading dot).
const safeName = (name) => String(name ?? '').split(/[\\/]/).pop().replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '').slice(-80) || 'file';
const shownName = (name) => String(name ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 100) || 'file';
// A text that fits the engine's 4000, cut on a whole character, with the cut said at its end.
function fitText(text) {
  if (text.length <= THREAD_TEXT_MAX) return text;
  let cut = text.slice(0, THREAD_TEXT_MAX - CUT_NOTE.length);
  if (/[\uD800-\uDBFF]$/.test(cut)) cut = cut.slice(0, -1);
  return cut + CUT_NOTE;
}
// One download, 30 s for the connection and the body together, the body counted as it arrives and cut at maxBytes whatever the
// headers say. Only https on Discord's own hosts, also after a redirect (followed by hand, 5 hops at most).
const ATT_HOSTS = ['cdn.discordapp.com', 'media.discordapp.net'];
const ATT_TIMEOUT_MS = 30000;
async function fetchBytes(url, { timeoutMs = ATT_TIMEOUT_MS, maxBytes = ATT_BYTES, hosts = ATT_HOSTS, protocols = ['https:'] } = {}) {
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    let target = url;
    for (let hop = 0; ; hop++) {
      const u = new URL(target);
      if (!protocols.includes(u.protocol) || !hosts.includes(u.hostname)) throw new Error('host not allowed');
      const r = await fetch(u, { redirect: 'manual', signal });
      if (r.status >= 300 && r.status < 400 && r.headers.get('location')) {
        await r.body?.cancel().catch(() => {});
        if (hop >= 5) throw new Error('too many redirects');
        target = new URL(r.headers.get('location'), u).href;
        continue;
      }
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      if (Number(r.headers.get('content-length')) > maxBytes) { await r.body?.cancel().catch(() => {}); throw new Error(TOO_BIG); }
      const chunks = []; let n = 0;
      const reader = r.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        n += value.length;
        if (n > maxBytes) { await reader.cancel().catch(() => {}); throw new Error(TOO_BIG); }
        chunks.push(value);
      }
      return Buffer.concat(chunks);
    }
  } catch (e) {
    if (signal.aborted || ['TimeoutError', 'AbortError'].includes(e?.name)) throw new Error('timed out');
    throw e;
  }
}

const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };

// Something someone wrote: only Default (0) and Reply (19). Pin notices, thread-created notices and the like are not.
const isPlain = (msg) => !msg.system && (msg.type === undefined || msg.type === 0 || msg.type === 19);

function readToken(dir) {
  let txt;
  try { txt = fs.readFileSync(path.join(dir, '.env'), 'utf8'); } catch { return null; }
  const m = txt.match(/^DISCORD_BOT_TOKEN=(.*)$/m);
  return m ? m[1].trim().replace(/^["']|["']$/g, '') : null;
}

const statusOf = (e) => (typeof e?.status === 'number' ? e.status : undefined);
const NET_CODES = new Set(['ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'EPIPE', 'ECONNABORTED', 'ENETUNREACH', 'EHOSTUNREACH']);
// Retry only 5xx, 429 and network failures; everything else (4xx, bad file path, bad config, bugs) is permanent.
function isRetryable(e) {
  const s = statusOf(e);
  if (s !== undefined) return s >= 500 || s === 429;
  if (['AbortError', 'TimeoutError'].includes(e?.name) || ['AbortError', 'TimeoutError'].includes(e?.cause?.name)) return true;
  const c = e?.code ?? e?.cause?.code;
  if (typeof c === 'string' && (NET_CODES.has(c) || c.startsWith('UND_ERR'))) return true;
  return /socket hang up|fetch failed|network|timed? ?out/i.test(String(e?.message));
}

// desk: null (TC_DESK=0, ops mode, tests that do not inject one) or {add(row), start(), feedFile} (lib/desk.js real()).
function createBridge({ dir, client, ops = false, log = () => {}, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), heartbeat = watch.heartbeatFile(), desk = null, download = fetchBytes }) {
  const token = readToken(dir);
  const isHost = path.basename(dir) === commands.SOURCE_PROJECT; // this bridge runs /new-project
  let st = stateLib.read(dir);
  let pendingCard = null; // {text} held back by the 30 s throttle
  let lastCardAt = -Infinity;
  let busy = false;
  let closed = false;
  let lastLiveAt = -Infinity;
  let lastEnq = 0;
  let unreactWarned = false;
  st.liveness ||= { target: null, shown: null, added: null, bot_after: [] };
  st.own_sent ||= [];
  st.source_prompts ||= {}; // 'scout-src:<message id>' -> {id, channel}: the /source replies, so an edit op reaches them in any channel
  st.home_last_id ||= null; // the newest home-channel message id seen (any author): a reconnect catches up after it
  st.missed_sent ||= []; // ids already written as a `missed` event (the newest 200)
  st.desk_msgs ||= {}; // Discord message id -> desk card id (the newest 200): a reply to a card names it to the engine
  st.desk_chans ||= {}; // message id of a card posted outside home -> its idea thread's id (the ids of desk_msgs only)
  st.idea_todo ||= {}; // idea key -> the new thread's messages not yet sent
  st.idea_rows ||= []; // thread_opened / thread_deleted rows inbox-add has not taken yet
  st.deleted_threads ||= {}; // idea key -> the id of its thread deleted in Discord (the newest 200): the key never gets another thread
  st.idea_msgs ||= []; // thread messages of the user not yet stored as a row: {key, id, uid, text, ts, card, atts, row?}
  st.idea_last ||= {}; // idea key -> the newest message id seen in its thread (live or caught up)
  st.idea_gap ||= {}; // idea key -> the id after which a catch-up fetches (the last id seen before the reconnect)
  st.idea_done ||= []; // ids of thread messages stored or refused (the newest 200): a second copy is dropped
  st.idea_down ||= {}; // idea key -> true while its "engine is stopped" line stands
  st.post_channels ||= {}; // post key -> thread id, for a post sent into an idea thread (its edits go there)

  // Every log line: token replaced by ***, bodies cut to 80 chars.
  const say = (msg) => {
    let line = String(msg);
    if (token) line = line.split(token).join('***');
    log(line);
  };
  const snip = (t) => {
    let s = String(t ?? '');
    if (token) s = s.split(token).join('***');
    s = s.replace(/\s+/g, ' ');
    return s.length > BODY_MAX ? `${s.slice(0, BODY_MAX)}…` : s;
  };

  const cfg = () => readJson(path.join(dir, 'bridge.json'), {});
  const save = () => stateLib.write(dir, st, now());
  // The channel a bridge.json key names: `channel` in project mode, `command_center` / `approvals` in ops mode.
  const chan = async (field) => {
    const channel = cfg()[field];
    if (!channel) throw new Error(`bridge.json has no ${field}`);
    const ch = await client.channels.fetch(channel);
    if (ch?.guildId && st.guild_id !== ch.guildId) { st.guild_id = ch.guildId; save(); }
    return ch;
  };
  const home = () => chan(ops ? 'command_center' : 'channel');
  const CARD_ROW = [{ type: 1, components: [
    { type: 2, style: 4, label: 'Pause all', custom_id: 'ab:ops:pause-all' },
    { type: 2, style: 3, label: 'Resume all', custom_id: 'ab:ops:resume-all' },
    { type: 2, style: 2, label: 'Inbox', custom_id: 'ab:ops:inbox' },
  ] }];
  const cardPayload = (text) => ({ content: text, allowedMentions: { parse: [] }, ...(ops ? { components: CARD_ROW } : {}) });

  let pinWarned = false; // one `pin failed` line per process, create and retry paths alike
  const pinFailed = (e) => {
    if (!pinWarned) { pinWarned = true; say(`pin failed: grant Pin Messages (${snip(e?.message)})`); }
  };

  // The bridge and the lead's plugin post as the same bot user, so the bridge records the id of each message it sends in
  // st.own_sent (last 200): a bot message in the home channel that is not in the list is the lead's. Every home-channel
  // send goes through sendOwn (a test pins that this is the only channel send in this file).
  const noteOwn = (msg) => {
    if (msg?.id !== undefined) { st.own_sent.push(String(msg.id)); if (st.own_sent.length > OWN_KEEP) st.own_sent.splice(0, st.own_sent.length - OWN_KEEP); save(); }
    return msg;
  };
  // The sent-text log: one row per message, after it went out (logSent never throws). via: board (outbox ops), engine
  // (desk cards), bridge (interaction answers, ireplies and the bridge's own notices).
  // The mention prefix and the thread link are added by the bridge: the shape check reads the text without them.
  const unwrapped = (t) => String(t ?? '').replace(/^<@[^>]+> /, '').replace(/\nhttps:\/\/discord\.com\/channels\/[^/\s]+\/[^/\s]+(?=\n| \(thread |$)/, '');
  const logged = (via, p) => sentLog.logSent({ via, writer: ops ? '_ops' : path.basename(dir), text: p.content ?? '', passed: shape.check(unwrapped(p.content), { caps: 'post', files: p.files }).ok, now: now() });
  const sendOwn = async (ch, payload, via = 'board') => { const msg = noteOwn(await ch.send(payload)); logged(via, payload); return msg; };

  async function createCard(text) {
    const ch = await home();
    const msg = await sendOwn(ch, cardPayload(text));
    st.card_message_id = msg.id; save();
    lastCardAt = now();
    try { await msg.pin(); st.card_pinned = true; } catch (e) { st.card_pinned = false; pinFailed(e); }
    save();
  }

  async function doCard(text) {
    if (!st.card_message_id) return createCard(text);
    const ch = await home();
    try {
      const msg = await ch.messages.fetch(st.card_message_id);
      await msg.edit(cardPayload(text));
      lastCardAt = now();
      if (st.card_pinned === false) { // a missing key is a legacy, already pinned card
        try { await msg.pin(); st.card_pinned = true; save(); } catch (e) { pinFailed(e); }
      }
    } catch (e) {
      if (e?.code !== UNKNOWN_MESSAGE) throw e;
      st.card_message_id = null;
      await createCard(text);
    }
  }

  // Delete the held card files (superseded ops) once an edit has been accepted.
  function release() {
    for (const n of pendingCard?.names || []) outbox.remove(dir, n);
    pendingCard = null;
  }

  async function opCard(op, name) {
    if (st.card_message_id && now() - lastCardAt < CARD_MIN_MS) {
      pendingCard = { text: op.text, names: [...(pendingCard?.names || []), name] };
      return HELD; // files stay in the outbox until the coalesced edit is accepted
    }
    await doCard(op.text);
    release(); // this op and any held, superseded card ops were accepted
  }

  async function flushCard() {
    if (pendingCard && now() - lastCardAt >= CARD_MIN_MS) {
      await doCard(pendingCard.text);
      release();
    }
  }

  async function opThread(op) {
    if (st.threads[op.key]) return;
    const ch = await home();
    const t = await ch.threads.create({ name: String(op.title).slice(0, 100), type: 11, autoArchiveDuration: 1440 });
    st.threads[op.key] = t.id; save();
  }

  // ---- Idea threads (spec S3 b threads §3, §4). st.threads[key] is the record; idea-threads.json is rewritten from it.
  const isIdea = (key) => String(key ?? '').startsWith('idea:'); // any such key: an idea post never goes to the home channel
  function saveIdeas() { save(); if (!ops) idea.write(dir, st.threads); }

  // Engine rows wait in st.idea_rows until inbox-add takes them: a threadDelete event has no outbox file to retry.
  // Delivery semantics: at least once, in order; the engine drops a repeat by its source id.
  let flushing = Promise.resolve();
  const rowWait = new Map(); // source_id -> {since, said}: a row that failed and waits
  // A row that fails for another reason than inbox-add refusing it stays queued and holds back only later rows of its own
  // thread key (opened comes before deleted); rows of other keys go on. It is logged the first time and every ROW_LOG_MS.
  function flushRows() {
    flushing = flushing.then(async () => {
      if (!desk || closed || !st.idea_rows.length) return;
      const held = new Set(); const done = new Set();
      for (const r of [...st.idea_rows]) {
        if (closed) break;
        const key = r.payload?.thread_key;
        if (held.has(key)) continue;
        try { await desk.add(r); } catch (e) {
          if (!e?.refused) {
            held.add(key);
            const w = rowWait.get(r.source_id) || { since: now(), said: -Infinity };
            rowWait.set(r.source_id, w);
            if (now() - w.said >= ROW_LOG_MS) { w.said = now(); say(`${r.kind} for ${key} waits (${Math.round((now() - w.since) / 60000)} min): ${snip(e?.message)}`); }
            continue;
          }
          say(`${r.kind} for ${key} refused: ${snip(e?.message)}`);
        }
        rowWait.delete(r.source_id);
        done.add(r);
      }
      if (done.size) { st.idea_rows = st.idea_rows.filter((r) => !done.has(r)); save(); }
    }).catch((e) => say(`idea rows: ${snip(e?.message)}`));
    return flushing;
  }
  function queueRow(what, key, id) {
    st.idea_rows.push({ source: 'bridge', kind: `thread_${what}`, source_id: `${what}:${id}`, payload: { thread_key: key, thread_id: id } });
  }

  // The thread is gone in Discord: forget it and tell the engine, once.
  async function ideaGone(key) {
    const id = st.threads[key];
    if (!id) return;
    delete st.threads[key];
    delete st.idea_todo[key];
    st.deleted_threads[key] = id; trim(st.deleted_threads, DELETED_KEEP);
    queueRow('deleted', key, id);
    saveIdeas();
    say(`idea thread ${key} deleted`);
    await flushRows();
  }

  // ---- Messages of idea threads (spec S3 b threads §2, "Failure cases"). Every message of an allowlisted user is queued in
  // st.idea_msgs first (state file), then saved as a row by flushMsgs: at least once, in order within a thread, a stuck one
  // holding back only its own thread. Its row is `thread_message` with the Discord id as source id, so a live and a
  // caught-up copy are one row; the 📥 comes after the row is stored.
  const liveMsgs = new Map(); // id -> the message object, for the reaction
  const msgWait = new Map();
  const project = path.basename(dir);
  const ideaKeys = () => Object.keys(st.threads).filter((k) => idea.KEY_RE.test(k));

  // A line in the thread (a refusal, the engine notice, a warning). False when it could not be sent.
  async function tell(key, content, components) {
    const tid = st.threads[key];
    if (!tid) return false;
    try {
      const ch = await client.channels.fetch(tid);
      await unarchiving(ch, () => sendOwn(ch, { content, allowedMentions: { parse: [] }, ...(components ? { components } : {}) }, 'bridge'));
      return true;
    } catch (e) { say(`${key}: line not sent: ${snip(e?.message)}`); return false; }
  }

  // The attachments saved to the thread's files/ and the row built from the message; kept on the queue item, so a retry or a
  // restart does not fetch a file twice. A file that cannot be saved is named in the text and the message goes on.
  async function prepareRow(m) {
    if (m.row) return m.row;
    const filesDir = path.join(threadStore.dirOf(project, m.key), 'files');
    const files = []; const notes = [];
    for (const [n, a] of m.atts.entries()) {
      const shown = shownName(a.name);
      let part = null;
      try {
        if (n >= ATT_MAX) throw new Error(`more than ${ATT_MAX} attachments`);
        if (a.size > ATT_BYTES) throw new Error(TOO_BIG);
        fs.mkdirSync(filesDir, { recursive: true });
        const bytes = await download(a.url);
        if (bytes.length > ATT_BYTES) throw new Error(TOO_BIG);
        const dest = path.join(filesDir, `${m.id}-${n + 1}-${safeName(a.name)}`);
        part = `${dest}.part`;
        fs.writeFileSync(part, bytes);
        fs.renameSync(part, dest);
        files.push({ name: shown, path: fs.realpathSync.native(dest), size: bytes.length });
      } catch (e) {
        if (part) fs.rmSync(part, { force: true });
        notes.push(`[attachment not saved: ${shown}: ${snip(e?.message)}]`);
      }
    }
    const text = fitText([m.text, ...notes].filter(Boolean).join('\n'));
    m.row = { source: 'user', kind: 'thread_message', source_id: m.id, payload: { thread_key: m.key, message_id: m.id, author_id: m.uid, text, ts: m.ts, files, ...(m.card ? { reply_card: m.card } : {}) } };
    save();
    return m.row;
  }

  function finishMsg(m) {
    st.idea_msgs = st.idea_msgs.filter((x) => x !== m);
    st.idea_done.push(m.id); st.idea_done.splice(0, Math.max(0, st.idea_done.length - DELETED_KEEP));
    msgWait.delete(m.id);
    save();
  }

  async function reactStored(m) {
    try {
      let msg = liveMsgs.get(m.id);
      if (!msg) msg = await (await client.channels.fetch(st.threads[m.key])).messages.fetch(m.id);
      await msg.react('📥');
    } catch (e) { say(`react failed: ${snip(e?.message)}`); }
    liveMsgs.delete(m.id);
  }

  // inbox-add said whether an engine runs: a stopped one gets one line per stop and thread, and the next row that finds one
  // clears it.
  async function noteEngine(key, running) {
    if (running) { if (Object.keys(st.idea_down).length) { st.idea_down = {}; save(); } return; }
    if (st.idea_down[key]) return;
    st.idea_down[key] = true; save();
    const button = [{ type: 1, components: [{ type: 2, style: 3, label: 'Start', custom_id: IDEA_START }] }];
    if (!(await tell(key, ENGINE_STOPPED, button))) { delete st.idea_down[key]; save(); }
  }

  async function storeMsg(m) {
    const row = await prepareRow(m);
    let r;
    try { r = await desk.add(row); } catch (e) {
      if (!e?.refused) throw e;
      const why = String(e.message).replace(/^.*?engine: inbox-add: /s, '').replace(/\s+/g, ' ').slice(0, 200);
      say(`thread message ${m.id} for ${m.key} refused: ${snip(e.message)}`);
      finishMsg(m); liveMsgs.delete(m.id);
      await tell(m.key, `That message was not taken: ${why}`);
      return;
    }
    await reactStored(m); // done only after the reaction was tried: a crash in between repeats the row (the engine drops it), not the message
    finishMsg(m);
    await noteEngine(m.key, r?.running !== false);
  }

  // One drain per thread, so a download or a stuck row holds back its own thread only. A drain takes the thread's items in queue
  // order, once each per run; a failure ends the run (the next tick tries again). flushMsgs({tick}) does not wait for a thread
  // that still has a file to download: the tick must not stand still for one slow attachment.
  const draining = new Map(); // key -> the running drain
  function drainThread(key) {
    if (draining.has(key)) return draining.get(key);
    const seen = new Set();
    const p = (async () => {
      for (;;) {
        if (closed) return;
        const m = st.idea_msgs.find((x) => x.key === key && !seen.has(x));
        if (!m) return;
        seen.add(m);
        try { await storeMsg(m); } catch (e) {
          const w = msgWait.get(m.id) || { since: now(), said: -Infinity };
          msgWait.set(m.id, w);
          if (now() - w.said >= ROW_LOG_MS) { w.said = now(); say(`thread message ${m.id} for ${m.key} waits (${Math.round((now() - w.since) / 60000)} min): ${snip(e?.message)}`); }
          return;
        }
      }
    })().catch((e) => say(`thread messages: ${snip(e?.message)}`)).finally(() => draining.delete(key));
    draining.set(key, p);
    return p;
  }

  async function flushMsgs({ tick = false, only = null } = {}) {
    if (!desk || closed || !st.idea_msgs.length) return;
    const keys = only ? [only] : [...new Set(st.idea_msgs.map((m) => m.key))];
    const waits = [];
    for (const key of keys) {
      const p = drainThread(key);
      if (!tick || !st.idea_msgs.some((m) => m.key === key && !m.row && m.atts.length)) waits.push(p);
    }
    await Promise.all(waits);
  }

  // A message seen in an idea thread, live or caught up. Only an allowlisted user's plain text or attachments is queued; any
  // message moves idea_last. The queue is in snowflake order per thread, so a caught-up message older than a live one is
  // stored first when both still wait. Everything is set before the first await.
  function ideaIntake(key, msg) {
    const id = String(msg.id);
    if (!st.idea_last[key] || newer(id, st.idea_last[key])) st.idea_last[key] = id;
    const mine = !msg.author?.bot && allowFrom().has(String(msg.author?.id)) && isPlain(msg);
    const atts = mine ? [...(msg.attachments?.values?.() ?? [])].map((a) => ({ name: String(a.name ?? 'file'), url: String(a.url), size: Number(a.size) || 0 })) : [];
    const text = mine ? String(msg.content ?? '').trim() : '';
    if (!mine || (!text && !atts.length) || st.idea_done.includes(id) || st.idea_msgs.some((x) => x.id === id)) { save(); return Promise.resolve(); }
    const ref = msg.reference?.messageId;
    const ms = Number(msg.createdTimestamp);
    const item = { key, id, uid: String(msg.author.id), text, ts: (Number.isFinite(ms) ? ms : now()) / 1000, card: ref && st.desk_msgs[ref] ? st.desk_msgs[ref] : null, atts };
    const at = st.idea_msgs.findIndex((x) => x.key === key && newer(x.id, id));
    if (at < 0) st.idea_msgs.push(item); else st.idea_msgs.splice(at, 0, item);
    liveMsgs.set(id, msg);
    save();
    return flushMsgs({ only: key });
  }

  // After a reconnect: each thread's messages since the last id seen before it (idea_gap), 50 at most, oldest first. A full
  // page or a failed fetch says so in that thread; a failed one keeps the gap for the next ready.
  // Called first thing at a ready, before any await: a live message that arrives meanwhile moves idea_last, not the gap.
  function markIdeaGaps() {
    if (ops || !desk) return;
    for (const key of ideaKeys()) st.idea_gap[key] ||= st.idea_last[key] || '0';
    save();
  }
  const gapWarned = new Set();
  let ideaCatching = null;
  function catchUpIdeas() {
    if (ops || !desk) return Promise.resolve();
    if (ideaCatching) return ideaCatching;
    ideaCatching = (async () => {
      try {
        for (const key of ideaKeys()) {
          const after = st.idea_gap[key];
          if (!after || !st.threads[key]) continue;
          try {
            const ch = await client.channels.fetch(st.threads[key]);
            const got = [...(await ch.messages.fetch({ after, limit: CATCH_PAGE })).values()].sort((a, b) => (newer(a.id, b.id) ? 1 : -1));
            for (const m of got) await ideaIntake(key, m);
            delete st.idea_gap[key]; save();
            gapWarned.delete(key);
            if (got.length >= CATCH_PAGE) await tell(key, OFFLINE_NOTE);
            say(`catch-up ${key}: ${got.length} fetched${got.length >= CATCH_PAGE ? ', cap hit' : ''}`);
          } catch (e) {
            if (e?.code === UNKNOWN_CHANNEL) { delete st.idea_gap[key]; await ideaGone(key); continue; }
            say(`catch-up ${key} failed: ${snip(e?.message)}`);
            if (!gapWarned.has(key)) { gapWarned.add(key); await tell(key, OFFLINE_NOTE); }
          }
        }
      } finally { ideaCatching = null; }
    })();
    return ideaCatching;
  }

  // The Start button of the engine-stopped line: an allowlisted user in an idea thread; an engine that already runs is
  // success (desk.start treats `already running` as done). No expiry: the button stands as long as the message does.
  async function onIdeaStart(i) {
    const key = desk && !ops ? idea.keyOf(st, i.channelId ?? i.channel?.id) : null;
    if (!key) { await answer(i, 'This button belongs to an idea thread.'); return; }
    try { await i.update({ content: 'Starting the engine.', allowedMentions: { parse: [] }, components: [] }); } catch (e) { say(`ack failed: ${snip(e?.message)}`); }
    try { await desk.start(); st.idea_down = {}; save(); say(`desk: engine start asked from ${key}`); } catch (e) {
      say(`desk: engine start failed: ${snip(e?.message)}`);
      await tell(key, `The engine did not start: ${String(e?.message).replace(/\s+/g, ' ').slice(0, 200)}`);
    }
  }

  // A send or edit into an archived thread unarchives it and runs once more.
  async function unarchiving(ch, fn) {
    try { return await fn(); } catch (e) {
      if (e?.code !== ARCHIVED) throw e;
      await ch.setArchived(false);
      return fn();
    }
  }

  // The new thread is recorded in both files before anything is posted in it; st.idea_todo holds the messages not yet
  // sent, so a retry sends those and creates nothing. A crash before the first write leaves one unused thread.
  async function opIdeaThread(op) {
    const key = String(op.key);
    if (!idea.KEY_RE.test(key) || !op.title || !op.home_text) throw new Error('idea_thread: bad key, title or home_text');
    if (!desk) throw new Error('idea_thread op needs the desk');
    if (!st.threads[key] && st.deleted_threads[key]) { // deleted in Discord: it stays deleted; the engine may have missed it
      queueRow('deleted', key, st.deleted_threads[key]);
      save();
      say(`idea thread ${key} was deleted: not opened again`);
      return flushRows();
    }
    if (!st.threads[key]) {
      const t = await (await home()).threads.create({ name: String(op.title).slice(0, 100), type: 11, autoArchiveDuration: 1440 });
      st.threads[key] = t.id;
      st.idea_todo[key] = ['intro', 'home'];
    }
    saveIdeas(); // also on a repeat: an earlier write may have failed
    const todo = st.idea_todo[key] || [];
    const line = (content) => ({ content, allowedMentions: { parse: [] } });
    const tid = st.threads[key];
    const gone = () => st.threads[key] !== tid; // threadDelete came meanwhile: ideaGone has told the engine
    if (todo[0] === 'intro') {
      try {
        const t = await client.channels.fetch(tid);
        if (gone()) return;
        await unarchiving(t, () => sendOwn(t, line('Session starting')));
      } catch (e) {
        if (e?.code !== UNKNOWN_CHANNEL) throw e;
        return ideaGone(key);
      }
      todo.shift(); save();
    }
    if (todo[0] === 'home') {
      if (gone()) return;
      await sendOwn(await home(), line(shape.spill(String(op.home_text), 2000).body));
      todo.shift(); save();
    }
    delete st.idea_todo[key];
    if (!st.threads[key]) return; // deleted while it was being opened: ideaGone has told the engine
    queueRow('opened', key, st.threads[key]);
    save();
    await flushRows();
    say(`idea thread ${key}`);
  }

  async function opArchive(op) {
    const id = st.threads[op.key];
    if (!id) return;
    const t = await client.channels.fetch(id);
    await t.setArchived(true);
  }

  const MAX_FILES = 10, MAX_BYTES = 25 * 1024 * 1024;
  const fmtSize = (n) => (n / (1024 * 1024)).toFixed(1) + ' MB';
  function pickFiles(paths) {
    const ok = [], notes = [];
    for (const p of paths.slice(0, MAX_FILES)) {
      let st; try { st = fs.statSync(p); } catch { notes.push(`${path.basename(p)} not found`); continue; }
      if (st.size > MAX_BYTES) notes.push(`${path.basename(p)} too large (${fmtSize(st.size)})`);
      else ok.push(p);
    }
    if (paths.length > MAX_FILES) notes.push(`${paths.length - MAX_FILES} more files not sent (${MAX_FILES} max)`);
    return { ok, notes };
  }

  // Keep only the newest `keep` entries of a key -> message id map (insertion order).
  function trim(map, keep) {
    for (const k of Object.keys(map).slice(0, Math.max(0, Object.keys(map).length - keep))) delete map[k];
  }

  // The last hop never cuts a body: over `room` it sends shape.spill's first part and attaches the whole text as full.md
  // (written under <dir>/tmp/); done() deletes that file once the send or edit has settled.
  function spillOut(text, room = 2000) {
    const r = shape.spill(String(text ?? ''), room);
    if (r.overflow === null) return { content: r.body, files: [], done() {} };
    const tmp = path.join(dir, 'tmp');
    fs.mkdirSync(tmp, { recursive: true });
    const file = path.join(tmp, `${now()}-${crypto.randomBytes(4).toString('hex')}-full.md`);
    fs.writeFileSync(file, r.overflow);
    return { content: r.body, files: [file], done() { try { fs.unlinkSync(file); } catch { /* already gone */ } } };
  }

  async function opPost(op) {
    const c = cfg();
    let text = String(op.text ?? '');
    const ideaKey = isIdea(op.thread_key) ? op.thread_key : null;
    // a post with rows or a mention asks the user something (a permission prompt, a critical line): with no thread it goes home, never nowhere
    const asks = (Array.isArray(op.rows) && op.rows.length > 0) || op.mention_user === true;
    const gone = async () => { await ideaGone(ideaKey); return asks ? opPost(op) : undefined; };
    if (ideaKey && !st.threads[ideaKey] && !asks) {
      say(`post ${ideaKey} dropped, no thread: ${snip(op.text)}`);
      if (op.delete_files === true) dropTmp(Array.isArray(op.files) ? op.files.map(String) : []);
      return;
    }
    if (op.link_thread_key && st.threads[op.link_thread_key]) {
      if (!st.guild_id) await home();
      text += `\nhttps://discord.com/channels/${st.guild_id}/${st.threads[op.link_thread_key]}`;
    }
    let target;
    if (op.thread_key && st.threads[op.thread_key]) {
      try { target = await client.channels.fetch(st.threads[op.thread_key]); } catch (e) {
        if (!ideaKey || e?.code !== UNKNOWN_CHANNEL) throw e;
        return gone();
      }
    } else {
      target = await home();
      if (op.thread_key) text += ` (thread ${op.thread_key} missing)`;
    }
    const payload = { content: '', allowedMentions: { parse: [] } };
    if (op.mention_user && c.user) {
      text = `<@${c.user}> ${text}`;
      payload.allowedMentions = { users: [String(c.user)] };
    }
    const paths = Array.isArray(op.files) ? op.files.map(String) : [];
    const { ok, notes } = pickFiles(paths);
    const withNotes = () => (notes.length ? text + '\n' + notes.join('\n') : text);
    if (ok.length >= MAX_FILES && shape.spill(withNotes(), 2000).overflow !== null) { // full.md takes the 10th slot
      notes.push(`${path.basename(ok.pop())} not sent (${MAX_FILES} files max)`);
    }
    const sp = spillOut(withNotes());
    payload.content = sp.content;
    if (ok.length || sp.files.length) payload.files = [...ok, ...sp.files];
    if (Array.isArray(op.rows) && op.rows.length) {
      payload.components = toRows(op.rows);
    } else if (Array.isArray(op.buttons) && op.buttons.length) {
      payload.components = [{ type: 1, components: op.buttons.slice(0, 5).map((b) => ({ type: 2, style: Number(b.style) || 2, label: String(b.label).slice(0, 80), custom_id: String(b.custom_id) })) }];
    }
    if (op.select !== undefined) {
      const sl = op.select;
      const okStr = (v) => typeof v === 'string' && v.length > 0 && v.length <= 100;
      if (!sl || typeof sl !== 'object' || Array.isArray(sl) || !okStr(sl.custom_id) || !Array.isArray(sl.options) || !sl.options.length || sl.options.length > 25
        || !sl.options.every((o) => o && typeof o === 'object' && okStr(o.label) && okStr(o.value))) throw new Error('post: malformed select');
      payload.components = [...(payload.components || []), { type: 1, components: [{ type: 3, custom_id: sl.custom_id, placeholder: String(sl.placeholder ?? '').slice(0, 150), options: sl.options.map((o) => ({ label: o.label, value: o.value })) }] }];
    }
    let sent;
    try { sent = await unarchiving(target, () => sendOwn(target, payload)); } catch (e) {
      if (!ideaKey || e?.code !== UNKNOWN_CHANNEL) throw e;
      return gone();
    } finally { sp.done(); }
    if (op.key) {
      st.posts[op.key] = sent.id; trim(st.posts, PROMPTS_KEEP);
      if (ideaKey && st.threads[ideaKey]) st.post_channels[op.key] = st.threads[ideaKey]; else delete st.post_channels[op.key];
      trim(st.post_channels, PROMPTS_KEEP);
      save();
    }
    if (op.delete_files === true) dropTmp(paths);
    say(`post ${op.thread_key || 'home'} ${snip(op.text)}`);
  }

  // delete_files: only what lies under <dir>/tmp/ is removed.
  function dropTmp(paths) {
    let tmpRoot = null;
    try { tmpRoot = fs.realpathSync(path.join(dir, 'tmp')) + path.sep; } catch { /* no tmp/ */ }
    for (const p of paths) {
      let r;
      try { r = fs.realpathSync(p); } catch { continue; } // already gone
      if (tmpRoot && r.startsWith(tmpRoot)) { try { fs.unlinkSync(r); } catch { /* already gone */ } }
      else say(`delete_files: kept ${r} (outside tmp/)`);
    }
  }

  const toRows = (rows) => rows.map((r) => ({ type: 1, components: r.map((b) => ({ type: 2, style: Number(b.style) || 2, label: String(b.label).slice(0, 80), custom_id: String(b.custom_id) })) }));

  async function opDialog(op) {
    const c = cfg();
    let text = String(op.text ?? '');
    const payload = { content: '', allowedMentions: { parse: [] }, components: toRows(Array.isArray(op.rows) ? op.rows : []) };
    if (op.mention_user && c.user) {
      text = `<@${c.user}> ${text}`;
      payload.allowedMentions = { users: [String(c.user)] };
    }
    const sp = spillOut(text);
    payload.content = sp.content;
    if (sp.files.length) payload.files = sp.files;
    let sent;
    try { sent = await sendOwn(await (ops ? chan('approvals') : home()), payload); } finally { sp.done(); }
    st.dialogs[op.key] = sent.id;
    trim(st.dialogs, DIALOGS_KEEP);
    save();
    say(`dialog ${snip(op.key)}`);
  }

  async function opPrompt(op) {
    const c = cfg();
    const lines = (Array.isArray(op.lines) ? op.lines : []).map(String);
    let shown = lines;
    let cut = false;
    if (lines.join('\n').length > PROMPT_MAX) {
      let n = 0; let total = 0;
      for (const l of lines) {
        const next = total + (n ? 1 : 0) + l.length;
        if (next > PROMPT_MAX) break;
        total = next; n++;
      }
      shown = [...lines.slice(0, n), `… (${lines.length - n} more lines)`];
      cut = true;
    }
    const body = shown.map((l) => l.replace(/`{3,}/g, (m) => `\`\u200b${m.slice(1).match(/`{1,2}/g).join('\u200b')}`)).join('\n');
    const head = `${c.user ? `<@${c.user}> ` : ''}🔐 ${op.window} wants to run ${op.tool}`;
    const content = `${head}\n\`\`\`\n${body}\n\`\`\`${cut ? '\nOpen on the board to see all of it.' : ''}`;
    const id = (a) => `ab:perm:${op.key}:${a}`;
    const buttons = [];
    if (!cut) buttons.push({ type: 2, style: 3, label: 'Allow once', custom_id: id('allow') });
    buttons.push({ type: 2, style: 4, label: 'Deny', custom_id: id('deny') });
    const ch = await home();
    const sp = spillOut(content);
    let msg;
    try {
      msg = await sendOwn(ch, {
        content: sp.content,
        allowedMentions: c.user ? { users: [String(c.user)] } : { parse: [] },
        components: [{ type: 1, components: buttons }],
        ...(sp.files.length ? { files: sp.files } : {}),
      });
    } finally { sp.done(); }
    st.prompts[op.key] = msg.id;
    trim(st.prompts, PROMPTS_KEEP);
    save();
    say(`prompt ${snip(op.key)} ${snip(op.tool)}`);
  }

  const cut = (t, n) => (t.length > n ? t.slice(0, n - 1) + '…' : t);

  async function opApproval(op) {
    if (!ops) throw new Error('approval op needs ops mode');
    const c = cfg();
    const key = String(op.key);
    const row = (buttons) => ({ type: 1, components: buttons });
    const comps = [];
    if (op.kind === 'perm') {
      comps.push(row([
        { type: 2, style: 3, label: 'Allow once', custom_id: `ab:ops:allow:${key}` },
        { type: 2, style: 4, label: 'Deny', custom_id: `ab:ops:deny:${key}` },
      ]));
    } else if (op.kind === 'merge') {
      comps.push(row([
        { type: 2, style: 3, label: 'Merge', custom_id: `ab:ops:merge:${key}` },
        { type: 2, style: 2, label: 'Keep branch', custom_id: `ab:ops:keep:${key}` },
        { type: 2, style: 1, label: 'Show files', custom_id: `ab:ops:files:${key}:0` },
      ]));
      const files = views()?.evidence?.[key]?.files;
      if (Array.isArray(files) && files.length) {
        comps.push(row([{
          type: 3, custom_id: `ab:ops:diff:${key}`, placeholder: 'Show a diff',
          options: files.slice(0, SELECT_MAX).map((f) => ({ label: cut(String(f.path), 100), value: String(f.path).slice(0, 100) })),
        }]));
      }
    } else if (op.link) {
      const project = op.project || views()?.approvals?.find((a) => a.key === key)?.project || 'project';
      comps.push(row([{ type: 2, style: 5, label: cut(`Reply in ${project}`, 80), url: String(op.link) }]));
    }
    let text = String(op.text ?? '');
    const payload = { allowedMentions: { parse: [] } };
    if (op.mention_user && c.user) {
      text = `<@${c.user}> ${text}`;
      payload.allowedMentions = { users: [String(c.user)] };
    }
    const sp = spillOut(text, REPLY_MAX);
    payload.content = sp.content;
    if (sp.files.length) payload.files = sp.files;
    if (comps.length) payload.components = comps;
    const ch = await chan('approvals');
    let msg;
    try { msg = await sendOwn(ch, payload); } finally { sp.done(); }
    st.approvals[key] = msg.id;
    trim(st.approvals, APPROVALS_KEEP);
    save();
    say(`approval ${snip(key)} ${snip(op.kind)}`);
  }

  async function opEdit(op) {
    const key = op.key;
    let cleared = false;
    for (const [mid, k] of Object.entries(st.reply_armed)) if (k === key) { delete st.reply_armed[mid]; cleared = true; }   // an edited or answered dialog takes no reply
    if (cleared) save();
    const sp = Object.hasOwn(st.source_prompts, key) ? st.source_prompts[key] : null; // a /source reply lives in the channel the command ran in
    const postHome = () => (Object.hasOwn(st.post_channels, key) ? client.channels.fetch(st.post_channels[key]) : home());
    const where = sp ? [{ [key]: sp.id }, () => client.channels.fetch(sp.channel)]
      : [[st.prompts, home], [st.posts, postHome], [st.approvals, () => chan('approvals')], [st.dialogs, () => (ops ? chan('approvals') : home())]].find(([m]) => m[key]);
    if (!where) { say(`edit ${snip(key)}: no message`); return; }
    let ch = null;
    try {
      ch = await where[1]();
      const msg = await ch.messages.fetch(where[0][key]);
      const sp = spillOut(String(op.text ?? ''));
      try { await unarchiving(ch, () => msg.edit({ content: sp.content, components: Array.isArray(op.rows) ? toRows(op.rows) : [], ...(sp.files.length ? { files: sp.files } : {}) })); } finally { sp.done(); }
      if (typeof op.reply === 'string' && op.reply) {
        const rp = spillOut(op.reply);
        const back = { content: rp.content, allowedMentions: { parse: [] }, ...(rp.files.length ? { files: rp.files } : {}) };
        try { noteOwn(await unarchiving(ch, () => msg.reply(back))); logged('board', back); }
        catch (e) { say(`edit reply failed: ${snip(e?.message)}`); }
        finally { rp.done(); }
      }
    } catch (e) {
      const gone = e?.code === UNKNOWN_CHANNEL && idea.keyOf(st, st.post_channels[key]);
      if (gone) return ideaGone(gone);
      if (e?.code !== UNKNOWN_MESSAGE) throw e;
      say(`edit ${snip(key)}: no message`);
    }
  }

  // The board replaces the old status card (S4 d2, project mode): once the board's id is saved, delete the card and forget
  // it. A delete that fails for any reason but a gone message keeps the id for the next draw.
  let oldCardWarned = false;
  async function dropOldCard(ch) {
    if (ops || !st.card_message_id) return;
    try { await (await ch.messages.fetch(st.card_message_id)).delete(); } catch (e) {
      if (e?.code !== UNKNOWN_MESSAGE) {
        if (!oldCardWarned) { oldCardWarned = true; say(`old card delete failed: ${snip(e?.message)}`); }
        return;
      }
    }
    st.card_message_id = null;
    delete st.card_pinned;
    save();
  }

  // A repost's clean-up runs after the new board is recorded: a failure is logged once per kind and never undoes it.
  const warned = new Set();
  const warnOnce = (what, e) => {
    if (e?.code === UNKNOWN_MESSAGE || warned.has(what)) return;
    warned.add(what);
    say(`${what} failed: ${snip(e?.message)}`);
  };

  // board.md is a file, where Discord renders neither the card tokens nor time codes: each token becomes its jump link
  // (or goes), each <t:…:R> a local time. One token at a time, so needsYouText's message cut never touches the file.
  function fileText(text) {
    const two = (n) => String(n).padStart(2, '0');
    return text
      .replace(/ ?\{\{c[0-9]{1,9}\}\}/g, (token) => deskLib.needsYouText(token, st.desk_msgs, st.guild_id, cfg().channel, st.desk_chans).content)
      .replace(/<t:([0-9]+):R>/g, (_, secs) => {
        const d = new Date(secs * 1000);
        const day = now() - d.getTime() >= DAY_MS ? `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ` : '';
        return `since ${day}${two(d.getHours())}:${two(d.getMinutes())}`;
      });
  }

  // The op's whole text as board.md, when the board had to leave lines out. done() removes it once the send has settled.
  function fullFile(op) {
    const full = String(op.full ?? '');
    if (full.length <= String(op.text ?? '').length) return { files: [], done() {} };
    const tmp = path.join(dir, 'tmp', `${now()}-${crypto.randomBytes(4).toString('hex')}`);
    fs.mkdirSync(tmp, { recursive: true });
    const file = path.join(tmp, 'board.md');
    fs.writeFileSync(file, fileText(full));
    return { files: [file], done() { fs.rmSync(tmp, { recursive: true, force: true }); } };
  }

  // Each pin posts a "pinned a message" system notice, sometimes a moment late: look twice, then leave it.
  async function dropPinNotice(ch, id) {
    try {
      for (let tries = 0; tries < 2; tries++) {
        if (tries) await sleep(PIN_NOTICE_WAIT_MS);
        const after = await ch.messages.fetch({ after: id, limit: 5 });
        const notices = [...after.values()].filter((m) => m.type === PIN_NOTICE_TYPE && m.reference?.messageId === id);
        for (const m of notices) await m.delete();
        if (notices.length) return;
      }
    } catch (e) { warnOnce('pin notice delete', e); }
  }

  // `status`: a fresh board at the bottom of the channel. Send and pin, record it, then remove the old one and the pin
  // notice. false: the pin failed and there is an old board, which the caller edits in place instead.
  async function repostBoard(ch, payload, op) {
    const old = st.needs_you_msg;
    const attach = fullFile(op);
    let msg;
    try { msg = await sendOwn(ch, attach.files.length ? { ...payload, files: attach.files } : payload); } finally { attach.done(); }
    let pinned = true;
    try { await msg.pin(); } catch (e) { pinned = false; pinFailed(e); }
    if (!pinned && old) {
      try { await msg.delete(); } catch (e) { warnOnce('unpinned board delete', e); }
      return false;
    }
    st.needs_you_msg = String(msg.id); save();
    if (old) {
      try {
        const m = await ch.messages.fetch(old);
        try { await m.unpin(); } catch { /* the delete takes the pin with it */ }
        await m.delete();
      } catch (e) { warnOnce('old board delete', e); }
    }
    if (pinned) await dropPinNotice(ch, String(msg.id));
    return true;
  }

  // The pinned "Needs you" card (S4 b): one message in the home channel, sent and pinned once, then edited in place; a
  // deleted one is sent again. An op with `repost` sends a new one instead (repostBoard). An op whose links could not all
  // be resolved is kept in st.needs_you and drawn again after the desk cards of a tick are posted.
  async function drawNeedsYou(op) {
    const ch = await home();
    const { content, unresolved } = deskLib.needsYouText(op.text, st.desk_msgs, st.guild_id, cfg().channel, st.desk_chans);
    const payload = { content, allowedMentions: { parse: [] }, components: toRows(Array.isArray(op.rows) ? op.rows : []) };
    const before = st.needs_you_msg;
    const reposted = op.repost ? await repostBoard(ch, payload, op) : false;
    let msg = null;
    if (!reposted && st.needs_you_msg) {
      try { msg = await ch.messages.fetch(st.needs_you_msg); await msg.edit(payload); } catch (e) {
        if (e?.code !== UNKNOWN_MESSAGE) throw e;
        msg = null;
      }
    }
    if (!reposted && !msg) {
      msg = await sendOwn(ch, payload);
      st.needs_you_msg = String(msg.id); save();
      try { await msg.pin(); } catch (e) { pinFailed(e); }
    }
    st.needs_you = unresolved ? { text: op.text, rows: op.rows || [] } : null;
    save();
    if (op.repost && !reposted && msg?.id === before) { // said after the edit, so a retried edit cannot say it twice
      try { await sendOwn(ch, { content: PIN_FAILED_LINE, allowedMentions: { parse: [] } }); } catch (e) { say(`pin failure line not sent: ${snip(e?.message)}`); }
    }
    await dropOldCard(ch);
  }

  // Presence: the bot's custom status. The last text is re-applied on every (re)connect.
  const PRESENCE_MAX = 128;
  let presenceText = typeof st.presence === 'string' && st.presence ? st.presence : null;
  function applyPresence() {
    if (presenceText === null || !client.user?.setPresence) return;
    client.user.setPresence({ activities: [{ type: 4, name: 'custom', state: presenceText }], status: 'online' });
  }
  async function opPresence(op) {
    if (typeof op.text !== 'string' || !op.text) throw new Error('presence text must be a non-empty string');
    presenceText = op.text.slice(0, PRESENCE_MAX);
    st.presence = presenceText; save();   // a restarted process re-applies it on ready
    try { applyPresence(); say(`presence ${snip(presenceText)}`); } catch (e) { say(`presence failed: ${snip(e?.message)}`); }
  }
  // Interactions kept for ireply: iid -> {i, at}. Discord lets a bot edit an interaction's reply for 15 minutes; we stop at 14.
  const IREPLY_TTL_MS = 840 * 1000;
  const kept = new Map();
  function keep(i) {
    const t = now();
    for (const [k, v] of kept) if (t - v.at > IREPLY_TTL_MS) kept.delete(k);
    kept.set(String(i.id), { i, at: t });
  }

  async function opIreply(op) {
    const iid = String(op.iid);
    const k = kept.get(iid);
    const sp = spillOut(String(op.content ?? ''), REPLY_MAX);
    const content = sp.content;
    const fl = sp.files.length ? { files: sp.files } : {};
    try {
      if (k && now() - k.at <= IREPLY_TTL_MS) {
        try {
          const body = { content, allowedMentions: { parse: [] }, components: Array.isArray(op.components) ? toRows(op.components) : [], ...fl };
          await k.i.editReply(body);
          logged('bridge', body);
          say(`ireply ${snip(iid)}`);
        } catch (e) { say(`ireply ${snip(iid)} failed: ${snip(e?.message)}`); } // a transient error may have half-landed: never post a duplicate
        return;
      }
      if (op.private === true) { kept.delete(iid); say(`ireply ${snip(iid)} dropped (private)`); return; }
      kept.delete(iid);
      const ch = await home();
      await sendOwn(ch, { content, allowedMentions: { parse: [] }, ...fl, ...(Array.isArray(op.components) && op.components.length ? { components: toRows(op.components) } : {}) }, 'bridge');
    } finally { sp.done(); }
    say(`ireply ${snip(iid)} fell back to post`);
  }

  // /new-project (the host bridge only): the two Discord-side steps. Each answers with an np_result event carrying the op's req, so the
  // board can drop a stale or repeated answer. 5xx/429/network failures are retried by withRetry; any other failure is an answer.
  const SNOWFLAKE = /^[0-9]{1,20}$/;
  const NP_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,59}$/;
  const npResult = (op, extra) => writeEvent({ type: 'np_result', action: op.op, name: String(op.name), req: String(op.req), ...extra, ts: now() });
  const npError = (e) => (e?.code === 50013 || statusOf(e) === 403 ? 'missing permissions' : `status ${statusOf(e) ?? '?'}: ${snip(e?.message)}`);
  async function opCreateChannel(op) {
    if (!isHost) throw new Error('create_channel op needs the agent-board bridge');
    if (!SNOWFLAKE.test(String(op.guild)) || !NP_NAME.test(String(op.name)) || typeof op.req !== 'string') throw new Error('create_channel: bad guild, name or req');
    const want = String(op.name).toLowerCase(); // Discord stores text channel names in lower case
    try {
      const list = await client.rest.get(`/guilds/${op.guild}/channels`);
      const have = (Array.isArray(list) ? list : []).find((c) => c?.type === 0 && String(c.name).toLowerCase() === want);
      const ch = have || await client.rest.post(`/guilds/${op.guild}/channels`, { body: { name: want, type: 0 } });
      npResult(op, { ok: true, channel_id: String(ch.id), existed: !!have });
      say(`create_channel ${snip(want)} ${have ? 'existed' : 'created'}`);
    } catch (e) {
      if (isRetryable(e)) throw e;
      npResult(op, { ok: false, error: npError(e) });
      say(`create_channel ${snip(want)} failed: ${npError(e)}`);
    }
  }
  async function opChannelOverwrite(op) {
    if (!isHost) throw new Error('channel_overwrite op needs the agent-board bridge');
    if (!SNOWFLAKE.test(String(op.channel)) || !SNOWFLAKE.test(String(op.user)) || !/^[0-9]{1,20}$/.test(String(op.allow))
      || !NP_NAME.test(String(op.name)) || typeof op.req !== 'string') throw new Error('channel_overwrite: bad channel, user, allow, name or req');
    try {
      await client.rest.put(`/channels/${op.channel}/permissions/${op.user}`, { body: { type: 1, allow: String(op.allow), deny: '0' } });
      npResult(op, { ok: true });
      say(`channel_overwrite ${snip(op.name)}`);
    } catch (e) {
      if (isRetryable(e)) throw e;
      npResult(op, { ok: false, error: npError(e) });
      say(`channel_overwrite ${snip(op.name)} failed: ${npError(e)}`);
    }
  }

  // ---- Lead liveness (spec 2026-11-23-remote-lead-liveness §2). Project mode only.
  // Delivery semantics: handlers run on one JS thread and liveTick only inside the serialized tick(); an out-of-order or
  // repeated messageCreate is dropped by the snowflake `newer` guard (no reset, no file write); the outbox ops are
  // at-least-once and idempotent (adding or removing the same emoji twice ends in the same state). `shown` and `added`
  // change only after the Discord call succeeded, so a failed op leaves them as they were and the next evaluation retries.
  // No in-flight marker: tick() runs the outbox before liveTick, so an op is done or failed before the next evaluation.
  const L = st.liveness;
  const strip = (x) => String(x ?? '').replace(/️/g, '');
  const newer = (a, b) => { try { return BigInt(a) > BigInt(b); } catch { return String(a) > String(b); } };
  const reactionOf = (msg, e) => msg.reactions?.cache?.get(e) ?? [...(msg.reactions?.cache?.values() ?? [])].find((r) => strip(r.emoji?.name) === strip(e));

  function enqueue(op) {
    lastEnq = Math.max(now(), lastEnq + 1);
    const name = `${String(lastEnq).padStart(13, '0')}-${crypto.randomBytes(4).toString('hex')}.json`;
    const file = path.join(dir, 'outbox', name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(op));
    fs.renameSync(`${file}.tmp`, file);
  }

  function track(msg) {
    if (ops || !msg || msg.channel?.id !== cfg().channel) return;
    if (msg.id !== undefined && (!st.home_last_id || newer(msg.id, st.home_last_id))) { st.home_last_id = String(msg.id); save(); }
    const t = L.target;
    if (msg.author?.id === client.user?.id) {
      if (!t || !newer(msg.id, t.id) || msg.interactionMetadata || msg.interaction) return;
      if (!isPlain(msg)) return; // not the lead's answer
      if (!L.bot_after.includes(String(msg.id))) { L.bot_after.push(String(msg.id)); L.bot_after.splice(0, Math.max(0, L.bot_after.length - BOT_AFTER_KEEP)); save(); }
      return;
    }
    if (msg.author?.bot || !allowFrom().has(String(msg.author?.id))) return;
    if (t && !newer(msg.id, t.id)) return;
    if (t && L.added) enqueue({ op: 'liveness', message_id: t.id, add: null, remove: L.added, unreact: null });
    fails = { key: null, n: 0 };
    st.liveness = Object.assign(L, { target: { id: String(msg.id), text: String(msg.content ?? '').trim().slice(0, 200) }, shown: null, added: null, bot_after: [] });
    save();
    const file = path.join(dir, 'last-user-message.json');
    const ts = Number.isFinite(msg.createdTimestamp) ? new Date(msg.createdTimestamp).toISOString() : new Date(now()).toISOString();
    fs.writeFileSync(`${file}.tmp`, JSON.stringify({ ts, message_id: String(msg.id) }));
    fs.renameSync(`${file}.tmp`, file);
    lastLiveAt = -Infinity;
  }

  function liveTick() {
    if (ops || closed || !L.target || now() - lastLiveAt < LIVE_MS) return;
    lastLiveAt = now();
    const answered = L.bot_after.some((id) => !st.own_sent.includes(id));
    const want = liveness.pick(liveness.readState(path.join(dir, 'lead-state.json')), { ...L.target, answered }, now());
    if (!want || want === L.shown) return;
    if (desk && L.target.desk && want === liveness.E.down) return; // the desk answers it: no lead holding the bot is no fault
    enqueue({ op: 'liveness', message_id: L.target.id, add: want, remove: L.added, unreact: null });
  }

  // A permanently failing add (50013 and the like) is tried 3 times through the normal failed path, then given up on:
  // shown = want, one log line, no throw, so nothing more lands in outbox/failed. Counted per (target, want).
  const GIVE_UP_AFTER = 3;
  let fails = { key: null, n: 0 };
  async function opLiveness(op) {
    const key = `${op.message_id}|${op.add}`;
    try { await doLiveness(op); if (fails.key === key) fails = { key: null, n: 0 }; } catch (e) {
      if (!op.add || L.target?.id !== String(op.message_id) || isRetryable(e)) throw e;
      fails = { key, n: fails.key === key ? fails.n + 1 : 1 };
      if (fails.n < GIVE_UP_AFTER) throw e;
      say(`liveness: giving up on ${op.add} for ${op.message_id}: ${snip(e?.message)}`);
      L.shown = op.add; save();
      fails = { key: null, n: 0 };
    }
  }
  async function doLiveness(op) {
    const current = () => L.target?.id === String(op.message_id);
    let msg;
    try { msg = await (await home()).messages.fetch(op.message_id); } catch (e) {
      if (e?.code !== UNKNOWN_MESSAGE) throw e;
      say(`liveness: message ${snip(op.message_id)} is gone`);
      if (current()) { L.shown = op.add ?? L.shown; L.added = null; save(); }   // nothing left to react on: stop re-enqueuing
      return;
    }
    if (op.remove) {
      await reactionOf(msg, op.remove)?.users.remove(client.user.id);
      if (current()) { L.added = null; save(); }
    }
    if (op.unreact) {
      try { await reactionOf(msg, op.unreact.emoji)?.users.remove(String(op.unreact.user)); } catch (e) {
        if (!unreactWarned) { unreactWarned = true; say(`liveness: cannot remove ${op.unreact.emoji} (grant Manage Messages)`); }
      }
    }
    if (op.add) {
      if (op.add === '👀' && reactionOf(msg, '👀')?.me) { if (current()) { L.added = null; L.shown = op.add; save(); } } else {
        await msg.react(op.add);
        if (current()) { L.added = op.add; L.shown = op.add; save(); }
      }
    }
  }

  async function opLivenessReply(op) {
    const sp = spillOut(String(op.text), REPLY_MAX);
    try { await sendOwn(await home(), { content: sp.content, allowedMentions: { parse: [] }, ...(sp.files.length ? { files: sp.files } : {}) }); } finally { sp.done(); }
  }

  // Project mode has no status card: a `card` op is consumed and nothing is sent.
  const dropCard = () => {};

  const handlers = { needs_you: drawNeedsYou, liveness_reply: opLivenessReply, liveness: opLiveness, create_channel: opCreateChannel, channel_overwrite: opChannelOverwrite, ireply: opIreply, presence: opPresence, approval: opApproval, dialog: opDialog, prompt: opPrompt, edit: opEdit, post: opPost, card: ops ? opCard : dropCard, thread: opThread, archive: opArchive, idea_thread: opIdeaThread };

  // Run fn until it succeeds; 5xx/network backs off 1s,2s,4s… capped at 60s. Throws on 4xx.
  async function withRetry(fn) {
    let delay = BACKOFF_START;
    for (;;) {
      try { return await fn(); } catch (e) {
        if (!isRetryable(e) || closed) throw e;
        say(`retry in ${delay}ms: ${snip(e?.message)}`);
        await sleep(delay);
        delay = Math.min(delay * 2, BACKOFF_CAP);
      }
    }
  }

  const reasonOf = (e) => `status ${statusOf(e) ?? '?'}: ${snip(e?.message)}`;

  // A board replaces the one before it, so only the newest queued needs_you op is drawn and the older ones are removed
  // (a bridge that was down would otherwise walk the pin through every old state). A `status` repost among them moves to
  // the newest, written before they go, so a stop in between cannot lose it.
  function queuedOps() {
    const names = outbox.list(dir);
    const boards = names.flatMap((name) => {
      try { const op = outbox.read(dir, name); return op?.op === 'needs_you' ? [{ name, op }] : []; } catch { return []; }
    });
    const newest = boards.pop();
    if (!boards.length) return names;
    if (!newest.op.repost && boards.some((b) => b.op.repost)) {
      const file = path.join(dir, 'outbox', newest.name);
      fs.writeFileSync(`${file}.tmp`, JSON.stringify({ ...newest.op, repost: true }));
      fs.renameSync(`${file}.tmp`, file);
    }
    const old = new Set(boards.map((b) => b.name));
    for (const name of old) outbox.remove(dir, name);
    return names.filter((name) => !old.has(name));
  }

  async function tick() {
    if (busy) return;
    busy = true;
    try {
      try { await withRetry(flushCard); } catch (e) {
        say(`card flush failed: ${snip(e?.message)}`);
        for (const n of pendingCard?.names || []) { try { outbox.moveToFailed(dir, n, reasonOf(e)); } catch { /* already gone */ } }
        pendingCard = null;
      }
      for (const name of queuedOps()) {
        if (closed) break;
        let op;
        try { op = outbox.read(dir, name); } catch (e) {
          outbox.moveToFailed(dir, name, `unparsable: ${snip(e.message)}`); say(`failed ${name}: unparsable`); continue;
        }
        const h = op && handlers[op.op];
        if (!h) { outbox.moveToFailed(dir, name, `invalid op: ${snip(op?.op)}`); say(`failed ${name}: invalid op`); continue; }
        try {
          const r = await withRetry(() => h(op, name));
          if (r !== HELD) outbox.remove(dir, name);
        } catch (e) {
          if (closed && isRetryable(e)) break; // shutting down: leave the file for the next run
          outbox.moveToFailed(dir, name, reasonOf(e));
          say(`failed ${name}: ${snip(reasonOf(e))}`);
        }
      }
      if (desk && !closed && (await deskCards()) > 0 && st.needs_you) { // a new card may resolve a pinned link
        try { await withRetry(() => drawNeedsYou(st.needs_you)); } catch (e) { say(`needs you redraw failed: ${snip(e?.message)}`); }
      }
      await flushRows();
      await flushMsgs({ tick: true });
      liveTick();
    } finally { busy = false; }
  }

  // The engine's card lines, oldest first, each posted at most once: st.card_offset is the feed byte offset after the
  // last card handled. A first run starts at the file's end (no history replay). A card that fails to post for good is
  // logged and skipped; one that fails retryably stops the pass and is posted on a later tick. With no home channel (none
  // in bridge.json, a failed fetch, or the null discord.js returns while the guild is not cached, as before the client is
  // ready) every card waits: the offset stays, one log line says so, and a later tick tries again.
  // An edit card: replace the newest message that showed card.id (components [] when it has
  // no buttons, which clears the old ones). True when edited. False when no message is known or the fetch/edit fails for
  // good (a 4xx): the caller then posts the card as a new message. A retryable failure throws, so the offset stays.
  // A card's payload with its attachments: card.files ([{name, text}]) and the last-hop spill, written under <dir>/tmp/.
  // done() deletes them once the send or edit has settled.
  function cardOut(card) {
    const r = deskLib.render(card);
    const sp = spillOut(String(card.text ?? ''));
    const own = [];
    const files = Array.isArray(card.files) ? card.files : [];
    if (files.length || sp.files.length) fs.mkdirSync(path.join(dir, 'tmp'), { recursive: true });
    for (const f of files) {
      const file = path.join(dir, 'tmp', `${now()}-${crypto.randomBytes(4).toString('hex')}-${path.basename(String(f.name))}`);
      fs.writeFileSync(file, String(f.text));
      own.push({ attachment: file, name: path.basename(String(f.name)) });
    }
    const attach = [...own, ...sp.files];
    return { payload: { ...r, content: sp.content, ...(attach.length ? { files: attach } : {}) }, done() { sp.done(); for (const o of own) { try { fs.unlinkSync(o.attachment); } catch { /* already gone */ } } } };
  }

  async function editShown(ch, card) {
    const ids = Object.keys(st.desk_msgs).filter((k) => st.desk_msgs[k] === card.id);
    if (!ids.length) return false;
    const mid = ids[ids.length - 1]; // newest: desk_msgs keeps insertion order (snowflake keys are not array indices)
    const out = cardOut(card, null);
    try {
      await withRetry(async () => {
        const at = st.desk_chans[mid] ? await client.channels.fetch(st.desk_chans[mid]) : ch;
        const msg = await at.messages.fetch(mid);
        await unarchiving(at, () => msg.edit({ ...out.payload, components: out.payload.components || [] }));
      });
      return true;
    } catch (e) {
      if (isRetryable(e)) throw e;
      return false;
    } finally { out.done(); }
  }

  // fn(channel, thread id or null) where the card belongs: its idea thread (card.thread_key), else home. A thread the
  // bridge does not have, or one found deleted here, sends the card home: a question is never invisible.
  async function atCard(home, card, fn) {
    const key = card.thread_key;
    const id = key ? st.threads[key] : null;
    if (id) {
      try {
        const t = await client.channels.fetch(id);
        return await unarchiving(t, () => fn(t, id));
      } catch (e) {
        if (e?.code !== UNKNOWN_CHANNEL) throw e;
        await ideaGone(key);
      }
    }
    return fn(home, null);
  }

  let noHomeSaid = false;
  async function deskCards() {
    const file = desk.feedFile;
    if (st.card_offset === undefined) {
      let size = 0;
      try { size = fs.statSync(file).size; } catch (e) { if (e.code !== 'ENOENT') return 0; /* else: no feed yet */ }
      st.card_offset = size; save(); return 0;
    }
    const { cards, size } = deskLib.readCards(file, st.card_offset);
    if (size === null) return 0; // not read: the offset stays, a later tick reads on from it
    if (size < st.card_offset) { st.card_offset = 0; save(); return 0; } // the file was replaced: start over from its top
    if (!cards.length) return 0;
    let ch = null; let why = '';
    try { ch = await home(); } catch (e) { why = `: ${snip(e?.message)}`; }
    if (!ch) {
      if (!noHomeSaid) { noHomeSaid = true; say(`desk cards wait: no home channel yet${why}`); }
      return 0;
    }
    noHomeSaid = false;
    let posted = 0; // cards posted or edited in this pass
    for (const { card, end } of cards) {
      if (closed) return posted;
      try {
        if (card.react && card.react_to) {
          await atCard(ch, card, async (at) => (await at.messages.fetch(String(card.react_to))).react(String(card.react)));
        } else if (card.edit === true && await editShown(ch, card)) {
          posted += 1; // the message that showed this card now shows the new text: nothing posted, no ping
        } else {
          const out = cardOut(card, cfg().user);
          let msg; let thread;
          try { [msg, thread] = await withRetry(() => atCard(ch, card, async (at, id) => [await sendOwn(at, out.payload, 'engine'), id])); } finally { out.done(); }
          st.desk_msgs[String(msg.id)] = card.id; trim(st.desk_msgs, DIALOGS_KEEP);
          if (thread) st.desk_chans[String(msg.id)] = thread;
          for (const mid of Object.keys(st.desk_chans)) if (!st.desk_msgs[mid]) delete st.desk_chans[mid];
          posted += 1;
        }
        say(`desk card ${card.id} ${card.type}`);
      } catch (e) {
        if (isRetryable(e)) { say(`desk card ${card.id} later: ${snip(e?.message)}`); return posted; }
        say(`desk card ${card.id} dropped: ${snip(reasonOf(e))}`);
      }
      st.card_offset = end; save();
    }
    return posted;
  }

  // Night watch (spec 2026-11-23-night-watch-design.md §5): project mode only, called every watch.CHECK_MS by main().
  // State in <dir>/watch-state.json, so a bridge restart neither repeats a down post nor forgets one.
  let watching = false;
  async function watchTick() {
    if (ops || closed || watching) return null;
    watching = true;
    try {
      const file = path.join(dir, 'watch-state.json');
      const { next, text } = watch.decide(readJson(file, null), watch.readHeartbeat(heartbeat), path.basename(dir), now());
      if (text) {
        const c = cfg();
        const down = text.startsWith('⚠️');
        const content = down && c.user ? `<@${c.user}> ${text}` : text;
        await withRetry(async () => sendOwn(await home(), { content, allowedMentions: down && c.user ? { users: [String(c.user)] } : { parse: [] } }, 'bridge'));
        say(`watch ${snip(text)}`);
      }
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(next));
      fs.renameSync(`${file}.tmp`, file);
      return text;
    } finally { watching = false; }
  }

  // Slash commands: once per connection, in the guild of the home channel. Failure is logged only.
  let registered = false;
  async function register(ch) {
    if (registered || !ch?.guildId) return;
    registered = true;
    try { await client.application.commands.set(commands.payload(ops, path.basename(dir)), ch.guildId); say('commands registered'); } catch (e) {
      registered = false;
      say(`commands registration failed: ${snip(e?.message)}`);
    }
  }

  // Catch-up after a reconnect: home-channel messages sent while the gateway was down are handled as live ones; the
  // lead's free text also becomes one `missed` event. One catch-up at a time; `missed_sent` makes a repeat write nothing.
  const MISSED_FETCH = 50;
  const MISSED_MAX_AGE_MS = 24 * 3600 * 1000;
  const snowflake = (ms) => String((BigInt(ms) - 1420070400000n) << 22n); // a Discord snowflake for a time
  const seen = new Set(); // ids onMessage has handled (the newest 200): a message delivered live during a catch-up is not caught up again
  let catching = null;
  let lastMissedTs = 0;
  // The gap cursor moves only after a message is fully handled (for the lead: its event is written).
  function advance(id) { if (st.gap_after && newer(id, st.gap_after)) { st.gap_after = String(id); save(); } }
  function catchUp(snapshot) {
    if (catching) return catching;
    if (ops || !st.gap_after) return Promise.resolve();
    catching = (async () => {
      try {
        const ch = await home();
        const floor = snowflake(now() - MISSED_MAX_AGE_MS); // ids older than 24 h are skipped anyway: do not let 50 of them fill the page
        const after = newer(floor, st.gap_after) ? floor : st.gap_after;
        const got = [...(await ch.messages.fetch({ after, limit: MISSED_FETCH })).values()]
          .sort((a, b) => (newer(a.id, b.id) ? 1 : -1));
        let lead = 0; let old = 0;
        for (const m of got) {
          if (seen.has(String(m.id))) continue; // delivered live while the fetch was pending
          if (newer(m.id, snapshot)) continue; // live traffic after the reconnect handles it
          if (now() - Number(m.createdTimestamp) > MISSED_MAX_AGE_MS) { old++; advance(m.id); continue; }
          const forLead = leadsText(m) && !st.missed_sent.includes(String(m.id)); // before onMessage: it may disarm a reply
          await onMessage(m);
          if (!forLead) { advance(m.id); continue; }
          const created = Number.isFinite(m.createdTimestamp) ? new Date(m.createdTimestamp).toISOString() : new Date(now()).toISOString();
          lastMissedTs = Math.max(now(), lastMissedTs + 1); // events sort by file name (ts first): two in one millisecond keep id order
          writeEvent({ type: 'missed', text: String(m.content).trim().slice(0, 4000), message_id: String(m.id), channel_id: String(m.channel?.id ?? m.channelId), user: String(m.author.id), created, ts: lastMissedTs });
          st.missed_sent.push(String(m.id)); st.missed_sent.splice(0, Math.max(0, st.missed_sent.length - DIALOGS_KEEP)); save();
          lead++;
          advance(m.id);
        }
        delete st.gap_after; save(); // finished without error: the gap is closed (a fetch error leaves it for the next onReady)
        say(`catch-up: ${got.length} fetched, ${lead} to the lead, ${old} too old${got.length >= MISSED_FETCH ? ', cap hit' : ''}`);
      } catch (e) { say(`catch-up failed: ${snip(e?.message)}`); } finally { catching = null; }
    })();
    return catching;
  }

  async function onReady() {
    const snapshot = snowflake(now()); // a Discord snowflake for now: later ids are live traffic's
    markIdeaGaps();
    if (!st.gap_after && st.home_last_id) { st.gap_after = st.home_last_id; save(); } // the gap starts at the last id seen before this reconnect; live traffic moves home_last_id, not this
    let ch = null;
    try { ch = await home(); } catch (e) { say(`ready: home channel fetch failed: ${snip(e?.message)}`); }
    st.connected = true; save();
    await register(ch);
    if (ch && !st.needs_you_msg) await dropOldCard(ch); // a project with no engine gets no board draw to do it
    try { applyPresence(); } catch (e) { say(`presence failed: ${snip(e?.message)}`); }
    say('connected');
    await catchUp(snapshot);
    await catchUpIdeas();
  }

  function onDisconnect() { registered = false; st.connected = false; save(); say('disconnected'); }

  // access.json is re-read on every click/reaction; missing or unreadable means nobody.
  function allowFrom() {
    const a = readJson(path.join(dir, 'access.json'), null)?.allowFrom;
    return new Set(Array.isArray(a) ? a.map(String) : []);
  }

  // views.json: the ops dir's own, or from a project dir the sibling _ops dir's.
  const views = () => {
    const v = readJson(ops ? path.join(dir, 'views.json') : path.join(path.dirname(dir), '_ops', 'views.json'), null);
    return v && typeof v === 'object' ? v : null;
  };

  // The ops bot's allowlist (a project bot only): who may act on a project that is not its own.
  const opsAllow = () => {
    const a = readJson(path.join(path.dirname(dir), '_ops', 'access.json'), null)?.allowFrom;
    return new Set(Array.isArray(a) ? a.map(String) : []);
  };

  function writeEvent(ev) {
    const evDir = path.join(dir, 'events');
    fs.mkdirSync(evDir, { recursive: true });
    const name = `${ev.ts}-${crypto.randomBytes(4).toString('hex')}.json`;
    fs.writeFileSync(path.join(evDir, `${name}.tmp`), JSON.stringify(ev));
    fs.renameSync(path.join(evDir, `${name}.tmp`), path.join(evDir, name));
  }

  const EPHEMERAL = 64;
  const isEphemeral = (i) => { const f = i.message?.flags; return typeof f === 'number' ? (f & EPHEMERAL) !== 0 : !!f?.has?.(EPHEMERAL); };
  const NO_MENTIONS = { parse: [] };
  // Ephemeral answer to a click: a new reply, or an update of the ephemeral message the click came from.
  // files: [{name, text}], written under <dir>/tmp/ and attached under their name; deleted once the reply settles.
  async function answer(i, content, components, files = []) {
    const sp = spillOut(content, REPLY_MAX);
    const own = [];
    if (files.length) fs.mkdirSync(path.join(dir, 'tmp'), { recursive: true });
    for (const f of files) {
      const file = path.join(dir, 'tmp', `${now()}-${crypto.randomBytes(4).toString('hex')}-${path.basename(f.name)}`);
      fs.writeFileSync(file, String(f.text));
      own.push({ attachment: file, name: path.basename(f.name) });
    }
    const attach = [...own, ...sp.files];
    const body = { content: sp.content, allowedMentions: NO_MENTIONS, ...(components ? { components } : {}), ...(attach.length ? { files: attach } : {}) };
    try {
      if (isEphemeral(i)) await i.update({ ...body, components: components || [] });
      else await i.reply({ ...body, flags: EPHEMERAL });
      logged('bridge', body);
    } catch (e) { say(`reply failed: ${snip(e?.message)}`); } finally { sp.done(); for (const o of own) { try { fs.unlinkSync(o.attachment); } catch { /* already gone */ } } }
  }

  const fence = commands.fence;

  function filesPage(key, page, data) {
    const files = data?.evidence?.[key]?.files;
    if (!Array.isArray(files) || !files.length) return { content: 'No file list for this approval.' };
    const pages = Math.ceil(files.length / FILES_PAGE);
    const p = Math.min(Math.max(page, 0), pages - 1);
    const body = files.slice(p * FILES_PAGE, (p + 1) * FILES_PAGE).map((f) => `${f.path} +${f.add} -${f.del}`).join('\n');
    const btns = [];
    if (p > 0) btns.push({ type: 2, style: 2, label: 'Prev', custom_id: `ab:ops:files:${key}:${p - 1}` });
    if (p < pages - 1) btns.push({ type: 2, style: 2, label: 'Next', custom_id: `ab:ops:files:${key}:${p + 1}` });
    return { content: `${body}\npage ${p + 1}/${pages}`, components: btns.length ? [{ type: 1, components: btns }] : [] };
  }

  // ab:ops:* clicks in ops mode. Read-only buttons are answered here from views.json; actions become click events.
  async function onOpsInteraction(i, id) {
    const user = String(i.user?.id);
    const ev = (e) => writeEvent({ ...e, user, ts: now() });
    const read = (what) => { ev({ type: 'read', what }); say(`read ${snip(what)}`); };
    let m;
    if (id === 'ab:ops:inbox' || (m = /^ab:ops:files:([^:]+):(\d+)$/.exec(id)) || (m = /^ab:ops:diff:([^:]+)$/.exec(id))) {
      const data = views();
      if (!data || typeof data !== 'object') { await answer(i, 'Board data not available yet.'); read(id); return; }
      if (id === 'ab:ops:inbox') { const r = commands.inboxText(data); await answer(i, r.content, undefined, r.files); }
      else if (id.startsWith('ab:ops:files:')) { const r = filesPage(m[1], Number(m[2]), data); await answer(i, r.content, r.components); }
      else {
        const ev0 = data.evidence?.[m[1]];
        const want = String(i.values?.[0] ?? '');
        const file = ev0?.files?.find((f) => String(f.path).slice(0, 100) === want);
        const d = ev0?.diffs?.[file ? file.path : want];
        await answer(i, typeof d === 'string' ? `\`\`\`diff\n${fence(d)}\n\`\`\`` : `No diff stored for ${cut(want, 200)}.`);
      }
      read(id);
      return;
    }
    if ((m = /^ab:ops:spec:([^:]+)$/.exec(id))) {
      const data = views();
      if (!data || typeof data !== 'object') { await answer(i, 'Board data not available yet.'); read(id); return; }
      const want = String(i.values?.[0] ?? '');
      const spec = (Array.isArray(data.specs?.[m[1]]) ? data.specs[m[1]] : []).find((x) => String(x?.key) === want);
      await answer(i, spec ? cut(String(spec.summary ?? ''), REPLY_MAX) : 'that spec is no longer in the queue');
      read(id);
      return;
    }
    if (id === 'ab:ops:pause-all') {
      await answer(i, 'Pause every running queue?', [{ type: 1, components: [
        { type: 2, style: 4, label: 'Confirm pause all', custom_id: `ab:ops:pause-all-confirm:${now()}` },
      ] }]);
      read(id);
      return;
    }
    if (id.startsWith('ab:ops:pause-all-confirm:') || id === 'ab:ops:resume-all') await answer(i, 'Sent.', []);
    else { try { await i.deferUpdate(); } catch (e) { say(`ack failed: ${snip(e?.message)}`); } }
    ev({ type: 'click', custom_id: id, message_id: i.message?.id, channel_id: i.channelId });
    say(`event ${snip(id)}`);
  }

  // A plain {type:2,...} button of the clicked message's rows, from a discord.js component or a plain object.
  const rowsOf = (i) => (i.message?.components || []).map((r) => {
    const j = typeof r.toJSON === 'function' ? r.toJSON() : r;
    return { ...j, components: (j.components || []).map((c) => (typeof c.toJSON === 'function' ? c.toJSON() : { ...c })) };
  });

  // ab:dlg:* clicks. A style-4 option asks for confirmation; toggles flip in place; submit carries the picks;
  // reply arms the message for one reply. Everything else is deferred and written as a click event.
  async function onDialogInteraction(i, id, m) {
    const [, key, togNum, num, confirm, word] = m;
    const isToggle = togNum !== undefined;
    const user = String(i.user?.id);
    const ts = now();
    if (word === 'reply') {
      const mid = String(i.message?.id);
      st.reply_armed[mid] = key;
      trim(st.reply_armed, DIALOGS_KEEP);
      save();
      await answer(i, 'Reply to that message with your answer.');
      say(`reply armed ${snip(key)}`);
      return;
    }
    if (isToggle && !confirm) {
      const rows = rowsOf(i);
      for (const r of rows) for (const c of r.components) {
        if (c.custom_id === id) c.style = c.style === 3 ? 2 : 3;
      }
      const now1 = rows.flatMap((r) => r.components).find((c) => c.custom_id === id);
      say(`toggle ${snip(id)} ${JSON.stringify(snip(now1?.label))} -> ${now1?.style}`);
      try { await i.update({ components: rows }); } catch (e) { say(`update failed: ${snip(e?.message)}`); }
      return;
    }
    if (num !== undefined && confirm === 'cancel') { await answer(i, 'Cancelled.', []); return; }
    if (num !== undefined && confirm === 'confirm') {
      await answer(i, 'Sent.', []);
      writeEvent({ type: 'click', custom_id: id, user, message_id: i.message?.id, channel_id: i.channelId, ts });
      say(`event ${snip(id)}`);
      return;
    }
    // Permanent = the stored button's style 4, read from the clicked message's rows; the click's own component is the
    // fallback; when neither says, fail closed (ask for the confirm step).
    const stored = rowsOf(i).flatMap((r) => r.components).find((c) => c.custom_id === id);
    const style = stored?.style ?? i.component?.style;
    if (num !== undefined && (style === undefined || style === 4)) {
      const label = String(stored?.label ?? i.component?.label ?? 'this option').replace(/^\d+\. /, '');
      await answer(i, `this allows ${label} from now on`, [{ type: 1, components: [
        { type: 2, style: 4, label: 'Confirm', custom_id: `${id}:confirm` },
        { type: 2, style: 2, label: 'Cancel', custom_id: `${id}:cancel` },
      ] }]);
      return;
    }
    try { await i.deferUpdate(); } catch (e) { say(`ack failed: ${snip(e?.message)}`); }
    const ev = { type: 'click', custom_id: id, user, message_id: i.message?.id, channel_id: i.channelId, ts };
    if (word === 'submit') {
      ev.picks = rowsOf(i).flatMap((r) => r.components)
        .filter((c) => c.style === 3 && /:t[0-9]{1,2}$/.test(String(c.custom_id)))
        .map((c) => Number(/:t([0-9]{1,2})$/.exec(c.custom_id)[1])).sort((a, b) => a - b);
      const states = rowsOf(i).flatMap((r) => r.components).filter((c) => /:t[0-9]{1,2}$/.test(String(c.custom_id)))
        .map((c) => `t${/:t([0-9]{1,2})$/.exec(c.custom_id)[1]} ${JSON.stringify(snip(c.label))} ${c.style}`);
      say(`submit ${snip(key)} picks ${JSON.stringify(ev.picks)} buttons ${states.join(', ')}`);
    }
    writeEvent(ev);
    say(`event ${snip(id)}`);
  }

  // `source: <url> [name]` by an allowlisted user outside the home channel (a home-channel message is the lead's): one
  // source event with the text as typed. Only the scout's own project bot forwards it; liveness tracking is untouched.
  function onSourceMessage(msg) {
    if (ops || path.basename(dir) !== commands.SOURCE_PROJECT) return;
    const text = String(msg.content ?? '').trim();
    const channel = String(msg.channel?.id ?? msg.channelId ?? '');
    if (!SOURCE_RE.test(text) || !channel || channel === cfg().channel) return;
    const uid = String(msg.author?.id);
    if (!allowFrom().has(uid)) return;
    writeEvent({ type: 'source', via: 'message', text: text.slice(0, SOURCE_TEXT_MAX), message_id: String(msg.id), channel_id: channel, user: uid, ts: now() });
    say(`source request ${snip(msg.id)}`);
  }

  // The desk (TC_DESK on): a home-channel message from an allowlisted user is one engine inbox row (source user), its
  // Discord message id the row's source id, so a repeated delivery is one row. Anyone else's message writes nothing.
  let downAt = -Infinity;
  // A stopped engine is not started here: the user is asked, and only the latest prompt (st.desk_start) can start it.
  async function engineDown() {
    if (now() - downAt < 60000) return; // one prompt a minute
    downAt = now();
    const nonce = crypto.randomBytes(6).toString('hex');
    const prev = st.desk_start;
    st.desk_start = { nonce, at: now() }; save(); // before the send: a tap can arrive before send() resolves
    try { await sendOwn(await home(), deskLib.startPrompt(nonce), 'bridge'); } catch (e) {
      say(`desk notice failed: ${snip(e?.message)}`);
      if (st.desk_start?.nonce === nonce) { st.desk_start = prev; save(); } // the prompt still on screen stays live
    }
  }
  // A tap on that prompt. The nonce is cleared before any await, so one prompt starts the engine at most once; the tap is
  // answered before desk.start(), which blocks for longer than Discord waits for an answer.
  async function onDeskStart(i, nonce, choice) {
    const p = st.desk_start;
    if (!desk || p?.nonce !== nonce || now() - p.at >= START_TTL_MS) { await answer(i, 'this prompt has expired'); return; }
    st.desk_start = null; save();
    const spills = [];
    const edit = (content) => { const sp = spillOut(content, REPLY_MAX); spills.push(sp); return { content: sp.content, allowedMentions: NO_MENTIONS, components: [], ...(sp.files.length ? { files: sp.files } : {}) }; };
    let acked = false; // an unanswered click has no reply to edit: a failed start then goes to the home channel
    try { const ack = edit(choice === 'start' ? 'starting the engine' : 'left stopped; your message is queued for when it starts'); await i.update(ack); acked = true; logged('bridge', ack); } catch (e) { say(`ack failed: ${snip(e?.message)}`); }
    say(`desk start prompt: ${choice}`);
    try {
      if (choice === 'start') await startDesk();
    } finally { for (const sp of spills) sp.done(); }
    async function startDesk() {
    try { await desk.start(); say('desk: engine start asked'); } catch (e) {
      say(`desk: engine start failed: ${snip(e?.message)}`);
      const line = edit(`engine start failed: ${String(e?.message).replace(/\s+/g, ' ')}`);
      try {
        if (acked) { await i.editReply(line); logged('bridge', line); }
        else await sendOwn(await home(), { content: line.content, allowedMentions: NO_MENTIONS }, 'bridge');
      } catch (err) { say(`reply failed: ${snip(err?.message)}`); }
    }
    }
  }
  // A row that could not be written is gone, so the sender is told in the home channel; failed() runs first.
  // prompt: whether the row is the desk's to act on, so a stopped engine is worth asking about.
  async function deskAdd(row, { prompt = true, failed = () => {} } = {}) {
    let r;
    try { r = await desk.add(row); } catch (e) {
      say(`desk: inbox-add failed: ${snip(e?.message)}`);
      failed();
      try { await sendOwn(await home(), { content: "couldn't take that; try again", allowedMentions: { parse: [] } }, 'bridge'); } catch (err) { say(`desk notice failed: ${snip(err?.message)}`); }
      return;
    }
    if (prompt && !r.running) await engineDown();
  }
  // The desk's: a command word or a reply to a desk card. Any other text is the resident lead's. No spec ids here, so a
  // match() error (a command word whose argument names no known spec) is still a command word.
  const deskOwns = (text, ref) => (ref && st.desk_msgs[ref] ? true : deskMatch.match(text, { specs: [], replyCard: null }) !== null);
  // The resident lead's free text: an allowlisted user's plain, non-empty message that is no armed-dialog reply and, with
  // the desk on, no desk command or reply to a desk card.
  function leadsText(msg) {
    if (!msg || msg.author?.bot || !allowFrom().has(String(msg.author?.id)) || !isPlain(msg)) return false;
    const text = String(msg.content ?? '').trim();
    const ref = msg.reference?.messageId;
    if (!text || (ref && Object.hasOwn(st.reply_armed, ref))) return false;
    return !(desk && deskOwns(text, ref));
  }
  async function onDeskMessage(msg) {
    const uid = String(msg.author?.id);
    if (!allowFrom().has(uid) || !isPlain(msg)) return; // a system message's content is not the user's ask ("thread created": the thread's name)
    const text = String(msg.content ?? '').trim().slice(0, 4000);
    if (!text) return;
    const mine = () => L.target?.id === String(msg.id); // a newer message may be the target by the time the add ends
    const ref = msg.reference?.messageId;
    const card = ref && st.desk_msgs[ref] ? st.desk_msgs[ref] : null;
    const isCmd = deskOwns(text, ref);
    if (isCmd && mine()) { L.target.desk = true; save(); } // before any await: liveTick sees whose it is
    await deskAdd({ source: 'user', source_id: String(msg.id), payload: { text, message_id: String(msg.id), author_id: uid, reply_card: card } },
      { prompt: isCmd, failed: () => { if (mine()) { delete L.target.desk; save(); } } }); // not taken: the lead-down mark applies again
    say(`desk message ${snip(msg.id)}`);
  }
  const isHome = (msg) => !ops && String(msg.channel?.id ?? msg.channelId ?? '') === String(cfg().channel ?? '');

  // The mark behind the board's "Done since you last wrote": st.user_seen_at, epoch seconds, never moving backwards.
  // Delivery semantics: the value is a max, so a repeated, caught-up or out-of-order delivery is harmless.
  function markSeen(ms) {
    const ts = (Number.isFinite(ms) ? ms : now()) / 1000;
    if (ts <= (st.user_seen_at ?? 0)) return;
    st.user_seen_at = ts; save();
  }
  // A desk command by match() and a read-only word. match() alone cannot do it: with no spec ids it answers `why <spec>`
  // with an error, not an action. Free text that only starts with such a word ("status of the build?") is null there.
  const readOnly = (text) => deskMatch.match(text, { specs: [], replyCard: null }) !== null && READ_ONLY.has(text.split(/\s+/)[0].toLowerCase());
  // An allowlisted user's own message in the home channel or one of its threads.
  function noteSeen(msg) {
    if (!desk || ops || !allowFrom().has(String(msg.author?.id)) || !isPlain(msg)) return;
    if (!isHome(msg) && !(cfg().channel && msg.channel?.parentId === cfg().channel)) return;
    const text = String(msg.content ?? '').trim();
    if (text && !readOnly(text)) markSeen(msg.createdTimestamp);
  }

  // A reply to an armed dialog message by an allowlisted user becomes one reply event; the message is disarmed.
  async function onMessage(msg) {
    if (msg?.id !== undefined) { seen.add(String(msg.id)); if (seen.size > DIALOGS_KEEP) seen.delete(seen.values().next().value); }
    track(msg);
    if (!msg || msg.author?.bot) return;
    noteSeen(msg); // here, before the routing: thread text goes to onSourceMessage, an armed reply returns below
    const ref = msg.reference?.messageId;
    if (!ref || !Object.hasOwn(st.reply_armed, ref)) {
      const key = desk && !ops ? idea.keyOf(st, msg.channel?.id ?? msg.channelId) : null; // a message of an idea thread: the engine's, never a home command, `source:` or `missed`
      if (key) return ideaIntake(key, msg);
      return desk && isHome(msg) ? onDeskMessage(msg) : onSourceMessage(msg);
    }
    const uid = String(msg.author?.id);
    if (!allowFrom().has(uid)) return;
    const text = String(msg.content ?? '').trim().slice(0, REPLY_TEXT_MAX);
    if (!text) return;
    const key = st.reply_armed[ref];
    writeEvent({ type: 'reply', key, text, user: uid, message_id: String(ref), ts: now() });
    delete st.reply_armed[ref]; save();
    say(`reply ${snip(key)}`);
  }

  async function onInteraction(i) {
    if (await commands.handle(i, ctx)) return;
    const id = i?.customId;
    if (typeof id !== 'string' || !id.startsWith('ab:')) return;
    const qTap = desk && !ops && deskLib.QTAP_RE.test(id);
    const deskTap = desk && !ops && (deskLib.TAP_RE.test(id) || qTap);
    const ideaStart = id === IDEA_START;
    const startTap = deskLib.START_RE.exec(id); // matched with no desk too: a leftover prompt is never an event
    // desk cards live in the home channel and in idea threads; the bridge's own Start prompt at home only
    const cardPlace = isHome(i) || (deskTap && idea.keyOf(st, i.channelId) !== null);
    if (!allowFrom().has(String(i.user?.id)) || (deskTap && !cardPlace) || (startTap && !isHome(i))) {
      try { const no = { content: 'Not authorized.', flags: 64 }; await i.reply(no); logged('bridge', no); } catch (e) { say(`reply failed: ${snip(e?.message)}`); }
      say(`click ${snip(id)}: not authorized`);
      if (ops && id.startsWith('ab:ops:')) writeEvent({ type: 'rejected', what: id, user: String(i.user?.id), ts: now() });
      return;
    }
    if (ideaStart) return onIdeaStart(i);
    if (startTap) return onDeskStart(i, startTap[1], startTap[2]);
    if (deskTap) { // a desk card's button: one engine inbox row (source button), keyed by the interaction id
      markSeen(i.createdTimestamp);
      try { await i.deferUpdate(); } catch (e) { say(`ack failed: ${snip(e?.message)}`); }
      // a q tap needs no engine: the board's question tick drains it (engine question tick)
      await deskAdd({ source: 'button', source_id: String(i.id), payload: { custom_id: id, message_id: String(i.message?.id ?? ''), author_id: String(i.user?.id) } }, { prompt: !qTap });
      say(`desk tap ${snip(id)}`);
      return;
    }
    const dm = DLG_RE.exec(id);
    if (dm) return onDialogInteraction(i, id, dm);
    if (ops && id.startsWith('ab:ops:')) return onOpsInteraction(i, id);
    try { await i.deferUpdate(); } catch (e) { say(`ack failed: ${snip(e?.message)}`); }
    const ts = now();
    const base = { user: i.user?.id, message_id: i.message?.id, ts };
    const m = /^ab:perm:(.+):(allow|deny)$/.exec(id);
    if (m) writeEvent({ type: 'perm', key: m[1], choice: m[2], ...base });
    else writeEvent({ type: 'click', custom_id: id, user: base.user, message_id: base.message_id, channel_id: i.channelId, ts });
    if (!m && base.message_id && /^ab:scout:(reject|revise):/.test(id)) { st.reply_armed[base.message_id] = id; trim(st.reply_armed, DIALOGS_KEEP); save(); }   // the digest's reply carries the reason or note
    say(`event ${snip(id)}`);
  }

  // ❓ by an allowlisted user on a home-channel message: one status line from lead-state.json, then the ❓ is removed.
  // The reply op is enqueued first so the line posts even when the removal fails. A repeat of (message, user) within 10 s is dropped.
  const asked = new Map();
  async function onAsk(reaction, user) {
    let msg = reaction.message;
    if (msg?.partial) msg = await msg.fetch();
    if (!msg || msg.channel?.id !== cfg().channel) return;
    const t = now();
    for (const [k, at] of asked) if (t - at > 60000) asked.delete(k);
    const key = `${msg.id}:${user.id}`;
    if (t - (asked.get(key) ?? -Infinity) < LIVE_MS) return;
    asked.set(key, t);
    enqueue({ op: 'liveness_reply', text: liveness.replyLine(liveness.readState(path.join(dir, 'lead-state.json')), t) });
    enqueue({ op: 'liveness', message_id: String(msg.id), add: null, remove: null, unreact: { emoji: '❓', user: String(user.id) } });
    say(`ask ${snip(msg.id)}`);
  }

  let reactSeq = 0; // a reaction has no id of its own: its row is keyed by the time it came in (shorter than any snowflake)
  async function onReaction(reaction, user) {
    if (reaction?.partial) reaction = await reaction.fetch();
    if (user?.partial) user = await user.fetch();
    if (!user || user.bot || !allowFrom().has(String(user.id))) return;
    const emoji = String(reaction.emoji?.name ?? '').replace(/\uFE0F/g, '');
    if (!ops && emoji === '❓') return onAsk(reaction, user);
    if (!ops && emoji === '✅') { // a pending scout source prompt, in whatever channel it is: the board adds the source
      const prompts = readJson(path.join(dir, SCOUT_PROMPTS), null);
      const mid = String(reaction.message?.id ?? '');
      if (mid && prompts && typeof prompts === 'object' && !Array.isArray(prompts) && Object.hasOwn(prompts, mid)) {
        const channel = String(reaction.message?.channel?.id ?? reaction.message?.channelId ?? prompts[mid]);
        writeEvent({ type: 'react', emoji, message_id: mid, channel_id: channel, scout: true, user: String(user.id), ts: now() });
        say(`react ${emoji} scout prompt ${snip(mid)}`);
        return;
      }
    }
    if (!REACT_EMOJI.has(emoji)) return;
    let msg = reaction.message;
    if (msg?.partial) msg = await msg.fetch();
    if (!msg || msg.author?.id !== client.user?.id) return;
    const home = cfg().channel;
    if (!home || (msg.channel?.id !== home && msg.channel?.parentId !== home)) return;
    const command = desk && !ops ? DESK_REACT[emoji] : undefined;
    if (command) { // a desk row, answered by the engine's Confirm card
      let taken = true;
      await deskAdd({ source: 'user', source_id: String(now() * 100 + (reactSeq++ % 100)), payload: { text: command, reaction: true, message_id: String(msg.id), author_id: String(user.id) } },
        { failed: () => { taken = false; } });
      say(`react ${emoji} desk`);
      if (!taken) return;
    } else {
      const excerpt = String(msg.content ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
      writeEvent({ type: 'react', emoji: emoji === '▶' || emoji === '⏭' ? `${emoji}\uFE0F` : emoji, message_id: msg.id, excerpt, user: String(user.id), ts: now() });
      say(`react ${emoji}`);
    }
    if (!msg.reactions?.cache?.get('👀')?.me) {
      try { await msg.react('👀'); } catch (e) { say(`react failed: ${snip(e?.message)}`); }
    }
  }

  // Wire the client: components, reactions and messages (replies to armed dialogs).
  function attach() {
    client.on('interactionCreate', (i) => { onInteraction(i).catch((e) => say(`interaction: ${snip(e?.message)}`)); });
    client.on('messageCreate', (m) => { onMessage(m).catch((e) => say(`message: ${snip(e?.message)}`)); });
    client.on('messageReactionAdd', (r, u) => { onReaction(r, u).catch((e) => say(`reaction: ${snip(e?.message)}`)); });
    const ready = () => { onReady().catch(() => {}); };
    client.on('clientReady', ready);
    client.on('ready', ready);
    client.on('shardReady', ready);
    client.on('shardResume', ready);
    client.on('shardDisconnect', onDisconnect);
    client.on('threadDelete', (t) => {
      const key = idea.keyOf(st, t?.id);
      if (key) ideaGone(key).catch((e) => say(`thread delete: ${snip(e?.message)}`));
    });
    client.on('error', (e) => say(`client error: ${snip(e?.message)}`));
  }

  function close() { closed = true; }

  // At start: the list the lead's plugin reads is rebuilt from the state.
  if (!ops) { try { idea.write(dir, st.threads); } catch (e) { say(`idea-threads.json not written: ${snip(e?.message)}`); } }

  // /new-project's pasted token (the host bridge only): a one-shot mode-600 file under <state>/discord/_shared/np-token/, never
  // an event or a log line.
  // Returns the file's base name; the board reads it, pipes it into tmux-ctl discord token and deletes it.
  const tokenDir = path.join(path.dirname(dir), '_shared', 'np-token');
  function writeTokenFile(tok) {
    if (!isHost) throw new Error('token files need the agent-board bridge');
    fs.mkdirSync(tokenDir, { recursive: true, mode: 0o700 });
    fs.chmodSync(tokenDir, 0o700);
    const name = `${now()}-${crypto.randomBytes(4).toString('hex')}.tok`;
    fs.writeFileSync(path.join(tokenDir, name), tok, { mode: 0o600, flag: 'wx' });
    return name;
  }
  const dropTokenFile = (name) => { try { fs.rmSync(path.join(tokenDir, path.basename(String(name))), { force: true }); } catch { /* gone */ } };

  // /source: remember the interaction's reply (kept on disk, unlike the interaction itself), so the board's later
  // `edit` op with key scout-src:<message id> changes that message in place.
  const notePrompt = (mid, channel) => { st.source_prompts[`scout-src:${mid}`] = { id: String(mid), channel: String(channel) }; trim(st.source_prompts, PROMPTS_KEEP); save(); };

  const ctx = { dir, ops, notePrompt, homeChannel: () => (ops ? null : cfg().channel), writeTokenFile, dropTokenFile, opsAllow, views, allowFrom, writeEvent, now, say, snip, answer, fence, keep, logged, NO_MENTIONS };
  return { ctx, tick, watchTick, onInteraction, onReaction, onMessage, onReady, onDisconnect, attach, close, TICK_MS };
}

function main() {
  const dir = process.argv[2];
  if (!dir) { console.error('usage: node bridge.js <dir> [--ops]'); process.exit(2); }
  fs.mkdirSync(dir, { recursive: true });
  const token = readToken(dir);
  if (!token) { console.error('no DISCORD_BOT_TOKEN in <dir>/.env'); process.exit(2); }

  const scrub = (m) => String(m ?? '').split(token).join('***').replace(/\s+/g, ' ').slice(0, BODY_MAX);
  const logFile = path.join(dir, 'bridge.log');
  const log = (line) => { try { fs.appendFileSync(logFile, `${new Date().toISOString()} ${line}\n`); } catch { /* log is best effort */ } };
  const pidFile = path.join(dir, 'bridge.pid');
  fs.writeFileSync(pidFile, String(process.pid));
  let timer;
  let bridge;
  const cleanup = () => { try { fs.rmSync(pidFile, { force: true }); } catch { /* gone */ } };
  process.on('exit', cleanup);
  for (const sig of ['SIGTERM', 'SIGINT']) {
    process.on(sig, () => { clearInterval(timer); bridge?.close(); try { stateLib.write(dir, { ...stateLib.read(dir), connected: false }); } catch { /* ok */ } process.exit(0); });
  }

  const { Client, GatewayIntentBits: I, Partials } = require('discord.js');
  const client = new Client({
    intents: [I.Guilds, I.GuildMessages, I.GuildMessageReactions, I.DirectMessages, I.DirectMessageReactions, I.MessageContent],
    partials: [Partials.Message, Partials.Channel, Partials.Reaction, Partials.User],
  });
  const isOps = process.argv.includes('--ops');
  const desk = !isOps && process.env.TC_DESK !== '0' ? deskLib.real({ dir, tmuxCtl: process.env.TC_TMUX_CTL || path.resolve(__dirname, '../../bin/tmux-ctl') }) : null;
  bridge = createBridge({ dir, client, ops: isOps, log, desk });
  bridge.attach();
  timer = setInterval(() => { bridge.tick().catch((e) => log(`tick error: ${scrub(e?.message)}`)); }, TICK_MS);
  setInterval(() => { bridge.watchTick().catch((e) => log(`watch error: ${scrub(e?.message)}`)); }, watch.CHECK_MS);
  client.login(token).catch((e) => { log(`login failed: ${scrub(e?.message)}`); process.exit(1); });
}

module.exports = { createBridge, readToken, DLG_RE, fetchBytes };
if (require.main === module) main();
