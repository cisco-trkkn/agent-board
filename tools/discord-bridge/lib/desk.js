'use strict';
// The bridge's side of the engine desk (spec docs/superpowers/specs/2026-11-25-engine-desk-design.md §2): home-channel
// messages and ab:desk: taps become engine inbox rows through `tmux-ctl engine inbox-add`, and the engine's `card` lines
// in the project's feed file become posts. A stopped engine starts only on the user's Start tap. TC_DESK=0 turns all of it
// off (main passes no desk).
const cp = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const shape = require('../../../engine/lib/discord/shape');

const TAP_RE = /^ab:desk:(c[0-9]{1,9}):(?:(confirm|cancel):([0-9a-f]{12})|opt:([0-9]{1,2})|hold:(approve|deny):([0-9a-f]{12})|change:([0-9a-f]{12}))$/;
// The Start / Not now prompt for a stopped engine is the bridge's own: never a desk row (TAP_RE does not match it).
const START_RE = /^ab:deskstart:([0-9a-f]{12}):(start|cancel)$/;
const startPrompt = (nonce) => ({ content: 'engine not running; start it?', allowedMentions: { parse: [] }, components: [{ type: 1, components: [
  { type: 2, style: 3, label: 'Start', custom_id: `ab:deskstart:${nonce}:start` },
  { type: 2, style: 2, label: 'Not now', custom_id: `ab:deskstart:${nonce}:cancel` },
] }] });

// <base>/discord/<project> -> <base>/feed/<project>.jsonl (board/tc_env.py feed_path: the same base).
const feedFile = (dir) => path.join(path.dirname(path.dirname(dir)), 'feed', `${path.basename(dir)}.jsonl`);

// The card lines after byte `offset`, whole lines only: [{card, end}] (end: the byte offset after that line).
// size is the file's length, null when it could not be read.
function readCards(file, offset) {
  let buf;
  try { buf = fs.readFileSync(file); } catch { return { cards: [], size: null }; }
  const out = [];
  let at = Math.min(offset, buf.length);
  for (;;) {
    const nl = buf.indexOf(10, at);
    if (nl < 0) break;
    const line = buf.subarray(at, nl).toString('utf8');
    at = nl + 1;
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    if (o && o.src === 'desk' && o.kind === 'card' && o.card && typeof o.card.id === 'string') out.push({ card: o.card, end: at });
  }
  return { cards: out, size: buf.length };
}

// A card -> a message payload: its text, and its buttons in rows of five (Discord's limit, 5 rows). A question card (a
// parked wait, or a failed on-demand lead's retry|drop) waits on the user, so it pings them; no other card pings anyone.
function render(card, user) {
  const text = String(card.text ?? '');
  const buttons = Array.isArray(card.buttons) ? card.buttons.slice(0, 25) : [];
  const rows = [];
  for (let i = 0; i < buttons.length; i += 5) {
    rows.push({ type: 1, components: buttons.slice(i, i + 5).map((b) => ({ type: 2, style: Number(b.style) || 2, label: String(b.label).slice(0, 80), custom_id: String(b.custom_id) })) });
  }
  const ping = card.type === 'question' && user ? String(user) : null;
  const lead = ping ? `<@${ping}> ` : '';
  // a card is shaped by the engine; spill only guards the last hop (the bridge attaches the whole text)
  const content = lead + shape.spill(text, 2000 - lead.length).body;
  return { content, allowedMentions: ping ? { users: [ping] } : { parse: [] }, ...(rows.length ? { components: rows } : {}) };
}

// The real engine side: tmux-ctl engine inbox-add (payload on stdin) and tmux-ctl engine start --session <project>, both with
// --project (outside tmux tmux-ctl has no project key of its own). What the engine says is read from stdout only.
function real({ dir, tmuxCtl, spawn = cp.spawn, spawnSync = cp.spawnSync }) {
  const project = path.basename(dir);
  const run = (args, input) => new Promise((resolve) => {
    const env = { ...process.env };
    delete env.TMUX; delete env.TMUX_PANE; // outside tmux: --project names the project, never the bridge's own pane
    const ch = spawn(tmuxCtl, args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = ''; let err = '';
    ch.stdout.on('data', (d) => { out += d; });
    ch.stderr.on('data', (d) => { err += d; });
    ch.on('error', (e) => resolve({ rc: -1, out, err: String(e.message) }));
    ch.on('close', (rc) => resolve({ rc, out, err }));
    ch.stdin.end(input || '');
  });
  return {
    feedFile: feedFile(dir),
    async add(row) {
      const r = await run(['engine', 'inbox-add', '--project', project, '--source', row.source, '--source-id', row.source_id], JSON.stringify(row.payload));
      if (r.rc !== 0) throw new Error(`inbox-add exit ${r.rc}: ${String(r.err).trim().split('\n')[0]}`);
      return { running: !/engine not running/.test(r.out) };
    },
    // the engine window opens in the project's checkout: the first pane of the project session is in it (as engine start checks)
    async start() {
      const pane = spawnSync('tmux', ['display', '-p', '-t', `=${project}:^`, '#{pane_current_path}'], { encoding: 'utf8' });
      const cwd = String(pane.stdout || '').trim();
      if (pane.status !== 0 || !cwd) throw new Error(`no session ${project}`);
      // TC_DESK=1: this runs only with the desk on, and the engine window would else keep the tmux server's value
      const env = { ...process.env, TC_DESK: '1' };
      delete env.TMUX; delete env.TMUX_PANE;
      const r = spawnSync(tmuxCtl, ['engine', 'start', '--session', project, '--project', project], { cwd, env, encoding: 'utf8', timeout: 30000 });
      if (r.status !== 0 && r.status !== 4) throw new Error(`engine start exit ${r.status}: ${String(r.stderr || '').trim().split('\n')[0]}`);
    },
  };
}

module.exports = { TAP_RE, START_RE, startPrompt, feedFile, readCards, render, real };
