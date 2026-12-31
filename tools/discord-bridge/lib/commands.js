'use strict';
// Slash commands and idea/new-spec forms, shared by the ops bridge and the project bridges.
// Exports: payload(ops, project), handle(i, ctx), inboxText(data), fence(text) (escapes ``` for code blocks), SOURCE_PROJECT.
// /new-project, /source and /sources belong to the bridge of the SOURCE_PROJECT folder alone.
// handle(i, ctx) gets the bridge's ctx: {dir, ops, views, allowFrom, writeEvent, now, say, snip, answer, keep, notePrompt}.
const path = require('node:path');
const { readState, stale } = require('./liveness');
const shape = require('../../../engine/lib/discord/shape');

const REPLY_MAX = 2000;
const PROJECT_MAX = 60; // ab:modal:new-spec:<project> stays under Discord's 100-char custom_id limit
const ACTIONS = new Set(['pause', 'resume', 'idea', 'new-spec', 'ideas', 'lead', 'gauth']); // rejected up front; read commands answer it and still write their read event
const NEEDS_PROJECT = new Set(['queue', 'pause', 'resume', 'idea', 'new-spec', 'lead', 'gauth']);
const LEAD_ACTIONS = ['status', 'restart', 'handoff'];
const CONFIRM_TTL_MS = 5 * 60 * 1000; // a /lead Confirm older than this has expired
const COMPONENT_RE = /^ab:(?:lead:(restart|handoff|cancel):(.+):([0-9]+)|(tasks:pick)|gauth:code:(.+)|np:token:([A-Za-z0-9][A-Za-z0-9_-]{0,59}))$/;
// /new-project names: today's project-name rule without '.', at most 60 chars (dev maps '.' to '_' in the session name;
// ab:np:retry:<name>:<step> stays under Discord's 100-char custom_id limit)
const NP_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,59}$/;
const NP_SOURCES = ['new', 'clone', 'folder'];
const NP_BAD_NAME = "Bad name: letters, digits, '_' and '-', starting with a letter or digit, at most 60.";
// /source (a scout source from a URL): registered and served only by the scout's own project bot. The board detects the
// kind and answers; the bridge only hands the URL and name over.
const SOURCE_PROJECT = 'agent-board';
const NP_ELSEWHERE = `Use /new-project in #${SOURCE_PROJECT}.`;
const SOURCE_URL_MAX = 500;
const SOURCE_NAME_MAX = 40; // scout_sources.NAME_RE
const DESCRIPTIONS = {
  status: 'Show the board status', queue: 'Show a project queue', pause: "Pause a project's queue",
  resume: "Resume a project's queue", idea: 'Add an idea', 'new-spec': 'Ask the lead for a new spec', ideas: 'Group the open ideas', approvals: 'List open decisions',
  tasks: "Show a project's task list", lead: "Check, restart or hand off a project's lead", gauth: 'Re-authenticate Google for a project',
  'new-project': 'Set up a new project and its own bot',
  source: 'Add a scout source from a URL',
  sources: 'List the scout sources, with a Remove button each',
};
const NOT_SET_UP = 'Ops bot not set up (tmux-ctl discord ops-channels).';
const FORMS = {
  idea: { title: 'New idea', inputs: [['title', 'Title', 1, 100], ['text', 'Text', 2, 1000]], ack: (p) => `💡 noted for ${p}` },
  'new-spec': { title: 'New spec request', inputs: [['what', 'What', 1, 100], ['why', 'Why', 2, 1000]], ack: (p) => `Sent to ${p}'s lead.` },
};

// project: the base name of a project bridge's dir (unused in ops mode).
function payload(ops, project) {
  // /new-project, /source and /sources are the agent-board project bot's alone.
  const skip = (name) => ['new-project', 'source', 'sources'].includes(name) && (ops || project !== SOURCE_PROJECT);
  return Object.keys(DESCRIPTIONS).filter((name) => !skip(name)).map((name) => {
    const c = { name, description: DESCRIPTIONS[name], type: 1 };
    if (name === 'source') {
      c.options = [{ name: 'url', description: 'Page, feed, repository or package URL', type: 3, max_length: SOURCE_URL_MAX, required: true },
        { name: 'name', description: 'Source name (default: from the URL)', type: 3, max_length: SOURCE_NAME_MAX, required: false }];
    } else if (name === 'new-project') {
      c.options = [{ name: 'name', description: 'Resume the unfinished setup of this project', type: 3, max_length: PROJECT_MAX, required: false }];
    } else if (name !== 'approvals' && name !== 'sources') {
      c.options = [{ name: 'project', description: 'Project name', type: 3, max_length: PROJECT_MAX, required: ops && NEEDS_PROJECT.has(name) && name !== 'queue' }];
    }
    if (name === 'lead') {
      c.options.unshift({ name: 'action', description: 'What to do', type: 3, required: true, choices: LEAD_ACTIONS.map((v) => ({ name: v, value: v })) });
    }
    return c;
  });
}

// The non-blank lines of `text` (a leading "- ", "• " or "* " dropped) as one info post of bullets; overflow goes to detail.md.
// No text: `empty` as plain text. Returns {content, files}.
function listReply(subject, text, empty) {
  const bullets = String(text ?? '').split('\n').map((l) => l.trim().replace(/^(?:[-*•])\s+/, '')).filter(Boolean);
  if (!bullets.length) return { content: empty, files: [] };
  const r = shape.format({ kind: 'info', subject, outcome: `${bullets.length} lines`, bullets });
  return { content: r.body, files: r.files };
}

// The list behind the Inbox button and /approvals: {content, files}.
function inboxText(data) {
  const list = Array.isArray(data.approvals) ? data.approvals : [];
  if (!list.length) return { content: 'No open decisions.', files: [] };
  const r = shape.format({ kind: 'info', subject: 'open decisions', outcome: String(list.length), bullets: list.map((a) => `${a.project} · ${a.title}${a.link ? ` ${a.link}` : ''}`) });
  return { content: r.body, files: r.files };
}

// Escape ``` inside text that goes in a code block.
const fence = (t) => String(t).replace(/`{3,}/g, (m) => `\`\u200b${m.slice(1).match(/`{1,2}/g).join('\u200b')}`);

const TASKS_NONE = (p) => `no task list for ${p}`;
const tasksReply = (data, p) => listReply(`${p} tasks`, data?.tasks?.[p], TASKS_NONE(p));
const base = (f) => path.basename(String(f));
const reply = (ctx, i, r, components) => ctx.answer(i, r.content, components, r.files);
const age = (s) => (s < 60 ? `${Math.round(s)}s` : s < 3600 ? `${Math.round(s / 60)}m` : s < 86400 ? `${Math.round(s / 3600)}h` : `${Math.round(s / 86400)}d`);
const btn = (style, label, custom_id) => ({ type: 2, style, label, custom_id });

function leadStatus(l) {
  const dash = (v) => (v ?? '?');
  return [
    `window ${dash(l.window)} · pane ${dash(l.pane)} · pid ${dash(l.pid)}`,
    `state ${dash(l.state)} · bot ${l.holds_bot ? 'held' : 'not held'}`,
    `context ${l.context_pct == null ? 'unknown' : `${l.context_pct}%`}`,
    `newest handoff ${l.doc ? `${base(l.doc)} (${age(l.doc_age_s ?? 0)} ago)` : 'none'}`,
  ].join('\n');
}

// restart|handoff: a private preview with Confirm and Cancel, or why it cannot be done.
async function leadPreview(i, ctx, action, project, l) {
  const miss = action === 'restart' ? (!l.pane ? 'no lead pane' : !l.session_id ? 'no session id' : null) : (!l.doc ? 'no handoff doc' : null);
  if (miss) { await ctx.answer(i, `cannot ${action} ${project}: ${miss}`); return; }
  const text = action === 'restart'
    ? `restart the ${project} lead in window ${l.window} with --resume ${l.session_id}${l.state && l.state !== 'idle' ? `; it is ${l.state} right now` : ''}`
    : `start a fresh lead from ${base(l.doc)}, written ${Math.round((l.doc_age_s ?? 0) / 60)} min ago`;
  const ms = ctx.now();
  await ctx.answer(i, text, [{ type: 1, components: [btn(3, 'Confirm', `ab:lead:${action}:${project}:${ms}`), btn(2, 'Cancel', `ab:lead:cancel:${project}:${ms}`)] }]);
}

// A project bot acting on a project that is not its own needs the user in the ops bot's allowlist too (missing file: nobody).
function crossDenied(ctx, project, user) {
  return !ctx.ops && !!project && project !== path.basename(ctx.dir) && !(ctx.opsAllow?.() ?? new Set()).has(user);
}

// True (and answered) when this /new-project interaction is on another bridge or outside the home channel.
async function npRefused(i, ctx, event) {
  if (path.basename(ctx.dir) !== SOURCE_PROJECT) { await ctx.answer(i, 'Not available here.'); return true; }
  const home = ctx.homeChannel();
  if (home && String(i.channelId ?? '') === String(home)) return false;
  await ctx.answer(i, NP_ELSEWHERE);
  ctx.writeEvent({ type: 'rejected', ...event, user: String(i.user?.id), ts: ctx.now() });
  return true;
}

async function handleCommand(i, ctx) {
  const name = i.commandName;
  const what = `/${name}`;
  const user = String(i.user?.id);
  const event = (e) => ctx.writeEvent({ ...e, user, ts: ctx.now() });
  const own = path.basename(ctx.dir);
  const given = i.options?.getString?.('project') || null;
  // a project bot defaults to its own project only in its home channel (or a thread of it); elsewhere it acts like the ops bot
  const homeId = ctx.ops ? null : ctx.homeChannel?.();
  const inHome = !ctx.ops && !!homeId && (i.channelId === homeId || i.channel?.parentId === homeId); // an unknown home channel means no default
  const project = name === 'ideas' ? (ctx.ops ? given : own) : (given || (inHome ? own : null)); // /ideas: the ops bot needs a project named; a project bot covers only its own

  if (name === 'new-project') {
    if (await npRefused(i, ctx, { what, project: null })) return;
    const nm = i.options?.getString?.('name');
    if (nm) { // resume an unfinished setup: the board answers
      if (!NP_NAME_RE.test(nm)) { await ctx.answer(i, NP_BAD_NAME); return; }
      await i.deferReply({ flags: 64 });
      ctx.keep(i);
      event({ type: 'slash', command: 'new-project', name: nm, channel_id: String(i.channelId), iid: String(i.id) });
      return;
    }
    const input = (id, label, style, max, required, placeholder) => ({ type: 1, components: [{ type: 4, custom_id: id, label, style, max_length: max, required, ...(placeholder ? { placeholder } : {}) }] });
    await i.showModal({
      custom_id: 'ab:modal:new-project', title: 'New project',
      components: [input('name', 'Name', 1, PROJECT_MAX, true), input('source', 'Source: new, clone or folder', 1, 6, true, 'new'),
        input('target', 'Git URL (clone) or path (folder)', 1, 400, false)],
    });
    return;
  }
  if (name === 'source') {
    if (ctx.ops || own !== SOURCE_PROJECT) { await ctx.answer(i, 'Not available here.'); return; }
    const url = String(i.options?.getString?.('url') ?? '').trim();
    if (!url || /\s/.test(url)) { await ctx.answer(i, 'Give one URL.'); return; }
    await i.deferReply(); // public: this reply becomes the prompt that takes the ✅
    ctx.keep(i); // the board answers through an ireply op
    let mid;
    try { mid = String((await i.fetchReply()).id); } catch (e) {
      ctx.say(`/source: reply not readable: ${ctx.snip(e?.message)}`);
      try { const no = { content: 'Could not set up the prompt; run /source again.', allowedMentions: ctx.NO_MENTIONS }; await i.editReply(no); ctx.logged('bridge', no); } catch { /* nothing more to say */ }
      return;
    }
    ctx.notePrompt(mid, i.channelId); // the result after the ✅ is an edit op on this reply
    event({ type: 'source', via: 'slash', url: url.slice(0, SOURCE_URL_MAX), name: String(i.options?.getString?.('name') ?? '').trim().slice(0, SOURCE_NAME_MAX), iid: String(i.id), channel_id: String(i.channelId), message_id: mid });
    return;
  }
  if (name === 'sources') { // the board answers with the list (an ireply op); its Remove / Prev / Next edits arrive as edit ops keyed scout-src:<message id>
    if (ctx.ops || own !== SOURCE_PROJECT) { await ctx.answer(i, 'Not available here.'); return; }
    await i.deferReply(); // public, like /source: an edit op fetches the message by id in its channel
    ctx.keep(i);
    let mid;
    try { mid = String((await i.fetchReply()).id); } catch (e) {
      ctx.say(`/sources: reply not readable: ${ctx.snip(e?.message)}`);
      try { const no = { content: 'Could not read the reply; run /sources again.', allowedMentions: ctx.NO_MENTIONS }; await i.editReply(no); ctx.logged('bridge', no); } catch { /* nothing more to say */ }
      return;
    }
    ctx.notePrompt(mid, i.channelId);
    event({ type: 'sources', iid: String(i.id), channel_id: String(i.channelId), message_id: mid });
    return;
  }
  if (name === 'queue' && ctx.ops && !project) { // one card per lead, posted by the board
    const n = Object.keys(ctx.views()?.leads || {}).filter((p) => p in (ctx.views()?.queue || {})).length;
    await ctx.answer(i, `posting ${n} queue cards`);
    event({ type: 'slash', command: 'queue', project: null });
    return;
  }
  if (NEEDS_PROJECT.has(name) && !project) { await ctx.answer(i, 'Pick a project.'); return; }
  if (name === 'ideas' && !ctx.ops && given && given !== own) { await ctx.answer(i, `/ideas here covers only ${own}; use the ops bot for ${given}`); return; }
  if (crossDenied(ctx, project, user)) {
    await ctx.answer(i, `Not allowed for ${project}.`);
    event({ type: 'rejected', what, project });
    return;
  }
  const data = ctx.views();
  const unknown = project && (ctx.ops || given) && Array.isArray(data?.projects) && !data.projects.includes(project);
  if (unknown && ACTIONS.has(name)) { await ctx.answer(i, `Unknown project: ${project}`); return; }

  if (name === 'idea' || name === 'new-spec') {
    const f = FORMS[name];
    await i.showModal({
      custom_id: `ab:modal:${name}:${project}`, title: f.title,
      components: f.inputs.map(([id, label, style, max]) => ({ type: 1, components: [{ type: 4, custom_id: id, label, style, max_length: max, required: true }] })),
    });
    return;
  }
  if (name === 'tasks') {
    if (project) { await reply(ctx, i, tasksReply(data, project)); event({ type: 'read', what }); return; }
    const withTasks = Object.keys(data?.tasks || {}).filter((p) => data.tasks[p]).slice(0, 25);
    if (!withTasks.length) { await ctx.answer(i, 'no task lists'); event({ type: 'read', what }); return; }
    await ctx.answer(i, 'Pick a project', [{ type: 1, components: [{ type: 3, custom_id: 'ab:tasks:pick', placeholder: 'Project', options: withTasks.map((p) => ({ label: p.slice(0, 100), value: p })) }] }]);
    event({ type: 'read', what });
    return;
  }
  if (name === 'lead') {
    const action = i.options?.getString?.('action');
    if (!LEAD_ACTIONS.includes(action)) { await ctx.answer(i, 'Pick status, restart or handoff.'); return; }
    const l = data?.leads?.[project];
    if (action === 'status') {
      if (!l) await ctx.answer(i, `no lead info for ${project}`);
      else {
        const r = shape.format({ kind: 'info', subject: `${project} lead`, outcome: 'status', bullets: leadStatus(l).split('\n') });
        await reply(ctx, i, { content: r.body, files: r.files });
      }
      event({ type: 'read', what: `/lead status` });
    } else await leadPreview(i, ctx, action, project, l || {});
    return;
  }
  if (name === 'gauth') {
    await i.deferReply({ flags: 64 });
    ctx.keep(i);
    event({ type: 'slash', command: 'gauth', project, iid: String(i.id) });
    return;
  }
  if (name === 'pause' || name === 'resume') {
    await ctx.answer(i, `Sent to ${project}.`);
    event({ type: 'slash', command: name, project });
    return;
  }
  if (name === 'ideas') {
    if (!project) { await ctx.answer(i, 'name a project: /ideas <project>'); return; }
    // the request is typed into the lead's pane, so without a live lead nothing is sent
    const lead = readState(path.join(ctx.dir, '..', project, 'lead-state.json'));
    if (stale(lead, ctx.now()) || lead.state === 'down') { await ctx.answer(i, `no lead running for ${project}`); return; }
    await ctx.answer(i, `asked the ${project} lead, about 1 min`);
    event({ type: 'slash', command: 'ideas', project, bridge: own });
    return;
  }
  // Read-only: answered from views.json.
  if (!data) { await ctx.answer(i, ctx.ops ? 'Board data not available yet.' : NOT_SET_UP); event({ type: 'read', what }); return; }
  if (name === 'approvals') await reply(ctx, i, inboxText(data));
  else if (unknown) await ctx.answer(i, `Unknown project: ${project}`);
  else if (name === 'status') {
    const r = shape.fit(project ? (data.status?.[project] ?? `No status for ${project}.`) : (data.status?._all ?? 'No status yet.'), 'info');
    await reply(ctx, i, { content: r.body, files: r.files });
  } else await reply(ctx, i, listReply(`${project} queue`, data.queue?.[project], `No queue for ${project}.`)); // queue
  event({ type: 'read', what });
}

async function handleModal(i, ctx, m) {
  const [, form, project] = m;
  const user = String(i.user?.id);
  if (form === 'new-project') {
    if (await npRefused(i, ctx, { what: 'ab:modal:new-project' })) return;
    const v = (id) => String(i.fields.getTextInputValue(id) ?? '').trim();
    const name = v('name'), source = v('source').toLowerCase(), target = v('target');
    const why = !NP_NAME_RE.test(name) ? NP_BAD_NAME
      : !NP_SOURCES.includes(source) ? 'Source must be new, clone or folder.'
        : source !== 'new' && !target ? `Source ${source} needs a ${source === 'clone' ? 'git URL' : 'path'}.` : null;
    if (why) { await ctx.answer(i, why); return; }
    await i.deferReply({ flags: 64 });
    ctx.keep(i);
    ctx.writeEvent({ type: 'modal', form: 'new-project', fields: { name, source, target: source === 'new' ? '' : target }, user, channel_id: String(i.channelId), iid: String(i.id), ts: ctx.now() });
    ctx.say(`modal new-project ${ctx.snip(name)} from ${ctx.snip(user)}`);
    return;
  }
  if (form === 'np-token') {
    if (await npRefused(i, ctx, { what: String(i.customId) })) return;
    const tok = String(i.fields.getTextInputValue('token') ?? '').trim();
    if (!NP_NAME_RE.test(project)) { await ctx.answer(i, 'Not available here.'); return; }
    if (!tok || /\s/.test(tok)) { await ctx.answer(i, 'That does not look like a bot token; Paste token again.'); return; }
    let file;
    try { file = ctx.writeTokenFile(tok); } catch { ctx.say(`modal np-token ${ctx.snip(project)}: could not write the token file`); await ctx.answer(i, 'Could not take the token; Paste token again.'); return; }
    try {
      await i.deferReply({ flags: 64 });
      ctx.keep(i);
      ctx.writeEvent({ type: 'np_token', name: project, file, user, iid: String(i.id), ts: ctx.now() });
    } catch { ctx.dropTokenFile(file); ctx.say(`modal np-token ${ctx.snip(project)}: event write failed`); return; }
    ctx.say(`modal np-token ${ctx.snip(project)} from ${ctx.snip(user)}`); // never the token itself
    return;
  }
  if (form === 'gauth') {
    const code = String(i.fields.getTextInputValue('code') ?? '').trim();
    if (!code) { await ctx.answer(i, 'Empty code.'); return; }
    try { ctx.writeEvent({ type: 'modal', form: 'gauth', project, user: String(i.user?.id), text: code, ts: ctx.now() }); }
    catch (e) { ctx.say(`modal gauth write failed: ${ctx.snip(e?.message)}`); await ctx.answer(i, 'could not send the code; run /gauth again'); return; }
    await ctx.answer(i, 'Code sent.');
    ctx.say(`modal gauth ${ctx.snip(project)} from ${ctx.snip(String(i.user?.id))}`); // never the code itself
    return;
  }
  const f = FORMS[form];
  const val = (id) => String(i.fields.getTextInputValue(id) ?? '').trim();
  const fields = Object.fromEntries(f.inputs.map(([id]) => [id, val(id)]));
  const empty = f.inputs.find(([id]) => !fields[id]);
  if (empty) { await ctx.answer(i, `Empty ${empty[0]}.`); return; }
  await ctx.answer(i, f.ack(project));
  ctx.writeEvent({ type: 'modal', form, project, fields, user: String(i.user?.id), ts: ctx.now() });
}

const consumedByCtx = new WeakMap(); // ctx -> Set of /lead Confirm and Cancel custom ids already clicked (a second click is a no-op)

// A click on a /lead Confirm or Cancel, the /tasks select, or the /gauth Enter code button.
async function handleComponent(i, ctx, c) {
  const user = String(i.user?.id);
  if (c[4]) { // ab:tasks:pick
    const p = String(i.values?.[0] ?? '');
    if (crossDenied(ctx, p, user)) { await ctx.answer(i, `Not allowed for ${p}.`, []); ctx.writeEvent({ type: 'rejected', what: 'ab:tasks:pick', project: p, user, ts: ctx.now() }); return; }
    await reply(ctx, i, tasksReply(ctx.views(), p), []);
    ctx.writeEvent({ type: 'read', what: 'ab:tasks:pick', user, ts: ctx.now() });
    return;
  }
  if (c[6]) { // ab:np:token:<name>: the one-field private token form
    if (await npRefused(i, ctx, { what: i.customId })) return;
    await i.showModal({ custom_id: `ab:modal:np-token:${c[6]}`, title: `Bot token for ${c[6]}`.slice(0, 45), components: [{ type: 1, components: [{ type: 4, custom_id: 'token', label: 'Bot token (Reset Token in the portal)', style: 1, max_length: 100, required: true }] }] });
    return;
  }
  if (c[5]) { // ab:gauth:code:<project>
    await i.showModal({ custom_id: `ab:modal:gauth:${c[5]}`, title: 'Google auth code', components: [{ type: 1, components: [{ type: 4, custom_id: 'code', label: 'Code', style: 1, max_length: 400, required: true }] }] });
    return;
  }
  const [, action, project, ms] = c;
  if (!consumedByCtx.has(ctx)) consumedByCtx.set(ctx, new Set());
  const consumed = consumedByCtx.get(ctx);
  if (consumed.has(i.customId)) { await ctx.answer(i, 'already confirmed', []); return; }
  consumed.add(i.customId);
  if (action === 'cancel') {
    consumed.add(`ab:lead:restart:${project}:${ms}`); consumed.add(`ab:lead:handoff:${project}:${ms}`);
    await ctx.answer(i, 'cancelled', []); return;
  }
  consumed.add(`ab:lead:cancel:${project}:${ms}`);
  if (ctx.now() - Number(ms) > CONFIRM_TTL_MS) { await ctx.answer(i, 'expired; run /lead again', []); return; }
  await ctx.answer(i, 'running…', []); // drops the buttons at once
  ctx.keep(i);
  ctx.writeEvent({ type: 'slash', command: 'lead', action, project, user, iid: String(i.id), ts: ctx.now() });
}

// True when the interaction was a command, modal or one of our components (handled here).
async function handle(i, ctx) {
  const isCmd = i?.isChatInputCommand?.();
  const m = i?.isModalSubmit?.() ? (/^ab:modal:(idea|new-spec|gauth|np-token):(.+)$/.exec(String(i.customId)) || /^ab:modal:(new-project)()$/.exec(String(i.customId))) : null;
  const c = !isCmd && !m && typeof i?.customId === 'string' ? COMPONENT_RE.exec(i.customId) : null;
  if (!isCmd && !m && !c) return false;
  const what = isCmd ? `/${i.commandName}` : i.customId;
  if (!ctx.allowFrom().has(String(i.user?.id))) {
    try { const no = { content: 'Not authorized.', flags: 64 }; await i.reply(no); ctx.logged('bridge', no); } catch (e) { ctx.say(`reply failed: ${ctx.snip(e?.message)}`); }
    ctx.writeEvent({ type: 'rejected', what, user: String(i.user?.id), ts: ctx.now() });
    ctx.say(`${ctx.snip(what)}: not authorized`);
    return true;
  }
  if (isCmd) await handleCommand(i, ctx); else if (m) await handleModal(i, ctx, m); else await handleComponent(i, ctx, c);
  ctx.say(`command ${ctx.snip(what)}`);
  return true;
}

module.exports = { payload, handle, inboxText, fence, SOURCE_PROJECT };
