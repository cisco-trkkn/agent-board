'use strict';
// Every bridge test requires this file first-hand: the sent-text log of a test never lands in the real state dir.
process.env.AB_SENT_LOG = require('node:path').join(require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'dbb-sent-')), 'sent.jsonl');
// Fake discord.js client for tests: records every call in calls[], injects failures.
const { EventEmitter } = require('node:events');

// One reaction cache entry: .me (the bot's own), .emoji.name, users.remove(userId) records 'unreact' through rec and clears .me for the bot.
function reactionEntry(cache, e, msgId, botId, rec, me = true) {
  const entry = { emoji: { name: e }, me, users: { remove: async (u) => {
    rec('unreact', msgId, { emoji: e, user: u });
    if (String(u) === botId) entry.me = false;
    if (!entry.me) cache.delete(e);
  } } };
  cache.set(e, entry);
  return entry;
}

class FakeClient extends EventEmitter {
  constructor({ guildId = 'G1' } = {}) {
    super();
    this.guildId = guildId;
    this.calls = [];
    this.failures = {};
    this.seq = 0;
    this.chans = new Map();
    this.messages = new Map();
    this.presences = [];
    this.presenceError = null;
    this.user = { id: 'BOT', setPresence: (p) => { this.presences.push(p); if (this.presenceError) throw this.presenceError; return {}; } };
    this.channels = { fetch: (id) => this._fetchChannel(id) };
    this.application = { commands: { set: async (payload, guildId) => { this._record('setCommands', guildId, payload); this._maybeFail('setCommands'); return payload; } } };
    // REST (the /new-project channel steps): guildChannels is the guild's channel list; get/post/put record and honour failNext('restGet'|'restPost'|'restPut').
    this.guildChannels = [];
    this.rest = {
      get: async (route) => { this._record('restGet', route); this._maybeFail('restGet'); return this.guildChannels.map((c) => ({ ...c })); },
      post: async (route, o) => { this._record('restPost', route, o?.body); this._maybeFail('restPost'); const c = { id: this._newId('ch'), type: o?.body?.type, name: o?.body?.name }; this.guildChannels.push(c); return { ...c }; },
      put: async (route, o) => { this._record('restPut', route, o?.body); this._maybeFail('restPut'); return null; },
    };
  }

  // failNext('send', {status: 500}) fails the next call of that method; count repeats it.
  failNext(method, { status, code, message, plain, name, cause } = {}, count = 1) {
    (this.failures[method] ||= []).push(...Array.from({ length: count }, () => ({ status, code, message, plain, name, cause })));
  }

  _maybeFail(method) {
    const f = (this.failures[method] || []).shift();
    if (!f) return;
    const err = new Error(f.message || `fake ${method} failure`);
    if (f.status !== undefined) err.status = f.status; else if (!f.plain) err.code = 'ECONNRESET'; // plain: a bare Error, no status or code
    if (f.code !== undefined) err.code = f.code;
    if (f.name) err.name = f.name;
    if (f.cause) err.cause = f.cause;
    throw err;
  }

  _record(method, target, payload) { this.calls.push({ method, target, payload }); }

  callsOf(method) { return this.calls.filter((c) => c.method === method); }

  _newId(prefix) { return `${prefix}${++this.seq}`; }

  _makeMessage(channelId, payload) {
    const msg = {
      id: this._newId('m'), channelId, payload, pinned: false,
      author: { id: this.user.id }, content: payload?.content ?? '', createdTimestamp: Date.parse('2026-11-24T21:00:00Z'),
      channel: { id: channelId, parentId: this.chans.get(channelId)?.parentId ?? null },
      reactions: { cache: new Map() },
      react: async (e) => { this._record('react', msg.id, e); reactionEntry(msg.reactions.cache, e, msg.id, this.user.id, (m, t, p) => this._record(m, t, p)); },
      edit: async (p) => { this._record('edit', msg.id, p); this._maybeFail('edit'); this._shut(channelId); this._gone(msg); msg.payload = p; if (p?.content !== undefined) msg.content = p.content; return msg; },
      reply: async (p) => { this._record('reply', msg.id, p); this._maybeFail('reply'); this._gone(msg); return this._makeMessage(channelId, p); },
      pin: async () => { this._record('pin', msg.id); this._maybeFail('pin'); msg.pinned = true; this._pinNotice(msg); },
      unpin: async () => { this._record('unpin', msg.id); this._maybeFail('unpin'); this._gone(msg); msg.pinned = false; },
      delete: async () => { this._record('delete', msg.id); this._maybeFail('delete'); this._gone(msg); msg.deleted = true; },
    };
    this.messages.set(msg.id, msg);
    return msg;
  }

  // Discord posts a "pinned a message" system notice (type 6) after each pin; it lands in the channel's history.
  // pinNotice: 'now' (default), 'late' (only after flushNotices()) or 'never'.
  _pinNotice(msg) {
    if (this.pinNotice === 'never') return;
    const n = { id: `${msg.id}.notice`, type: 6, author: { id: this.user.id, bot: true }, reference: { messageId: msg.id } };
    n.delete = async () => { this._record('delete', n.id); this._maybeFail('deleteNotice'); n.deleted = true; };
    const post = () => (this.chans.get(msg.channelId).history ||= []).push(n);
    if (this.pinNotice === 'late') (this.pendingNotices ||= []).push(post); else post();
  }

  flushNotices() { for (const post of (this.pendingNotices || []).splice(0)) post(); }

  // A thread deleted in Discord answers "unknown channel" (10003); an archived one refuses sends and edits (50083).
  _shut(channelId) {
    const ch = this.chans.get(channelId);
    if (ch?.deleted) { const e = new Error('Unknown Channel'); e.status = 404; e.code = 10003; throw e; }
    if (ch?.archived) { const e = new Error('Thread is archived'); e.status = 400; e.code = 50083; throw e; }
  }

  // The user deletes a thread in Discord; emit: false when the gateway event never arrives (the bridge was down).
  deleteThread(id, { emit = true } = {}) {
    const ch = this.chans.get(id);
    ch.deleted = true;
    if (emit) this.emit('threadDelete', ch);
  }

  _gone(msg) {
    if (msg.deleted) { const e = new Error('Unknown Message'); e.status = 404; e.code = 10008; throw e; }
  }

  _makeChannel(id, isThread = false, parentId = null) {
    const ch = {
      id, guildId: this.guildId, isThread, parentId,
      send: async (p) => { this._record('send', id, p); this._maybeFail('send'); this._shut(id); return this._makeMessage(id, p); },
      messages: {
        fetch: async (mid) => {
          if (mid && typeof mid === 'object') { // { after, limit }: the channel's messages newer than `after`, newest first, as discord.js returns them
            this._record('fetchMessages', mid); this._maybeFail('fetchMessages');
            const newer = (a, b) => { try { return BigInt(a) > BigInt(b); } catch { return String(a) > String(b); } };
            const list = (ch.history || []).filter((m) => mid.after === undefined || newer(m.id, mid.after));
            list.sort((a, b) => (newer(a.id, b.id) ? 1 : -1)); // Discord's `after` pages from the oldest: the `limit` messages right after it, returned newest first
            return new Map(list.slice(0, mid.limit ?? 50).reverse().map((m) => [m.id, m]));
          }
          this._record('fetchMessage', mid); this._maybeFail('fetchMessage');
          const m = this.messages.get(mid);
          if (!m || m.deleted) { const e = new Error('Unknown Message'); e.status = 404; e.code = 10008; throw e; }
          return m;
        },
      },
    };
    if (isThread) {
      ch.setArchived = async (v) => { this._record('setArchived', id, v); this._maybeFail('setArchived'); ch.archived = v; };
    } else {
      ch.threads = {
        create: async (o) => {
          this._record('createThread', id, o); this._maybeFail('createThread');
          const t = this._makeChannel(this._newId('t'), true);
          t.name = o.name;
          this.chans.set(t.id, t);
          return t;
        },
      };
    }
    this.chans.set(id, ch);
    return ch;
  }

  async _fetchChannel(id) {
    this._record('fetchChannel', id); this._maybeFail('fetchChannel');
    if (this.chans.get(id)?.deleted) this._shut(id);
    return this.chans.get(id) || this._makeChannel(id);
  }
}

// A standalone message (any author/channel); react() records into .reacted.
// createdTimestamp, authorBot, interactionMetadata: for the liveness tracking; unreacted lists {emoji, user} of users.remove calls; failReact = n makes the next n react() calls reject.
// attachments: [{name, size, url}] become discord.js's Collection (a Map by id); reference: the replied-to message id; type/system as discord.js.
function fakeMessage({ id = 'mx', authorId = 'BOT', content = '', channelId = 'C1', parentId = null, partial = false, hasEyes = false, createdTimestamp = Date.parse('2026-11-24T21:00:00Z'), authorBot = false, interactionMetadata = undefined, attachments = undefined, reference = undefined, type = undefined, system = undefined } = {}) {
  const m = { id, author: { id: authorId, bot: authorBot }, content, createdTimestamp, channel: { id: channelId, parentId }, partial, reacted: [], unreacted: [], failReact: 0, reactions: { cache: new Map() } };
  if (attachments) m.attachments = new Map(attachments.map((a, n) => [`a${n}`, { id: `a${n}`, ...a }]));
  if (reference) m.reference = { messageId: reference };
  if (type !== undefined) m.type = type;
  if (system !== undefined) m.system = system;
  if (interactionMetadata !== undefined) m.interactionMetadata = interactionMetadata;
  const rec = (method, _t, p) => { if (method === 'unreact') m.unreacted.push(p); };
  if (hasEyes) reactionEntry(m.reactions.cache, '👀', id, 'BOT', rec);
  m.react = async (e) => { if (m.failReact > 0) { m.failReact--; throw new Error('fake react failure'); } m.reacted.push(e); reactionEntry(m.reactions.cache, e, id, 'BOT', rec); };
  m.fetch = async () => { m.partial = false; return m; };
  return m;
}

// A fake reaction; fetch() resolves a partial one. user is {id, bot?}.
function fakeReaction({ emoji, message, partial = false }) {
  const r = { emoji: { name: emoji }, message, partial };
  r.fetch = async () => { r.partial = false; return r; };
  return r;
}

// A fake interaction: a component click or other. ephemeral: the clicked message is an ephemeral reply
// (flags 64); values: the picked options of a select menu; component: the clicked button {style, label};
// components: the clicked message's rows (plain {type:1, components:[{type:2, style, label, custom_id}]}). reply/followUp/update are recorded in replies.
function fakeInteraction({ customId, user = 'U9', messageId = 'm1', channelId = 'C1', onDefer, values, ephemeral = false, component, components, id = 'iid-c' } = {}) {
  const i = { id, customId, modals: [], edits: [], user: { id: user }, message: { id: messageId, flags: ephemeral ? 64 : 0, ...(components ? { components } : {}) }, channelId, replies: [], updates: [], followUps: [], deferred: 0 };
  if (values) i.values = values;
  if (component) i.component = component; // the clicked button: {style, label}
  i.deferUpdate = async () => { if (onDefer) onDefer(); i.deferred++; };
  i.reply = async (x) => { i.replies.push(x); };
  i.followUp = async (x) => { i.followUps.push(x); };
  i.update = async (x) => { i.updates.push(x); };
  i.showModal = async (m) => { i.modals.push(m); };
  i.editReply = async (x) => { i.edits.push(x); };
  return i;
}

// A chat-input command; options is {name: value}.
function fakeCommand({ name, options = {}, user = 'U1', channelId = 'C1', channel = { id: channelId, parentId: null }, id = 'iid-1' } = {}) {
  const i = { id, channel, edits: [], deferredReplies: [], commandName: name, user: { id: user }, channelId, replies: [], updates: [], modals: [], deferred: 0 };
  i.isChatInputCommand = () => true;
  i.isModalSubmit = () => false;
  i.options = { getString: (n) => (n in options ? options[n] : null) };
  i.reply = async (x) => { i.replies.push(x); };
  i.showModal = async (m) => { i.modals.push(m); };
  i.deferReply = async (x) => { i.deferredReplies.push(x); };
  i.editReply = async (x) => { i.edits.push(x); };
  return i;
}

// A modal submit; fields is {inputId: value}.
function fakeModal({ customId, fields = {}, user = 'U1', channelId = 'C1', id = 'iid-m' } = {}) {
  const i = { id, customId, channelId, user: { id: user }, replies: [], updates: [], deferredReplies: [], edits: [] };
  i.isChatInputCommand = () => false;
  i.isModalSubmit = () => true;
  i.fields = { getTextInputValue: (n) => String(fields[n] ?? '') };
  i.reply = async (x) => { i.replies.push(x); };
  i.deferReply = async (x) => { i.deferredReplies.push(x); };
  i.editReply = async (x) => { i.edits.push(x); };
  return i;
}

module.exports = { fakeCommand, fakeModal, FakeClient, fakeInteraction, fakeMessage, fakeReaction, fakeReply };

// A messageCreate message: authorId/bot, content, the replied-to message id (ref).
function fakeReply({ id = 'r1', authorId = 'U1', bot = false, content = 'hi', ref = 'm1' } = {}) {
  return { id, author: { id: authorId, bot }, content, reference: ref ? { messageId: ref } : null };
}
